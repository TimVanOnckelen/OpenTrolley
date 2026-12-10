import type {
  Mutation,
  Outbox,
  PullResponse,
  PushResponse,
  SnapshotResponse,
} from "@opentrolley/sync";

import type { ReplicaBinding, ReplicaStore } from "./replica";

export type SyncErrorKind =
  | "network"
  | "unauthorized"
  | "forbidden"
  | "resync_required"
  | "rate_limited"
  | "server";

export class SyncError extends Error {
  constructor(
    readonly kind: SyncErrorKind,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(kind);
    this.name = "SyncError";
  }
}

/** Transport bound to exactly one server profile; it must never be shared across profiles. */
export interface SyncTransport {
  readonly binding: ReplicaBinding;
  push(mutations: Mutation[]): Promise<PushResponse>;
  pull(cursor: string): Promise<PullResponse>;
  snapshot(): Promise<SnapshotResponse>;
}

/** Why syncing (and therefore writing) is stopped until the user acts. */
export type SyncBlock = "signed_out" | "access_revoked" | "user_mismatch";

export interface RejectedInfo {
  mutationId: string;
  entity: "item" | "list";
  entityId: string;
  op: string;
  code: string | null;
  message: string | null;
}

export interface SyncStatus {
  /** False after a failed request (offline or server unreachable). */
  online: boolean;
  syncing: boolean;
  /** Unsynced local changes that are still queued for sending. */
  pending: number;
  rejected: readonly RejectedInfo[];
  /** Entities with a queued / rejected local change (row indicators). */
  pendingIds: ReadonlySet<string>;
  rejectedIds: ReadonlySet<string>;
  blocked: SyncBlock | null;
  /** Set when a 410 forced a fresh snapshot; cleared on dismissal. */
  resyncedAt: number | null;
  lastSyncAt: number | null;
  /** The next automatic retry, if the last cycle failed. */
  retryAt: number | null;
}

export type AuthRefresh = "ok" | "signed_out" | "unavailable";

export interface EngineDeps {
  binding: ReplicaBinding;
  store: ReplicaStore;
  transport: SyncTransport;
  outbox: Outbox;
  /** Renews the access token after a 401. `signed_out` means the refresh token is dead. */
  refreshAuth(): Promise<AuthRefresh>;
  /**
   * Called before every push: false when the signed-in user is not the one the replica (and
   * its outbox) belongs to. Nothing is pushed then, and the engine blocks until the user decides.
   */
  checkUser?(): Promise<boolean>;
  now?: () => number;
  random?: () => number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  /** Safety-net poll interval in the foreground (hints normally make it unnecessary). */
  pollMs?: number;
  /** Slower poll while the WebSocket is connected. */
  pollConnectedMs?: number;
}

export function assertSameBinding(a: ReplicaBinding, b: ReplicaBinding): void {
  if (a.profileId !== b.profileId || a.baseUrl !== b.baseUrl)
    throw new Error(
      "Profile isolation violated: store, outbox and transport must belong to the same server profile.",
    );
}

class StaleRun extends Error {}
/**
 * The engine was blocked (signed out, access revoked) after this cycle checked the user: the
 * account behind the token may have changed, so nothing more may be sent in this cycle.
 */
class AuthChanged extends Error {}
class Blocked extends Error {
  constructor(readonly reason: SyncBlock) {
    super(reason);
  }
}

const EMPTY: ReadonlySet<string> = new Set();

/**
 * Push-then-pull synchronization for one server profile (SPEC 5.9, website/developers/sync-protocol.md).
 * Everything the engine sends or stores is tied to `binding`; `stop()` invalidates any
 * in-flight request so a late response can never be applied after a profile switch.
 */
export class SyncEngine {
  private running = false;
  private generation = 0;
  /** Bumped by every block: a cycle may only send while the epoch it checked the user in holds. */
  private authEpoch = 0;
  private cycleEpoch = 0;
  private cycle: Promise<boolean> | null = null;
  private again = false;
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private foreground = true;
  private realtime = false;
  private blocked: SyncBlock | null = null;
  private online = true;
  private syncing = false;
  private resyncedAt: number | null = null;
  private lastSyncAt: number | null = null;
  private retryAt: number | null = null;
  private status: SyncStatus;
  private statusKey = "";
  private readonly listeners = new Set<() => void>();
  private readonly dataListeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly random: () => number;

  constructor(private readonly deps: EngineDeps) {
    assertSameBinding(deps.binding, deps.store.binding);
    assertSameBinding(deps.binding, deps.transport.binding);
    this.now = deps.now ?? Date.now;
    this.random = deps.random ?? Math.random;
    this.status = this.computeStatus();
  }

  get profileId(): string {
    return this.deps.binding.profileId;
  }

  // --- observation -------------------------------------------------------------

  getStatus(): SyncStatus {
    return this.status;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Fires after local replica data changed (pull, push result, local edit). */
  onData(listener: () => void): () => void {
    this.dataListeners.add(listener);
    return () => this.dataListeners.delete(listener);
  }

  /** Pending plus rejected entries: what would be lost by signing out. */
  unsyncedCount(): number {
    return this.status.pending + this.status.rejected.length;
  }

  /** Why local edits are currently refused, if they are. */
  writeBlock(): SyncBlock | null {
    return this.blocked;
  }

  private computeStatus(): SyncStatus {
    const entries = this.deps.outbox.list();
    const pending = entries.filter((e) => e.state === "pending");
    const rejected = entries
      .filter((e) => e.state === "rejected")
      .map<RejectedInfo>((e) => ({
        mutationId: e.mutation.mutationId,
        entity: e.mutation.entity,
        entityId: e.mutation.entityId,
        op: e.mutation.op,
        code: e.code ?? null,
        message: e.message ?? null,
      }));
    const key = JSON.stringify([
      this.online,
      this.syncing,
      this.blocked,
      this.resyncedAt,
      this.lastSyncAt,
      this.retryAt,
      pending.map((e) => e.mutation.mutationId),
      rejected,
    ]);
    if (key === this.statusKey) return this.status;
    this.statusKey = key;
    return {
      online: this.online,
      syncing: this.syncing,
      pending: pending.length,
      rejected,
      pendingIds: pending.length
        ? new Set(pending.map((e) => e.mutation.entityId))
        : EMPTY,
      rejectedIds: rejected.length
        ? new Set(rejected.map((r) => r.entityId))
        : EMPTY,
      blocked: this.blocked,
      resyncedAt: this.resyncedAt,
      lastSyncAt: this.lastSyncAt,
      retryAt: this.retryAt,
    };
  }

  private refreshStatus(): void {
    const next = this.computeStatus();
    if (next === this.status) return;
    this.status = next;
    for (const l of [...this.listeners]) l();
  }

  private emitData(): void {
    for (const l of [...this.dataListeners]) l();
  }

  // --- lifecycle ------------------------------------------------------------------

  /** Loads the persisted outbox, then starts syncing in the background. */
  async start(): Promise<void> {
    await this.deps.outbox.init();
    this.running = true;
    this.generation++;
    this.refreshStatus();
    void this.sync("start");
  }

  /** Stops all activity. In-flight responses are discarded; the outbox stays on disk. */
  stop(): Promise<void> {
    this.running = false;
    this.generation++;
    clearTimeout(this.retryTimer);
    clearTimeout(this.pollTimer);
    this.retryTimer = undefined;
    this.pollTimer = undefined;
    this.listeners.clear();
    this.dataListeners.clear();
    // A request that is still in flight is not awaited (it could hang for minutes on a bad
    // network): its generation is stale, so its result is dropped when it arrives.
    return Promise.resolve();
  }

  setForeground(foreground: boolean): void {
    this.foreground = foreground;
    if (foreground) {
      void this.sync("foreground");
    } else {
      clearTimeout(this.pollTimer);
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
      this.retryAt = null;
      this.refreshStatus();
    }
  }

  /** Network reachability from the OS (NetInfo). */
  setNetwork(reachable: boolean): void {
    if (reachable) {
      this.failures = 0;
      void this.sync("reconnect");
    } else {
      this.online = false;
      this.refreshStatus();
    }
  }

  /** The WebSocket connection state: only picks the poll interval. */
  setRealtime(connected: boolean): void {
    this.realtime = connected;
    this.schedulePoll();
  }

  /** Token state from the auth layer: signed out blocks syncing, signing in resumes it. */
  setAuthenticated(authenticated: boolean): void {
    if (!authenticated) {
      this.block("signed_out");
    } else if (this.blocked === "signed_out") {
      this.blocked = null;
      this.refreshStatus();
      void this.sync("signed-in");
    }
  }

  /** User pressed "try again" on a blocked banner. */
  unblock(): Promise<boolean> {
    if (this.blocked === "access_revoked") this.blocked = null;
    this.failures = 0;
    this.refreshStatus();
    return this.sync("manual");
  }

  /**
   * The new user confirmed discarding the previous user's unsent changes: empties the outbox
   * and resumes syncing (the replica then loads the new user's data).
   */
  async resolveUserMismatch(): Promise<void> {
    if (this.blocked !== "user_mismatch") return;
    await this.deps.outbox.clear();
    this.blocked = null;
    this.failures = 0;
    this.refreshStatus();
    this.emitData();
    void this.sync("user-switch");
  }

  /** Stops syncing and refuses local edits until the user acts (also used by the socket). */
  block(reason: SyncBlock): void {
    this.blocked = reason;
    this.authEpoch++;
    clearTimeout(this.retryTimer);
    this.retryAt = null;
    this.refreshStatus();
  }

  // --- local changes ------------------------------------------------------------------

  /** Called after an outbox enqueue: refresh row indicators, update views, push soon. */
  notifyLocalChange(): void {
    this.refreshStatus();
    this.emitData();
    void this.sync("local");
  }

  async retryRejected(mutationId?: string): Promise<void> {
    const ids = mutationId
      ? [mutationId]
      : this.deps.outbox.rejected().map((e) => e.mutation.mutationId);
    for (const id of ids) await this.deps.outbox.retry(id);
    this.notifyLocalChange();
  }

  async dismissRejected(mutationId?: string): Promise<void> {
    const ids = mutationId
      ? [mutationId]
      : this.deps.outbox.rejected().map((e) => e.mutation.mutationId);
    for (const id of ids) await this.deps.outbox.dismiss(id);
    this.refreshStatus();
    this.emitData();
  }

  dismissResync(): void {
    this.resyncedAt = null;
    this.refreshStatus();
  }

  // --- sync cycle -------------------------------------------------------------------------

  /**
   * Runs push then pull. Concurrent requests are coalesced: while a cycle runs, one more
   * cycle is queued. Resolves true when the last cycle completed without error.
   */
  sync(reason: string): Promise<boolean> {
    void reason;
    if (!this.running || this.blocked || !this.foreground)
      return Promise.resolve(false);
    if (this.cycle) {
      this.again = true;
      return this.cycle;
    }
    const gen = this.generation;
    const run = (async () => {
      let ok: boolean;
      try {
        do {
          this.again = false;
          ok = await this.runOnce(gen);
        } while (this.again && ok && gen === this.generation && this.running);
      } finally {
        this.cycle = null;
      }
      return ok;
    })();
    this.cycle = run;
    return run;
  }

  private async runOnce(gen: number): Promise<boolean> {
    this.syncing = true;
    this.refreshStatus();
    try {
      // Captured before the user check, so a sign-out after it stops this cycle's sends.
      this.cycleEpoch = this.authEpoch;
      if (this.deps.checkUser && !(await this.deps.checkUser())) {
        if (gen !== this.generation) throw new StaleRun();
        throw new Blocked("user_mismatch");
      }
      await this.pushPhase(gen);
      await this.pullPhase(gen);
      this.failures = 0;
      this.online = true;
      this.lastSyncAt = this.now();
      this.retryAt = null;
      clearTimeout(this.retryTimer);
      return true;
    } catch (err) {
      return this.handleFailure(err, gen);
    } finally {
      this.syncing = false;
      if (gen === this.generation) {
        this.refreshStatus();
        this.emitData();
        this.schedulePoll();
      }
    }
  }

  /** One transport call: guards the binding, renews an expired token once, drops stale results. */
  private async call<T>(gen: number, fn: () => Promise<T>): Promise<T> {
    assertSameBinding(this.deps.binding, this.deps.transport.binding);
    const attempt = async (): Promise<T> => {
      if (gen !== this.generation) throw new StaleRun();
      // The token is read when the request is sent: never send under a different account
      // than the one checkUser verified (a response to a request already sent is still applied).
      if (this.cycleEpoch !== this.authEpoch) throw new AuthChanged();
      const result = await fn();
      if (gen !== this.generation) throw new StaleRun();
      return result;
    };
    try {
      return await attempt();
    } catch (err) {
      if (!(err instanceof SyncError) || err.kind !== "unauthorized") throw err;
      const renewed = await this.deps.refreshAuth();
      if (gen !== this.generation) throw new StaleRun();
      if (renewed === "signed_out") throw new Blocked("signed_out");
      if (renewed === "unavailable") throw new SyncError("network");
      try {
        return await attempt();
      } catch (again) {
        // Still unauthorized with a fresh token: the session no longer works.
        if (again instanceof SyncError && again.kind === "unauthorized")
          throw new Blocked("signed_out");
        throw again;
      }
    }
  }

  private async pushPhase(gen: number): Promise<void> {
    const { outbox, store, transport } = this.deps;
    await outbox.flush(async (batch) => {
      const response = await this.call(gen, () => transport.push(batch));
      outbox.clock.observe(response.serverTime);
      const changes = response.results.flatMap((r) =>
        r.change ? [r.change] : [],
      );
      // Canonical entities first: a crash before the outbox update just replays idempotently.
      if (changes.length > 0) await store.applyChanges(changes);
      return response.results;
    });
    if (gen !== this.generation) throw new StaleRun();
  }

  private async pullPhase(gen: number): Promise<void> {
    const { store, transport, outbox } = this.deps;
    let cursor = await store.getCursor();
    if (cursor === null) return this.snapshotPhase(gen, false);
    for (;;) {
      let page: PullResponse;
      try {
        page = await this.call(gen, () => transport.pull(cursor!));
      } catch (err) {
        if (err instanceof SyncError && err.kind === "resync_required")
          return this.snapshotPhase(gen, true);
        throw err;
      }
      outbox.clock.observe(page.serverTime);
      await store.applyChanges(page.changes, page.cursor);
      cursor = page.cursor;
      this.emitData();
      if (!page.hasMore) break;
    }
  }

  /** Replaces server data with a snapshot; unsynced outbox entries are kept and replayed. */
  private async snapshotPhase(gen: number, resync: boolean): Promise<void> {
    const { store, transport, outbox } = this.deps;
    const snapshot = await this.call(gen, () => transport.snapshot());
    outbox.clock.observe(snapshot.serverTime);
    await store.replaceSnapshot(snapshot);
    if (resync) this.resyncedAt = this.now();
    if (outbox.pendingCount > 0) this.again = true;
  }

  private handleFailure(err: unknown, gen: number): boolean {
    if (err instanceof StaleRun || gen !== this.generation) return false;
    if (err instanceof AuthChanged) {
      // Still blocked: signing in again resumes syncing. Already unblocked: start over at once,
      // so the next cycle checks the (possibly different) user before anything is sent.
      if (!this.blocked) this.scheduleRetry(0);
      return false;
    }
    if (err instanceof Blocked) {
      this.block(err.reason);
      return false;
    }
    if (err instanceof SyncError && err.kind === "forbidden") {
      this.block("access_revoked");
      return false;
    }
    if (err instanceof SyncError && err.kind === "network") this.online = false;
    const base = this.deps.backoffBaseMs ?? 1_000;
    const max = this.deps.backoffMaxMs ?? 60_000;
    const exp = Math.min(max, base * 2 ** Math.min(this.failures, 16));
    // "Equal jitter": half fixed, half random, so devices do not retry in lockstep.
    let delay = exp / 2 + (this.random() * exp) / 2;
    if (err instanceof SyncError && err.retryAfterMs !== undefined)
      delay = Math.max(delay, err.retryAfterMs);
    this.failures++;
    this.scheduleRetry(delay);
    return false;
  }

  private scheduleRetry(delay: number): void {
    clearTimeout(this.retryTimer);
    if (!this.running || !this.foreground) return;
    this.retryAt = this.now() + delay;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      void this.sync("retry");
    }, delay);
  }

  private schedulePoll(): void {
    clearTimeout(this.pollTimer);
    this.pollTimer = undefined;
    if (!this.running || !this.foreground || this.blocked) return;
    const interval = this.realtime
      ? (this.deps.pollConnectedMs ?? 300_000)
      : (this.deps.pollMs ?? 45_000);
    this.pollTimer = setTimeout(() => {
      this.pollTimer = undefined;
      void this.sync("poll");
    }, interval);
  }

  /** Pull hint from the WebSocket (`changed`, `hello`) or a reconnect. */
  hint(): void {
    void this.sync("hint");
  }

  /** Runs a sync and reports how many local changes are still unsynced (sign-out guard). */
  async syncAndCount(): Promise<number> {
    await this.sync("manual");
    return this.unsyncedCount();
  }
}
