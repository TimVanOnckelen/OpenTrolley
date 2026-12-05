import { Outbox } from "@opentrolley/sync";

import type { ListsRepository } from "../repository";
import {
  SyncEngine,
  assertSameBinding,
  type AuthRefresh,
  type SyncTransport,
} from "./engine";
import { createOfflineRepository } from "./offlineRepository";
import { ReplicaStore, type ReplicaBinding } from "./replica";
import type { SqlDb } from "./sql";
import { WsClient, type WebSocketFactory, type WsAuth } from "./ws";

export interface SessionDeps {
  binding: ReplicaBinding;
  openDb(profileId: string): Promise<SqlDb>;
  /** Must be created for `binding` only (checked on construction). */
  transport: SyncTransport;
  rest: ListsRepository;
  refreshAuth(): Promise<AuthRefresh>;
  /** Id of the user who is (or was last) signed in on this profile; null when unknown. */
  getUserId?(): Promise<string | null>;
  newId(): string;
  realtime?: { create: WebSocketFactory; getToken(): Promise<WsAuth> };
  engine?: Partial<
    Pick<
      ConstructorParameters<typeof SyncEngine>[0],
      | "now"
      | "random"
      | "backoffBaseMs"
      | "backoffMaxMs"
      | "pollMs"
      | "pollConnectedMs"
    >
  >;
}

/**
 * Binds the replica to its user. Returns false (after wiping the previous user's data) when
 * a different user is signed in: the previous user's unsent outbox must never be pushed
 * under the new user's credentials.
 */
async function checkReplicaUser(
  store: ReplicaStore,
  getUserId: () => Promise<string | null>,
): Promise<boolean> {
  const userId = await getUserId();
  if (!userId) return true; // not signed in yet: nothing can be pushed anyway
  const owner = await store.getOwner();
  if (owner === null) {
    await store.setOwner(userId);
    return true;
  }
  if (owner === userId) return true;
  await store.wipeServerData();
  return false;
}

/**
 * Everything that belongs to the active server profile: its replica database, outbox,
 * sync engine, WebSocket and repository. Created and destroyed together, so nothing of
 * one profile can outlive a switch to another.
 */
export class SyncSession {
  private constructor(
    readonly binding: ReplicaBinding,
    readonly store: ReplicaStore,
    readonly engine: SyncEngine,
    readonly repo: ListsRepository,
    private readonly ws: WsClient | null,
    readonly hasData: boolean,
    private readonly getUserId?: () => Promise<string | null>,
  ) {}

  get profileId(): string {
    return this.binding.profileId;
  }

  static async open(deps: SessionDeps): Promise<SyncSession> {
    assertSameBinding(deps.binding, deps.transport.binding);
    const db = await deps.openDb(deps.binding.profileId);
    const store = await ReplicaStore.open(db, deps.binding);
    let deviceId = await store.getMeta("deviceId");
    if (!deviceId) {
      deviceId = `mobile-${deps.newId()}`;
      await store.setMeta("deviceId", deviceId);
    }
    const outbox = new Outbox({
      storage: store.outboxStorage(),
      deviceId,
      newId: deps.newId,
    });
    const engine = new SyncEngine({
      binding: deps.binding,
      store,
      transport: deps.transport,
      outbox,
      refreshAuth: deps.refreshAuth,
      ...(deps.getUserId
        ? { checkUser: () => checkReplicaUser(store, deps.getUserId!) }
        : {}),
      ...deps.engine,
    });
    const ws = deps.realtime
      ? new WsClient({
          baseUrl: deps.binding.baseUrl,
          create: deps.realtime.create,
          getToken: deps.realtime.getToken,
          onHint: () => engine.hint(),
          onConnection: (c) => engine.setRealtime(c),
          onBlocked: (reason) => engine.block(reason),
        })
      : null;
    const hasData = (await store.getCursor()) !== null;
    const repo = createOfflineRepository({
      store,
      outbox,
      engine,
      rest: deps.rest,
      newId: deps.newId,
    });
    // Loads the persisted outbox (survives force-close), then syncs in the background.
    await engine.start();
    ws?.start();
    return new SyncSession(
      deps.binding,
      store,
      engine,
      repo,
      ws,
      hasData,
      deps.getUserId,
    );
  }

  setForeground(foreground: boolean): void {
    this.engine.setForeground(foreground);
    if (foreground) this.ws?.start();
    else this.ws?.stop(); // the OS suspends sockets in the background anyway
  }

  setNetwork(reachable: boolean): void {
    this.engine.setNetwork(reachable);
    if (reachable) this.ws?.reconnectNow();
  }

  setAuthenticated(authenticated: boolean): void {
    this.engine.setAuthenticated(authenticated);
    if (authenticated) this.ws?.start();
    else this.ws?.stop();
  }

  /** Discards the previous user's unsent changes and adopts the signed-in user. */
  async adoptCurrentUser(): Promise<void> {
    const userId = await this.getUserId?.();
    if (userId) await this.store.setOwner(userId);
    await this.engine.resolveUserMismatch();
  }

  async close(): Promise<void> {
    this.ws?.stop();
    await this.engine.stop();
    await this.store.close();
  }
}

/** Holds at most one active session; switching profiles tears the previous one down first. */
export class SyncManager {
  private current: SyncSession | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private ticket = 0;
  private readonly listeners = new Set<() => void>();

  get active(): SyncSession | null {
    return this.current;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getActive = (): SyncSession | null => this.current;

  private set(next: SyncSession | null): void {
    this.current = next;
    for (const l of [...this.listeners]) l();
  }

  /**
   * Activates the session for `deps` (or none). The previous session is fully stopped
   * and closed before the next one opens; a newer call supersedes an older pending one.
   */
  activate(
    key: { profileId: string; baseUrl: string } | null,
    open: () => Promise<SyncSession>,
  ): Promise<SyncSession | null> {
    const ticket = ++this.ticket;
    const run = async (): Promise<SyncSession | null> => {
      if (ticket !== this.ticket) return this.current;
      if (
        key &&
        this.current &&
        this.current.binding.profileId === key.profileId &&
        this.current.binding.baseUrl === key.baseUrl
      )
        return this.current;
      const previous = this.current;
      this.set(null);
      await previous?.close();
      if (!key || ticket !== this.ticket) return null;
      const session = await open();
      if (ticket !== this.ticket) {
        await session.close();
        return null;
      }
      this.set(session);
      return session;
    };
    const result = this.chain.then(run, run);
    this.chain = result.catch(() => undefined);
    return result;
  }

  /** Closes the session of `profileId` if it is the active one (before deleting its data). */
  async release(profileId: string): Promise<void> {
    if (this.current?.profileId !== profileId) return;
    await this.activate(null, () => Promise.reject(new Error("no session")));
  }
}
