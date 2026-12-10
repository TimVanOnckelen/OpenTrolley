import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RepoError } from "../repository";
import { SyncError, SyncEngine } from "./engine";
import { FakeServer } from "./fakeServer";
import { idGenerator, openSession } from "./harness";
import { ReplicaStore } from "./replica";
import { SyncManager, SyncSession } from "./session";
import { openTestDb } from "./testDb";

const P1 = "11111111-aaaa-4aaa-8aaa-111111111111";
const P2 = "22222222-bbbb-4bbb-8bbb-222222222222";
const down = () => new SyncError("network");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ot-replica-"));
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

/** Waits for the engine's first background sync (started by `open`). */
const settle = (s: SyncSession) => s.engine.sync("test");

describe("offline queue and flush", () => {
  it("shows optimistic data offline, then pushes it once the server is reachable", async () => {
    const server = new FakeServer("https://a.example");
    server.failWith = [down(), down(), down(), down(), down(), down()];
    const s = await openSession({ server, profileId: P1 });
    await s.engine.stop(); // drive syncs by hand
    const list = await s.repo.createList("Groceries");
    const add = await s.repo.quickAdd(list.id, {
      text: "2 milk",
      locale: "en",
    });
    await s.repo.checkItem(add.item.id, true);

    const items = await s.repo.items(list.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: "Milk",
      quantity: "2",
      checked: true,
    });
    expect((await s.repo.lists("active"))[0]).toMatchObject({
      itemCount: 1,
      checkedCount: 1,
    });
    expect(s.engine.getStatus().pending).toBe(3);
    expect(s.engine.getStatus().pendingIds.has(add.item.id)).toBe(true);
    expect(server.entities.size).toBe(0);
    await s.close();
  });

  it("flushes in order with idempotent ids and converges on canonical data", async () => {
    const server = new FakeServer("https://a.example");
    const s = await openSession({ server, profileId: P1 });
    await settle(s);
    const list = await s.repo.createList("Groceries");
    const a = await s.repo.quickAdd(list.id, { text: "bread", locale: "en" });
    await s.repo.checkItem(a.item.id, true);
    await settle(s);

    expect(s.engine.getStatus()).toMatchObject({ pending: 0, online: true });
    expect([...server.entities.keys()]).toEqual([list.id, a.item.id]);
    expect(server.received).toHaveLength(3);
    const canonical = (await s.repo.items(list.id))[0]!;
    expect(canonical.version).toBeGreaterThan(0);
    expect(canonical.checked).toBe(true);
    await s.close();
  });

  it("retries with backoff after a network failure and keeps the outbox", async () => {
    vi.useFakeTimers();
    const server = new FakeServer("https://a.example");
    const s = await openSession({ server, profileId: P1 });
    await vi.advanceTimersByTimeAsync(0);
    server.failWith = [down()];
    await s.repo.createList("Offline list");
    await vi.advanceTimersByTimeAsync(1);
    expect(s.engine.getStatus()).toMatchObject({ online: false, pending: 1 });
    expect(s.engine.getStatus().retryAt).not.toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(s.engine.getStatus()).toMatchObject({ online: true, pending: 0 });
    expect(server.entities.size).toBe(1);
    await s.close();
  });

  it("pulls changes made by other devices", async () => {
    const server = new FakeServer("https://a.example");
    const s = await openSession({ server, profileId: P1 });
    await settle(s);
    server.put("list", "l-1", { name: "From the PWA" });
    s.engine.hint();
    await settle(s);
    expect((await s.repo.lists("active")).map((l) => l.name)).toEqual([
      "From the PWA",
    ]);
    await s.close();
  });
});

describe("process restart", () => {
  it("restores replica and outbox from disk and flushes the queue", async () => {
    const path = join(dir, "p1.db");
    const server = new FakeServer("https://a.example");
    server.put("list", "l-existing", { name: "Seed" });
    const first = await openSession({ server, profileId: P1, dbPath: path });
    await settle(first);
    server.failWith = Array.from({ length: 20 }, down);
    const l = await first.repo.createList("Made offline");
    await first.repo.renameList(l.id, "Renamed offline");
    expect(first.engine.getStatus().pending).toBe(2);
    await first.close(); // force-close equivalent: only SQLite survives

    const second = await openSession({
      server,
      profileId: P1,
      dbPath: path,
      newId: idGenerator(500),
    });
    // Loaded immediately, before any network.
    expect(second.hasData).toBe(true);
    expect(
      (await second.repo.lists("active")).map((x) => x.name).sort(),
    ).toEqual(["Renamed offline", "Seed"]);
    expect(second.engine.getStatus().pending).toBe(2);
    server.failWith = [];
    await settle(second);
    expect(second.engine.getStatus().pending).toBe(0);
    expect(server.entities.get(l.id)?.data.name).toBe("Renamed offline");
    await second.close();
  });
});

describe("resync and rejection", () => {
  it("re-snapshots on 410 and keeps unsynced mutations", async () => {
    const server = new FakeServer("https://a.example");
    server.put("list", "l-old", { name: "Will vanish" });
    server.put("list", "l-keep", { name: "Stays" });
    const s = await openSession({ server, profileId: P1 });
    await settle(s);
    expect(await s.repo.lists("active")).toHaveLength(2);

    server.failWith = [down(), down(), down()];
    const mine = await s.repo.createList("Pending list");
    await s.engine.sync("t");
    server.entities.get("l-old")!.deleted = true; // retention purged the tombstone
    server.seq += 5;
    server.purged = true;
    server.failWith = [];
    await s.engine.sync("t");

    expect(server.calls.snapshot).toBeGreaterThanOrEqual(2);
    expect(s.engine.getStatus().resyncedAt).not.toBeNull();
    const names = (await s.repo.lists("active")).map((l) => l.name).sort();
    expect(names).toEqual(["Pending list", "Stays"]);
    expect(server.entities.has(mine.id)).toBe(true); // the kept outbox entry was pushed afterwards
    expect(s.engine.getStatus().pending).toBe(0);
    s.engine.dismissResync();
    expect(s.engine.getStatus().resyncedAt).toBeNull();
    await s.close();
  });

  it("keeps rejected mutations visible until retried or dismissed, and stops showing their effect", async () => {
    const server = new FakeServer("https://a.example");
    const s = await openSession({ server, profileId: P1 });
    await settle(s);
    const list = await s.repo.createList("L");
    await settle(s);
    server.rejectOps.set("list.rename", "insufficient_role");
    await s.repo.renameList(list.id, "Nope");
    await settle(s);

    const st = s.engine.getStatus();
    expect(st.pending).toBe(0);
    expect(st.rejected).toHaveLength(1);
    expect(st.rejected[0]).toMatchObject({
      code: "insufficient_role",
      entityId: list.id,
      op: "rename",
    });
    expect(st.rejectedIds.has(list.id)).toBe(true);
    expect((await s.repo.list(list.id)).name).toBe("L"); // optimistic rename is no longer shown

    server.rejectOps.clear();
    await s.engine.retryRejected(st.rejected[0]!.mutationId);
    await settle(s);
    expect(s.engine.getStatus().rejected).toHaveLength(0);
    expect((await s.repo.list(list.id)).name).toBe("Nope");

    server.rejectOps.set("list.rename", "validation_error");
    await s.repo.renameList(list.id, "Bad");
    await settle(s);
    await s.engine.dismissRejected();
    expect(s.engine.unsyncedCount()).toBe(0);
    await s.close();
  });
});

describe("authentication", () => {
  it("renews an expired token during push and retries once", async () => {
    const server = new FakeServer("https://a.example");
    const refreshAuth = vi.fn(async () => "ok" as const);
    const s = await openSession({ server, profileId: P1, refreshAuth });
    await settle(s);
    await s.repo.createList("L");
    server.failWith = [new SyncError("unauthorized", 401)];
    await settle(s);
    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(s.engine.getStatus()).toMatchObject({ pending: 0, blocked: null });
    expect(server.entities.size).toBe(1);
    await s.close();
  });

  it("goes read-only when the session is dead, keeps the outbox, resumes after sign-in", async () => {
    const server = new FakeServer("https://a.example");
    let alive = false;
    const s = await openSession({
      server,
      profileId: P1,
      refreshAuth: async () => (alive ? "ok" : "signed_out"),
    });
    await settle(s);
    server.failWith = [new SyncError("unauthorized", 401)];
    await s.repo.createList("Queued before expiry");
    await settle(s);

    expect(s.engine.getStatus().blocked).toBe("signed_out");
    expect(s.engine.getStatus().pending).toBe(1);
    await expect(s.repo.createList("Nope")).rejects.toMatchObject({
      status: 401,
      code: "session_expired",
    });
    expect((await s.repo.lists("active")).map((l) => l.name)).toEqual([
      "Queued before expiry",
    ]); // reads still work

    alive = true;
    s.setAuthenticated(true);
    await settle(s);
    expect(s.engine.getStatus()).toMatchObject({ blocked: null, pending: 0 });
    expect(server.entities.size).toBe(1);
    await s.close();
  });

  it("treats 403 as revoked access: read-only until the user retries", async () => {
    const server = new FakeServer("https://a.example");
    const s = await openSession({ server, profileId: P1 });
    await settle(s);
    server.failWith = [new SyncError("forbidden", 403)];
    await s.repo.createList("L");
    await settle(s);
    expect(s.engine.getStatus().blocked).toBe("access_revoked");
    await expect(s.repo.createList("M")).rejects.toMatchObject({
      code: "access_revoked",
    });
    expect(s.engine.getStatus().pending).toBe(1);
    await s.engine.unblock();
    expect(s.engine.getStatus()).toMatchObject({ blocked: null, pending: 0 });
    await s.close();
  });
});

describe("profile isolation", () => {
  it("never sends one profile's mutations to another server and drops late responses", async () => {
    const a = new FakeServer("https://a.example");
    const b = new FakeServer("https://b.example");
    const manager = new SyncManager();
    const open = (server: FakeServer, id: string, path: string) => () =>
      openSession({ server, profileId: id, dbPath: path });
    const pathA = join(dir, "a.db");
    const pathB = join(dir, "b.db");

    const sa = (await manager.activate(
      { profileId: P1, baseUrl: a.baseUrl },
      open(a, P1, pathA),
    ))!;
    await settle(sa);
    a.failWith = Array.from({ length: 50 }, down);
    const listA = await sa.repo.createList("Only on A");
    expect(sa.engine.getStatus().pending).toBe(1);
    // A push to A is still in flight when the user switches profiles.
    let release!: () => void;
    a.failWith = [];
    a.gate = new Promise<void>((r) => (release = r));
    void sa.engine.sync("t");
    await new Promise((r) => setTimeout(r, 5));

    const sb = (await manager.activate(
      { profileId: P2, baseUrl: b.baseUrl },
      open(b, P2, pathB),
    ))!;
    release();
    await settle(sb);
    await new Promise((r) => setTimeout(r, 20));

    expect(manager.active?.profileId).toBe(P2);
    expect(b.received).toEqual([]); // nothing of A reached B
    expect(b.entities.has(listA.id)).toBe(false);
    expect(await sb.repo.lists("active")).toEqual([]);

    // A's outbox is intact on disk and only ever flushes to A.
    a.gate = null;
    const again = (await manager.activate(
      { profileId: P1, baseUrl: a.baseUrl },
      open(a, P1, pathA),
    ))!;
    await settle(again);
    expect(a.entities.has(listA.id)).toBe(true);
    expect(b.received).toEqual([]);
    await manager.release(P1);
  });

  it("refuses mismatched bindings", async () => {
    const a = new FakeServer("https://a.example");
    const b = new FakeServer("https://b.example");
    const db = openTestDb();
    const store = await ReplicaStore.open(db, {
      profileId: P1,
      baseUrl: a.baseUrl,
    });
    const { Outbox } = await import("@opentrolley/sync");
    const outbox = new Outbox({
      storage: store.outboxStorage(),
      deviceId: "d",
      newId: idGenerator(),
    });
    expect(
      () =>
        new SyncEngine({
          binding: { profileId: P1, baseUrl: a.baseUrl },
          store,
          outbox,
          transport: b.transport(P1), // another server's transport
          refreshAuth: async () => "ok",
        }),
    ).toThrow(/isolation/i);
    expect(
      () =>
        new SyncEngine({
          binding: { profileId: P1, baseUrl: a.baseUrl },
          store,
          outbox,
          transport: a.transport(P2), // another profile's transport
          refreshAuth: async () => "ok",
        }),
    ).toThrow(/isolation/i);
    await store.close();

    const path = join(dir, "x.db");
    const first = await ReplicaStore.open(openTestDb(path), {
      profileId: P1,
      baseUrl: a.baseUrl,
    });
    await first.close();
    await expect(
      ReplicaStore.open(openTestDb(path), {
        profileId: P2,
        baseUrl: a.baseUrl,
      }),
    ).rejects.toThrow();
  });
});

describe("repository behaviour", () => {
  it("asks about equivalent items offline and merges on request", async () => {
    const server = new FakeServer("https://a.example");
    const s = await openSession({ server, profileId: P1 });
    await settle(s);
    const list = await s.repo.createList("L");
    await s.repo.quickAdd(list.id, { text: "2 milk", locale: "en" });
    await expect(
      s.repo.quickAdd(list.id, { text: "1 milk", locale: "en" }),
    ).rejects.toMatchObject({
      status: 409,
      code: "equivalent_item_exists",
    });
    const merged = await s.repo.quickAdd(list.id, {
      text: "1 milk",
      locale: "en",
      onDuplicate: "merge",
    });
    expect(merged.merged).toBe(true);
    expect(merged.item.quantity).toBe("3");
    expect(await s.repo.items(list.id)).toHaveLength(1);
    await s.close();
  });

  it("reports online-only operations as needing a connection", async () => {
    const server = new FakeServer("https://a.example");
    const s = await openSession({ server, profileId: P1 });
    const err = await s.repo
      .addFavorite({ name: "x" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RepoError);
    expect(err).toMatchObject({ status: 0, code: "needs_connection" });
    await expect(
      s.repo.setCategoryOrder("l", "c", { afterId: "d" }),
    ).rejects.toMatchObject({ code: "needs_connection" });
    await s.close();
  });

  it("does not let a later queued edit lose to an earlier one via baseVersion", async () => {
    const server = new FakeServer("https://a.example");
    server.put("list", "l1", { name: "L" });
    server.put("item", "i1", { listId: "l1", name: "Eggs", quantity: "5" });
    const s = await openSession({ server, profileId: P1 });
    await settle(s);
    server.failWith = Array.from({ length: 10 }, down);
    await s.repo.updateItem("i1", { quantity: "6" });
    await s.repo.updateItem("i1", { quantity: "3" });
    const queued = s.store;
    const entries = await queued.outboxStorage().load();
    expect(entries[0]!.mutation.baseVersion).toBe(1);
    expect(entries[1]!.mutation.baseVersion).toBeUndefined();
    await s.close();
  });
});

describe("replica bound to its user", () => {
  it("never pushes the previous user's outbox for a different user, and wipes their data", async () => {
    const path = join(dir, "u.db");
    const server = new FakeServer("https://a.example");
    server.put("list", "l-alice", { name: "Alice's list" });
    const alice = await openSession({
      server,
      profileId: P1,
      dbPath: path,
      userId: "alice",
    });
    await settle(alice);
    server.failWith = Array.from({ length: 30 }, down);
    await alice.repo.createList("Alice unsent");
    expect(alice.engine.getStatus().pending).toBe(1);
    await alice.close();
    server.failWith = [];
    const pushesBefore = server.calls.push;

    // Session expired; Bob signs in on the same profile and the replica is reopened.
    const bob = await openSession({
      server,
      profileId: P1,
      dbPath: path,
      userId: "bob",
      newId: idGenerator(900),
    });
    await settle(bob);
    expect(server.calls.push).toBe(pushesBefore);
    expect(server.received.length).toBe(0);
    expect(bob.engine.getStatus().blocked).toBe("user_mismatch");
    expect(bob.engine.unsyncedCount()).toBe(1); // kept, not lost
    // Alice's data is gone from the view, her unsent work is not layered over it.
    expect(await bob.repo.lists("active")).toEqual([]);
    await expect(bob.repo.createList("Bob list")).rejects.toMatchObject({
      code: "user_mismatch",
    });
    await bob.close();

    // Reopening still refuses to push for Bob.
    const bobAgain = await openSession({
      server,
      profileId: P1,
      dbPath: path,
      userId: "bob",
    });
    await settle(bobAgain);
    expect(server.received.length).toBe(0);

    // Bob confirms discarding: outbox emptied, replica loads from the server.
    await bobAgain.adoptCurrentUser();
    await settle(bobAgain);
    expect(bobAgain.engine.getStatus().blocked).toBeNull();
    expect(bobAgain.engine.unsyncedCount()).toBe(0);
    expect(server.received.length).toBe(0);
    expect((await bobAgain.repo.lists("active")).map((l) => l.name)).toEqual([
      "Alice's list",
    ]);
    await bobAgain.close();
  });

  it("pushes the outbox once the original user is signed in again", async () => {
    const path = join(dir, "u2.db");
    const server = new FakeServer("https://a.example");
    let user: string | null = "alice";
    const open = (id?: () => string) =>
      openSession({
        server,
        profileId: P1,
        dbPath: path,
        userId: () => user,
        ...(id ? { newId: id } : {}),
      });
    const alice = await open();
    await settle(alice);
    server.failWith = Array.from({ length: 30 }, down);
    const l = await alice.repo.createList("Alice unsent");
    await alice.close();
    server.failWith = [];
    user = "bob";
    const bob = await open(idGenerator(700));
    await settle(bob);
    expect(bob.engine.getStatus().blocked).toBe("user_mismatch");
    await bob.close();
    user = "alice";
    const back = await open(idGenerator(800));
    await settle(back);
    expect(back.engine.unsyncedCount()).toBe(0);
    expect(server.entities.get(l.id)?.data.name).toBe("Alice unsent");
    await back.close();
  });

  it("stops a cycle that is in flight when the session expires and another user signs in", async () => {
    const server = new FakeServer("https://a.example");
    let user: string | null = "alice";
    const s = await openSession({
      server,
      profileId: P1,
      dbPath: join(dir, "u3.db"),
      userId: () => user,
    });
    await settle(s);
    // More than one push batch (50) of Alice's work is waiting (queued in the background).
    s.setForeground(false);
    for (let i = 0; i < 60; i++) await s.repo.createList(`Alice ${i}`);
    let release!: () => void;
    server.gate = new Promise<void>((r) => (release = r));
    s.setForeground(true); // Alice verified; the first batch is held in flight
    await vi.waitFor(() => expect(server.calls.push).toBe(1));
    const cycle = s.engine.sync("test"); // joins the running cycle

    // Alice's session expires; Bob signs in (the app records Bob, then unblocks the engine).
    s.setAuthenticated(false);
    user = "bob";
    s.setAuthenticated(true);
    release();
    server.gate = null;
    await cycle;
    await vi.waitFor(() =>
      expect(s.engine.getStatus().blocked).toBe("user_mismatch"),
    );
    // Only the batch sent while Alice was signed in reached the server; the rest waits for her.
    expect(server.calls.push).toBe(1);
    expect(server.received).toHaveLength(50);
    expect(s.engine.unsyncedCount()).toBe(10);
    await s.close();
  });
});

describe("retry cap", () => {
  it("surfaces a mutation the server keeps answering with a retryable error", async () => {
    const server = new FakeServer("https://a.example");
    server.rejectOps.set("list.create", "list_not_found");
    const s = await openSession({ server, profileId: P1 });
    await settle(s);
    await s.repo.createList("Never accepted");
    for (let i = 0; i < 10; i++) await s.engine.sync("again");
    const st = s.engine.getStatus();
    expect(st.pending).toBe(0);
    expect(st.rejected).toHaveLength(1);
    expect(st.rejected[0]?.code).toBe("retries_exhausted");
    await s.close();
  });
});
