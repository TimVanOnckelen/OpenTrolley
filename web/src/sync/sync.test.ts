import "fake-indexeddb/auto";
import type {
  Mutation,
  MutationResult,
  PullResponse,
  PushResponse,
  SnapshotResponse,
  SyncChange,
} from "@opentrolley/sync";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SyncEngine, TransportError, type Transport } from "./engine.js";
import { Replica, ReadOnlyError } from "./replica.js";
import { dbNameFor, LocalDb } from "./db.js";

const LIST = "00000000-0000-4000-8000-0000000000a1";
const actor = { id: "u1", name: "Sam" };
const uuid = (() => {
  let n = 0;
  return () => `20000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
})();

/** Minimal in-memory server speaking the sync protocol (idempotent per mutationId). */
class MemoryServer implements Transport {
  seq = 1;
  rows = new Map<string, SyncChange>();
  results = new Map<string, MutationResult>();
  applied: Mutation[] = [];
  online = true;
  failAfterApply = 0;
  gone = false;
  reject: ((m: Mutation) => string | null) | null = null;

  constructor() {
    this.rows.set(
      LIST,
      this.change("list", LIST, { id: LIST, name: "Groceries", rank: "a0" }),
    );
  }

  change(
    entity: "item" | "list",
    id: string,
    data: Record<string, unknown>,
    deleted = false,
  ): SyncChange {
    const serverSeq = String(++this.seq);
    return {
      entity,
      id,
      serverSeq,
      deleted,
      data: {
        archivedAt: null,
        deletedAt: deleted ? "2026-01-01T00:00:00.000Z" : null,
        version: 1,
        ...data,
        serverSeq,
      },
    };
  }

  private guard() {
    if (!this.online) throw new TransportError("network", "offline");
  }

  async snapshot(): Promise<SnapshotResponse> {
    this.guard();
    const live = [...this.rows.values()].filter((c) => !c.deleted);
    return {
      cursor: String(this.seq),
      serverTime: Date.now(),
      lists: live.filter((c) => c.entity === "list"),
      items: live.filter((c) => c.entity === "item"),
      categories: [],
      listCategoryOrders: [],
    };
  }

  async pull(cursor: string): Promise<PullResponse> {
    this.guard();
    if (this.gone) {
      this.gone = false;
      throw new TransportError("gone", "resync_required", 410);
    }
    return {
      changes: [...this.rows.values()].filter(
        (c) => Number(c.serverSeq) > Number(cursor),
      ),
      cursor: String(this.seq),
      hasMore: false,
      serverTime: Date.now(),
    };
  }

  private apply(m: Mutation): MutationResult {
    const denied = this.reject?.(m);
    if (denied)
      return {
        mutationId: m.mutationId,
        status: "rejected",
        code: denied as never,
        message: denied,
      };
    this.applied.push(m);
    const p = m.payload as Record<string, unknown>;
    const existing = this.rows.get(m.entityId);
    let data: Record<string, unknown>;
    if (m.op === "create") {
      data = {
        id: m.entityId,
        checked: false,
        checkedAt: null,
        quantity: null,
        unit: null,
        note: null,
        ...p,
      };
    } else if (existing) {
      data = { ...existing.data };
      if (m.op === "check") Object.assign(data, { checked: true });
      else if (m.op === "uncheck") Object.assign(data, { checked: false });
      else if (m.op === "update") Object.assign(data, p);
      else if (m.op === "delete")
        Object.assign(data, { deletedAt: "2026-01-01T00:00:00.000Z" });
    } else {
      return {
        mutationId: m.mutationId,
        status: "rejected",
        code: "entity_not_found",
        message: "gone",
        retryable: false,
      };
    }
    data.version = Number(existing?.data.version ?? 0) + 1;
    const change = this.change(m.entity, m.entityId, data, m.op === "delete");
    this.rows.set(m.entityId, change);
    return { mutationId: m.mutationId, status: "accepted", change };
  }

  async push(mutations: Mutation[]): Promise<PushResponse> {
    this.guard();
    const results = mutations.map((m) => {
      const seen = this.results.get(m.mutationId);
      if (seen) return { ...seen, duplicate: true };
      const result = this.apply(m);
      if (result.status !== "rejected") this.results.set(m.mutationId, result);
      return result;
    });
    if (this.failAfterApply > 0) {
      this.failAfterApply--;
      throw new TransportError("network", "connection lost mid-push");
    }
    return { results, cursor: String(this.seq), serverTime: Date.now() };
  }
}

let name = "";
let counter = 0;
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  name = dbNameFor("http://localhost", `user-${++counter}`);
});

const engines: SyncEngine[] = [];
afterEach(() => engines.splice(0).forEach((e) => e.stop()));

async function setup() {
  const server = new MemoryServer();
  const replica = await Replica.open(name, actor, uuid);
  const engine = new SyncEngine(replica, server, {
    listen: false,
    intervalMs: 0,
    random: () => 0,
  });
  engines.push(engine);
  return { server, replica, engine };
}

const itemPayload = (title: string, rank: string) => ({
  listId: LIST,
  name: title,
  rank,
});

describe("offline outbox and sync engine", () => {
  it("queues create, check and edit while offline, then flushes them in order", async () => {
    const { server, replica, engine } = await setup();
    await engine.syncNow();
    expect(replica.getView().synced).toBe(true);

    server.online = false;
    const milk = uuid();
    await replica.enqueue({
      entity: "item",
      entityId: milk,
      op: "create",
      payload: itemPayload("Milk", "a1"),
    });
    await replica.enqueue({ entity: "item", entityId: milk, op: "check" });
    await replica.enqueue({
      entity: "item",
      entityId: milk,
      op: "update",
      payload: { quantity: "2" },
    });
    await engine.syncNow();
    expect(engine.getStatus().online).toBe(false);

    const view = replica.getView();
    const local = view.itemsOf(LIST).find((i) => i.id === milk);
    expect(local).toMatchObject({ name: "Milk", checked: true, quantity: "2" });
    expect(view.pendingCount).toBe(3);
    expect(view.pendingIds.has(milk)).toBe(true);
    expect(server.applied).toHaveLength(0);

    server.online = true;
    await engine.syncNow();
    expect(server.applied.map((m) => m.op)).toEqual([
      "create",
      "check",
      "update",
    ]);
    expect(replica.getView().pendingCount).toBe(0);
    expect(replica.getView().itemsOf(LIST)[0]).toMatchObject({
      checked: true,
      quantity: "2",
      version: 3,
    });
  });

  it("is idempotent when the connection drops after the server applied a batch", async () => {
    const { server, replica, engine } = await setup();
    await engine.syncNow();
    const id = uuid();
    await replica.enqueue({
      entity: "item",
      entityId: id,
      op: "create",
      payload: itemPayload("Eggs", "a1"),
    });
    await replica.enqueue({ entity: "item", entityId: id, op: "check" });

    server.failAfterApply = 1; // applied, but the response never arrives
    await engine.syncNow();
    expect(server.applied).toHaveLength(2);
    expect(replica.outbox.pendingCount).toBe(2); // still queued: the client cannot know

    await engine.syncNow(); // replay with the same mutation ids
    expect(server.applied).toHaveLength(2); // applied exactly once
    expect(replica.outbox.list()).toHaveLength(0);
    expect(replica.getView().itemsOf(LIST)).toHaveLength(1);
    expect(replica.getView().itemsOf(LIST)[0]?.checked).toBe(true);
  });

  it("keeps pending changes when the cursor expired and re-snapshots without duplicates", async () => {
    const { server, replica, engine } = await setup();
    await engine.syncNow();
    const mine = uuid();
    await replica.enqueue({
      entity: "item",
      entityId: mine,
      op: "create",
      payload: itemPayload("Offline item", "a1"),
    });
    // Another device added an item; this device's cursor is too old.
    const theirs = uuid();
    server.rows.set(
      theirs,
      server.change("item", theirs, {
        id: theirs,
        listId: LIST,
        name: "Their item",
        rank: "a2",
        checked: false,
      }),
    );
    // The server cannot take the mutation yet (retryable), and the cursor is stale.
    server.reject = () => "internal_error";
    server.gone = true;
    await engine.syncNow();

    expect(engine.getStatus().resyncedAt).not.toBeNull();
    expect(replica.outbox.pendingCount).toBe(1); // the outbox survived the snapshot
    const names = replica
      .getView()
      .itemsOf(LIST)
      .map((i) => i.name)
      .sort();
    expect(names).toEqual(["Offline item", "Their item"]);

    server.reject = null;
    await engine.syncNow();
    expect(replica.outbox.list()).toHaveLength(0);
    expect(replica.getView().itemsOf(LIST)).toHaveLength(2); // no duplicates
    expect(server.applied.filter((m) => m.op === "create")).toHaveLength(1);
  });

  it("keeps a rejected mutation visible until it is retried or dismissed", async () => {
    const { server, replica, engine } = await setup();
    await engine.syncNow();
    const id = uuid();
    server.reject = () => "insufficient_role";
    await replica.enqueue({
      entity: "item",
      entityId: id,
      op: "create",
      payload: itemPayload("Denied", "a1"),
    });
    await engine.syncNow();

    let view = replica.getView();
    expect(view.rejected).toHaveLength(1);
    expect(view.rejected[0]?.code).toBe("insufficient_role");
    expect(view.itemsOf(LIST)).toHaveLength(0); // not applied locally
    expect(replica.unsyncedCount).toBe(1);

    server.reject = null;
    await replica.retry(view.rejected[0]!.mutation.mutationId);
    await engine.syncNow();
    expect(replica.getView().rejected).toHaveLength(0);
    expect(replica.getView().itemsOf(LIST)).toHaveLength(1);

    server.reject = () => "validation_error";
    await replica.enqueue({
      entity: "item",
      entityId: id,
      op: "update",
      payload: { name: "" },
    });
    await engine.syncNow();
    view = replica.getView();
    await replica.dismiss(view.rejected[0]!.mutation.mutationId);
    expect(replica.getView().rejected).toHaveLength(0);
    expect(replica.unsyncedCount).toBe(0);
  });

  it("persists replica and outbox across restarts and wipes them on logout", async () => {
    const { replica, engine } = await setup();
    await engine.syncNow();
    const id = uuid();
    await replica.enqueue({
      entity: "item",
      entityId: id,
      op: "create",
      payload: itemPayload("Persistent", "a1"),
    });
    const deviceId = replica.deviceId;
    replica.close();

    const reopened = await Replica.open(name, actor, uuid);
    expect(reopened.deviceId).toBe(deviceId);
    expect(reopened.getView().synced).toBe(true);
    expect(reopened.getView().listsById.get(LIST)?.name).toBe("Groceries");
    expect(reopened.getView().itemsOf(LIST)[0]?.name).toBe("Persistent");
    expect(reopened.outbox.pendingCount).toBe(1);
    reopened.close();

    await LocalDb.destroy(name);
    const fresh = await Replica.open(name, actor, uuid);
    expect(fresh.getView().synced).toBe(false);
    expect(fresh.outbox.list()).toHaveLength(0);
    expect(fresh.getView().lists).toHaveLength(0);
    fresh.close();
  });

  it("refuses to queue changes for read-only accounts", async () => {
    const { replica } = await setup();
    replica.readOnly = true;
    await expect(
      replica.enqueue({ entity: "item", entityId: uuid(), op: "check" }),
    ).rejects.toBeInstanceOf(ReadOnlyError);
  });

  it("backs off with jitter after failures and recovers", async () => {
    const { server, engine } = await setup();
    server.online = false;
    await engine.syncNow();
    expect(engine.getStatus()).toMatchObject({ online: false, syncing: false });
    server.online = true;
    await engine.syncNow();
    expect(engine.getStatus()).toMatchObject({
      online: true,
      error: null,
    });
    expect(engine.getStatus().lastSyncedAt).not.toBeNull();
  });
});

describe("two tabs on one local database", () => {
  it("keep every queued mutation and send each exactly once", async () => {
    const server = new MemoryServer();
    const tabA = await Replica.open(name, actor, uuid);
    const tabB = await Replica.open(name, actor, uuid);
    const engineA = new SyncEngine(tabA, server, {
      listen: false,
      intervalMs: 0,
    });
    const engineB = new SyncEngine(tabB, server, {
      listen: false,
      intervalMs: 0,
    });
    engines.push(engineA, engineB);
    await engineA.syncNow();
    await engineB.syncNow();

    server.online = false;
    const [one, two] = [uuid(), uuid()];
    await Promise.all([
      tabA.enqueue({
        entity: "item",
        entityId: one,
        op: "create",
        payload: itemPayload("Milk", "a1"),
      }),
      tabB.enqueue({
        entity: "item",
        entityId: two,
        op: "create",
        payload: itemPayload("Eggs", "a2"),
      }),
    ]);
    // Neither tab overwrote the other's entry in IndexedDB.
    const stored = await (await LocalDb.open(name)).load();
    expect(stored.outbox).toHaveLength(2);

    server.online = true;
    await Promise.all([engineA.syncNow(), engineB.syncNow()]);
    await engineA.syncNow();
    await engineB.syncNow();
    expect(server.applied.filter((m) => m.op === "create")).toHaveLength(2);
    expect(tabA.outbox.pendingCount).toBe(0);
    expect(tabB.outbox.pendingCount).toBe(0);
    for (const tab of [tabA, tabB]) {
      const names = tab
        .getView()
        .itemsOf(LIST)
        .map((i) => i.name)
        .sort();
      expect(names).toEqual(["Eggs", "Milk"]);
    }
  });
});

describe("retryable rejections", () => {
  it("stop retrying and become visible after the attempt cap", async () => {
    const { server, replica, engine } = await setup();
    await engine.syncNow();
    server.reject = () => "entity_not_found"; // retryable code
    await replica.enqueue({
      entity: "item",
      entityId: uuid(),
      op: "check",
    });
    for (let i = 0; i < 10; i++) await engine.syncNow();
    expect(replica.outbox.pendingCount).toBe(0);
    expect(replica.getView().rejected).toHaveLength(1);
    expect(replica.getView().rejected[0]?.code).toBe("retries_exhausted");
  });
});
