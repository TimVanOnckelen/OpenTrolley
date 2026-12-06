/**
 * Sync engine (SPEC 5.9, 7.5, website/developers/sync-protocol.md): initial snapshot, then
 * repeated cycles of "push the outbox in order, pull everything after the
 * cursor". Cycles are triggered by WebSocket hints, window focus, coming back
 * online, a slow interval and local edits. A hint is only a trigger: missed or
 * duplicate hints are harmless because every cycle reads REST state.
 */
import type {
  Mutation,
  MutationResult,
  PullResponse,
  PushResponse,
  SnapshotResponse,
} from "@opentrolley/sync";

import type { Replica } from "./replica.js";

export type TransportErrorKind = "network" | "auth" | "gone" | "server";

export class TransportError extends Error {
  constructor(
    readonly kind: TransportErrorKind,
    message: string,
    readonly status = 0,
  ) {
    super(message);
    this.name = "TransportError";
  }
}

export interface Transport {
  snapshot(): Promise<SnapshotResponse>;
  /** Rejects with TransportError("gone") on 410 resync_required. */
  pull(cursor: string, limit: number): Promise<PullResponse>;
  push(mutations: Mutation[]): Promise<PushResponse>;
}

export interface SyncStatus {
  /** Browser reports online and the server answered the last request. */
  online: boolean;
  syncing: boolean;
  /** A full snapshot refresh is running (initial or after an expired cursor). */
  resyncing: boolean;
  error: "auth" | "server" | null;
  lastSyncedAt: number | null;
  /** Epoch ms of the last expired-cursor resynchronization (SYNC-13). */
  resyncedAt: number | null;
  /** WebSocket connected. */
  realtime: boolean;
}

export interface EngineOptions {
  /** Called when the server says the session is gone (401). */
  onUnauthorized?: () => void;
  pullLimit?: number;
  /** Safety-net pull interval; 0 disables. */
  intervalMs?: number;
  random?: () => number;
  now?: () => number;
  /** Attach window/document listeners (online, focus). Disabled in unit tests. */
  listen?: boolean;
}

const MAX_BACKOFF_MS = 60_000;

export class SyncEngine {
  private status: SyncStatus;
  private readonly listeners = new Set<() => void>();
  private running: Promise<void> | undefined;
  private again = false;
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private intervalTimer: ReturnType<typeof setInterval> | undefined;
  private cleanup: (() => void)[] = [];
  private started = false;
  private stopped = false;
  private readonly opts: Required<
    Pick<EngineOptions, "pullLimit" | "intervalMs" | "random" | "now">
  > &
    EngineOptions;

  constructor(
    private readonly replica: Replica,
    private readonly transport: Transport,
    options: EngineOptions = {},
  ) {
    this.opts = {
      pullLimit: 200,
      intervalMs: 45_000,
      random: Math.random,
      now: Date.now,
      ...options,
    };
    this.status = {
      online: typeof navigator === "undefined" || navigator.onLine !== false,
      syncing: false,
      resyncing: false,
      error: null,
      lastSyncedAt: null,
      resyncedAt: null,
      realtime: false,
    };
  }

  // ---- status store ----------------------------------------------------

  getStatus = (): SyncStatus => this.status;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<SyncStatus>): void {
    const next = { ...this.status, ...patch };
    if (
      (Object.keys(next) as (keyof SyncStatus)[]).every(
        (k) => next[k] === this.status[k],
      )
    )
      return;
    this.status = next;
    for (const l of [...this.listeners]) l();
  }

  setRealtime(connected: boolean): void {
    this.set({ realtime: connected });
  }

  // ---- lifecycle ---------------------------------------------------------

  start(): void {
    if (this.started || this.stopped) return;
    this.started = true;
    if (this.opts.listen !== false && typeof window !== "undefined") {
      const onOnline = () => {
        this.set({ online: true });
        this.request();
      };
      const onOffline = () => this.set({ online: false });
      const onFocus = () => this.request();
      const onVisible = () => {
        if (document.visibilityState === "visible") this.request();
      };
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      window.addEventListener("focus", onFocus);
      document.addEventListener("visibilitychange", onVisible);
      this.cleanup.push(() => {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
        window.removeEventListener("focus", onFocus);
        document.removeEventListener("visibilitychange", onVisible);
      });
    }
    if (this.opts.intervalMs > 0)
      this.intervalTimer = setInterval(
        () => this.request(),
        this.opts.intervalMs,
      );
    this.request();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearInterval(this.intervalTimer);
    this.cleanup.forEach((fn) => fn());
    this.cleanup = [];
  }

  // ---- triggers ----------------------------------------------------------

  /** Fire-and-forget trigger (hints, focus, local edits). */
  request(): void {
    void this.syncNow().catch(() => undefined);
  }

  /** Runs a sync cycle (joining a running one) and resolves when settled. */
  syncNow(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    clearTimeout(this.retryTimer);
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.loop().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async loop(): Promise<void> {
    do {
      this.again = false;
      await this.cycle();
    } while (this.again && !this.stopped);
  }

  private async cycle(): Promise<void> {
    if (this.replica.isClosed) return;
    this.set({ syncing: true });
    try {
      if (this.replica.cursor === null) await this.resync(false);
      await this.push();
      await this.pull();
      this.failures = 0;
      this.set({
        syncing: false,
        online: navigator.onLine !== false,
        error: null,
        lastSyncedAt: this.opts.now(),
      });
      // Retryable rejections stay pending; try them again later, not in a hot loop.
      if (this.replica.outbox.pendingCount > 0) {
        this.failures = Math.max(
          ...this.replica.outbox.pending().map((e) => e.attempts),
        );
        this.scheduleRetry();
      }
    } catch (error) {
      if (this.replica.isClosed) return;
      this.handleFailure(error);
    }
  }

  private async push(): Promise<void> {
    const clock = this.replica.clock;
    // Only one tab pushes at a time; the others pick the result up from storage.
    await this.replica.pushExclusive(() => this.pushLocked(clock));
    this.replica.notify();
  }

  private async pushLocked(clock: Replica["clock"]): Promise<void> {
    await this.replica.outbox.flush(async (mutations) => {
      const response = await this.transport.push(mutations);
      clock.observe(response.serverTime);
      const changes = response.results.flatMap((r: MutationResult) =>
        r.change ? [r.change] : [],
      );
      if (changes.length > 0) await this.replica.applyChanges(changes);
      return response.results;
    });
  }

  private async pull(): Promise<void> {
    for (;;) {
      const cursor = this.replica.cursor;
      if (cursor === null) return;
      let page: PullResponse;
      try {
        page = await this.transport.pull(cursor, this.opts.pullLimit);
      } catch (error) {
        if (error instanceof TransportError && error.kind === "gone") {
          await this.resync(true);
          continue;
        }
        throw error;
      }
      this.replica.clock.observe(page.serverTime);
      await this.replica.applyChanges(page.changes, page.cursor);
      if (!page.hasMore) return;
    }
  }

  /** Fetch the snapshot and replace the replica; the outbox is untouched. */
  private async resync(expired: boolean): Promise<void> {
    this.set({ resyncing: true });
    try {
      const snapshot = await this.transport.snapshot();
      this.replica.clock.observe(snapshot.serverTime);
      await this.replica.replaceWithSnapshot(snapshot);
      if (expired) this.set({ resyncedAt: this.opts.now() });
    } finally {
      this.set({ resyncing: false });
    }
  }

  private handleFailure(error: unknown): void {
    const kind = error instanceof TransportError ? error.kind : "server";
    this.set({ syncing: false });
    if (kind === "auth") {
      this.set({ error: "auth" });
      this.opts.onUnauthorized?.();
      return; // no retry: signing in again triggers a fresh cycle
    }
    if (kind === "network") this.set({ online: false, error: null });
    else this.set({ error: "server" });
    this.failures++;
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (this.stopped) return;
    clearTimeout(this.retryTimer);
    const ceiling = Math.min(
      MAX_BACKOFF_MS,
      1000 * 2 ** Math.max(0, this.failures),
    );
    // Jitter: between half and the full delay.
    const delay = Math.round(ceiling * (0.5 + this.opts.random() / 2));
    this.retryTimer = setTimeout(() => this.request(), delay);
  }
}
