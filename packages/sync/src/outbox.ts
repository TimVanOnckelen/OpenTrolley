/**
 * Client-side persistent mutation outbox (SYNC-02, SYNC-04, SYNC-10).
 *
 * Storage-agnostic: web uses IndexedDB, mobile SQLite/MMKV, tests an in-memory
 * store. Every state change is persisted before the method resolves, so
 * pending mutations survive restarts. Nothing is ever discarded silently:
 * rejected mutations stay as `rejected` entries until the user retries or
 * dismisses them.
 */
import { HybridClock } from "./clock.js";
import {
  type Mutation,
  type MutationResult,
  type PushableEntity,
  isRetryable,
} from "./protocol.js";

export type OutboxEntry = {
  mutation: Mutation;
  state: "pending" | "rejected";
  enqueuedAt: number;
  attempts: number;
  /** Set for rejected entries. */
  code?: string;
  message?: string;
};

export interface OutboxStorage {
  load(): Promise<OutboxEntry[]>;
  save(entries: OutboxEntry[]): Promise<void>;
}

export class MemoryOutboxStorage implements OutboxStorage {
  private entries: OutboxEntry[] = [];
  async load(): Promise<OutboxEntry[]> {
    return structuredClone(this.entries);
  }
  async save(entries: OutboxEntry[]): Promise<void> {
    this.entries = structuredClone(entries);
  }
}

export type EnqueueInput = {
  entity: PushableEntity;
  entityId: string;
  op: string;
  payload?: Record<string, unknown>;
  baseVersion?: number;
};

export type OutboxOptions = {
  storage: OutboxStorage;
  deviceId: string;
  clock?: HybridClock;
  newId?: () => string;
  now?: () => number;
};

function defaultNewId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (!c?.randomUUID)
    throw new Error("crypto.randomUUID is unavailable; pass options.newId");
  return c.randomUUID();
}

/** Transport used by `flush`; returns per-mutation results in request order. */
export type PushTransport = (
  mutations: Mutation[],
) => Promise<MutationResult[]>;

export class Outbox {
  private entries: OutboxEntry[] = [];
  private loaded = false;
  private flushing: Promise<FlushSummary> | undefined;
  readonly clock: HybridClock;
  private readonly newId: () => string;
  private readonly now: () => number;

  constructor(private readonly options: OutboxOptions) {
    this.clock = options.clock ?? new HybridClock(options.deviceId);
    this.newId = options.newId ?? defaultNewId;
    this.now = options.now ?? (() => Date.now());
  }

  /** Loads persisted entries; must be awaited once before use. */
  async init(): Promise<void> {
    if (this.loaded) return;
    this.entries = await this.options.storage.load();
    this.loaded = true;
  }

  private persist(): Promise<void> {
    return this.options.storage.save(this.entries);
  }

  /** Persists a new mutation (FIFO order) and returns it. */
  async enqueue(input: EnqueueInput): Promise<Mutation> {
    await this.init();
    const mutation: Mutation = {
      mutationId: this.newId(),
      deviceId: this.options.deviceId,
      entity: input.entity,
      entityId: input.entityId,
      op: input.op,
      payload: input.payload ?? {},
      ...(input.baseVersion === undefined
        ? {}
        : { baseVersion: input.baseVersion }),
      clientTime: this.clock.tick().t,
    };
    this.entries.push({
      mutation,
      state: "pending",
      enqueuedAt: this.now(),
      attempts: 0,
    });
    await this.persist();
    return mutation;
  }

  list(): readonly OutboxEntry[] {
    return this.entries;
  }
  pending(): OutboxEntry[] {
    return this.entries.filter((e) => e.state === "pending");
  }
  rejected(): OutboxEntry[] {
    return this.entries.filter((e) => e.state === "rejected");
  }
  get pendingCount(): number {
    return this.pending().length;
  }

  /** The next mutations to send, oldest first. */
  nextBatch(limit = 50): Mutation[] {
    return this.pending()
      .slice(0, limit)
      .map((e) => e.mutation);
  }

  /**
   * Applies push results: accepted/conflict_resolved entries are removed,
   * non-retryable rejections are kept visible, retryable ones stay pending
   * (they may depend on a mutation that arrives in a later batch).
   */
  async applyResults(results: readonly MutationResult[]): Promise<void> {
    await this.init();
    const byId = new Map(results.map((r) => [r.mutationId, r]));
    const next: OutboxEntry[] = [];
    for (const entry of this.entries) {
      const result = byId.get(entry.mutation.mutationId);
      if (!result || entry.state !== "pending") {
        next.push(entry);
        continue;
      }
      if (result.status !== "rejected") continue;
      if (result.retryable ?? isRetryable(result.code ?? "")) {
        next.push({ ...entry, attempts: entry.attempts + 1 });
      } else {
        const rejected: OutboxEntry = {
          ...entry,
          state: "rejected",
          attempts: entry.attempts + 1,
        };
        if (result.code !== undefined) rejected.code = result.code;
        if (result.message !== undefined) rejected.message = result.message;
        next.push(rejected);
      }
    }
    this.entries = next;
    await this.persist();
  }

  /** Requeues a rejected mutation under a fresh mutation id and clock tick. */
  async retry(mutationId: string): Promise<Mutation | undefined> {
    await this.init();
    const entry = this.entries.find(
      (e) => e.mutation.mutationId === mutationId,
    );
    if (!entry || entry.state !== "rejected") return undefined;
    const mutation: Mutation = {
      ...entry.mutation,
      mutationId: this.newId(),
      clientTime: this.clock.tick().t,
    };
    this.entries = this.entries.filter((e) => e !== entry);
    this.entries.push({
      mutation,
      state: "pending",
      enqueuedAt: this.now(),
      attempts: 0,
    });
    await this.persist();
    return mutation;
  }

  /**
   * Turns pending entries that were retryably rejected `maxAttempts` times into visible
   * rejected entries, so a mutation that can never succeed does not retry forever silently.
   * Returns how many entries changed.
   */
  async rejectExhausted(
    maxAttempts: number,
    code: string,
    message: string,
  ): Promise<number> {
    await this.init();
    let changed = 0;
    this.entries = this.entries.map((e) => {
      if (e.state !== "pending" || e.attempts < maxAttempts) return e;
      changed++;
      return { ...e, state: "rejected" as const, code, message };
    });
    if (changed > 0) await this.persist();
    return changed;
  }

  /** Removes every entry (user-confirmed discard of unsynced work). */
  async clear(): Promise<void> {
    await this.init();
    this.entries = [];
    await this.persist();
  }

  /** User-confirmed removal of a rejected mutation. */
  async dismiss(mutationId: string): Promise<boolean> {
    await this.init();
    const before = this.entries.length;
    this.entries = this.entries.filter(
      (e) => !(e.mutation.mutationId === mutationId && e.state === "rejected"),
    );
    await this.persist();
    return this.entries.length !== before;
  }

  /**
   * Pushes pending batches until none is left or a batch makes no progress.
   * Concurrent calls share one run. Transport errors propagate; entries stay
   * pending so the next call replays them (idempotent on the server).
   */
  flush(push: PushTransport, batchSize = 50): Promise<FlushSummary> {
    this.flushing ??= this.runFlush(push, batchSize).finally(() => {
      this.flushing = undefined;
    });
    return this.flushing;
  }

  private async runFlush(
    push: PushTransport,
    batchSize: number,
  ): Promise<FlushSummary> {
    await this.init();
    const summary: FlushSummary = { sent: 0, accepted: 0, rejected: 0 };
    for (;;) {
      const batch = this.nextBatch(batchSize);
      if (batch.length === 0) break;
      const results = await push(batch);
      summary.sent += batch.length;
      for (const r of results) {
        if (r.status === "rejected") summary.rejected++;
        else summary.accepted++;
      }
      const pendingBefore = this.pendingCount;
      await this.applyResults(results);
      if (this.pendingCount === pendingBefore) break;
    }
    return summary;
  }
}

export type FlushSummary = { sent: number; accepted: number; rejected: number };
