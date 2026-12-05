import type {
  Mutation,
  MutationResult,
  PullResponse,
  PushResponse,
  SnapshotResponse,
  SyncChange,
} from "@opentrolley/sync";

import { SyncError, type SyncTransport } from "./engine";
import type { ReplicaBinding } from "./replica";

type Entity = {
  entity: "item" | "list";
  id: string;
  seq: number;
  deleted: boolean;
  data: Record<string, unknown>;
};

/** In-memory stand-in for one OpenTrolley server (just enough of the sync protocol). Tests only. */
export class FakeServer {
  seq = 0;
  entities = new Map<string, Entity>();
  seen = new Map<string, MutationResult>();
  /** Every mutation id that was ever received, in order (isolation assertions). */
  received: string[] = [];
  /** Throw this on the next call(s). */
  failWith: SyncError[] = [];
  /** Reject these mutation ops with a code. */
  rejectOps = new Map<string, string>();
  /** Next pull answers 410 once. */
  purged = false;
  /** Holds push responses until released (simulates a slow request). */
  gate: Promise<void> | null = null;
  calls = { push: 0, pull: 0, snapshot: 0 };

  constructor(readonly baseUrl: string) {}

  transport(profileId: string): SyncTransport {
    const binding: ReplicaBinding = { profileId, baseUrl: this.baseUrl };
    const maybeFail = () => {
      const e = this.failWith.shift();
      if (e) throw e;
    };
    return {
      binding,
      push: async (mutations) => {
        this.calls.push++;
        maybeFail();
        const response = this.handlePush(mutations);
        if (this.gate) await this.gate;
        return response;
      },
      pull: async (cursor) => {
        this.calls.pull++;
        maybeFail();
        if (this.purged) {
          this.purged = false;
          throw new SyncError("resync_required", 410);
        }
        return this.handlePull(Number(cursor));
      },
      snapshot: async () => {
        this.calls.snapshot++;
        maybeFail();
        return this.handleSnapshot();
      },
    };
  }

  private change(e: Entity): SyncChange {
    return {
      entity: e.entity,
      id: e.id,
      serverSeq: String(e.seq),
      deleted: e.deleted,
      data: { ...e.data, serverSeq: String(e.seq) },
    };
  }

  /** Server-side edit by "another device". */
  put(
    entity: "item" | "list",
    id: string,
    patch: Record<string, unknown>,
    deleted = false,
  ): void {
    const existing = this.entities.get(id);
    const base =
      existing?.data ??
      (entity === "item"
        ? {
            id,
            listId: "",
            name: "",
            catalogId: null,
            originalText: null,
            iconKey: null,
            quantity: null,
            unit: null,
            note: null,
            categoryId: null,
            effectiveCategoryId: "",
            checked: false,
            checkedAt: null,
            checkedBy: null,
            rank: "a0",
            createdBy: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
            deletedAt: null,
            version: 0,
          }
        : {
            id,
            name: "",
            rank: "a0",
            archivedAt: null,
            deletedAt: null,
            createdBy: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
            version: 0,
          });
    const version = (Number(base.version) || 0) + 1;
    this.entities.set(id, {
      entity,
      id,
      seq: ++this.seq,
      deleted,
      data: {
        ...base,
        ...patch,
        version,
        deletedAt: deleted ? "2026-01-02T00:00:00.000Z" : null,
      },
    });
  }

  private handlePush(mutations: Mutation[]): PushResponse {
    const results: MutationResult[] = [];
    for (const m of mutations) {
      this.received.push(m.mutationId);
      const dup = this.seen.get(m.mutationId);
      if (dup) {
        results.push({ ...dup, duplicate: true });
        continue;
      }
      const code = this.rejectOps.get(`${m.entity}.${m.op}`);
      let result: MutationResult;
      if (code) {
        result = {
          mutationId: m.mutationId,
          status: "rejected",
          code: code as never,
          message: `rejected: ${code}`,
        };
      } else {
        this.apply(m);
        const e = this.latestFor(m);
        result = {
          mutationId: m.mutationId,
          status: "accepted",
          ...(e ? { change: this.change(e) } : {}),
        };
      }
      this.seen.set(m.mutationId, result);
      results.push(result);
    }
    return { results, cursor: String(this.seq), serverTime: Date.now() };
  }

  private latestFor(m: Mutation): Entity | undefined {
    const direct = this.entities.get(m.entityId);
    if (direct) return direct;
    return [...this.entities.values()].sort((a, b) => b.seq - a.seq)[0];
  }

  private apply(m: Mutation): void {
    const p = m.payload;
    if (m.entity === "list") {
      if (m.op === "create")
        this.put("list", m.entityId, { name: p.name, rank: p.rank ?? "a0" });
      else if (m.op === "rename")
        this.put("list", m.entityId, { name: p.name });
      else if (m.op === "archive")
        this.put("list", m.entityId, {
          archivedAt: "2026-01-02T00:00:00.000Z",
        });
      else if (m.op === "delete") this.put("list", m.entityId, {}, true);
      return;
    }
    const twin =
      m.op === "create" && p.onDuplicate === "merge"
        ? [...this.entities.values()].find(
            (e) =>
              e.entity === "item" &&
              !e.deleted &&
              e.data.listId === p.listId &&
              !e.data.checked &&
              e.data.name === p.name,
          )
        : undefined;
    if (twin)
      this.put("item", twin.id, {
        quantity: String(
          Number(twin.data.quantity ?? 1) + Number(p.quantity ?? 1),
        ),
      });
    else if (m.op === "create")
      this.put("item", m.entityId, {
        listId: p.listId,
        name: p.name,
        quantity: p.quantity ?? null,
        unit: p.unit ?? null,
        rank: p.rank ?? "a0",
        effectiveCategoryId: "cat-other",
      });
    else if (m.op === "update") this.put("item", m.entityId, p);
    else if (m.op === "check")
      this.put("item", m.entityId, {
        checked: true,
        checkedAt: "2026-01-02T00:00:00.000Z",
      });
    else if (m.op === "uncheck")
      this.put("item", m.entityId, { checked: false, checkedAt: null });
    else if (m.op === "delete") this.put("item", m.entityId, {}, true);
  }

  private handlePull(cursor: number): PullResponse {
    const changes = [...this.entities.values()]
      .filter((e) => e.seq > cursor)
      .sort((a, b) => a.seq - b.seq);
    return {
      changes: changes.map((e) => this.change(e)),
      cursor: String(this.seq),
      hasMore: false,
      serverTime: Date.now(),
    };
  }

  private handleSnapshot(): SnapshotResponse {
    const live = [...this.entities.values()].filter((e) => !e.deleted);
    return {
      cursor: String(this.seq),
      serverTime: Date.now(),
      lists: live.filter((e) => e.entity === "list").map((e) => this.change(e)),
      items: live.filter((e) => e.entity === "item").map((e) => this.change(e)),
      categories: [],
      listCategoryOrders: [],
    };
  }
}
