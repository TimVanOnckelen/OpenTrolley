import { randomUUID } from "node:crypto";

import { PrismaClient, type Role } from "@prisma/client";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "../modules/auth/password.js";
import {
  GOOD_PASSWORD,
  TEST_DATABASE_URL,
  createTestApp,
  json,
  migrateTestDatabase,
  resetDatabase,
  setupBody,
} from "./helpers.js";

type Member = {
  userId: string;
  call: (
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    payload?: unknown,
  ) => Promise<LightMyRequestResponse>;
};

describe.skipIf(!TEST_DATABASE_URL)(
  "sync protocol (integration, PostgreSQL)",
  () => {
    let app: FastifyInstance;
    let prisma: PrismaClient;
    let householdId: string;
    let owner: Member;
    let editor: Member;
    let viewer: Member;
    let clock = 1_000;

    beforeAll(async () => {
      migrateTestDatabase();
      app = await createTestApp();
      prisma = new PrismaClient({
        datasources: { db: { url: TEST_DATABASE_URL! } },
      });
    });
    afterAll(async () => {
      await prisma.$disconnect();
      await app.close();
    });

    const member = (token: string, userId: string): Member => ({
      userId,
      call: (method, url, payload) =>
        app.inject({
          method,
          url,
          headers: { authorization: `Bearer ${token}` },
          ...(payload === undefined ? {} : { payload: payload as object }),
        }),
    });

    async function addMember(role: Role, email: string): Promise<Member> {
      const user = await prisma.user.create({
        data: {
          email,
          displayName: email,
          passwordHash: await hashPassword(GOOD_PASSWORD),
          memberships: { create: { householdId, role } },
        },
      });
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email, password: GOOD_PASSWORD, client: "mobile" },
      });
      return member(json(response).tokens.accessToken, user.id);
    }

    beforeEach(async () => {
      await resetDatabase();
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/setup",
        payload: setupBody({ client: "mobile" }),
      });
      const body = json(response);
      householdId = body.user.householdId;
      owner = member(body.tokens.accessToken, body.user.id);
      editor = await addMember("editor", "editor@example.com");
      viewer = await addMember("viewer", "viewer@example.com");
      clock = 1_000;
    });

    const mut = (
      entity: "item" | "list",
      entityId: string,
      op: string,
      payload: Record<string, unknown> = {},
      extra: Record<string, unknown> = {},
    ) => ({
      mutationId: randomUUID(),
      deviceId: "dev-a",
      entity,
      entityId,
      op,
      payload,
      clientTime: ++clock,
      ...extra,
    });
    const push = async (m: Member, ...mutations: unknown[]) => {
      const response = await m.call("POST", "/api/v1/sync/push", {
        mutations,
      });
      expect(response.statusCode).toBe(200);
      return json(response).results as Array<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
    };
    const pull = (m: Member, cursor = "0", limit = 200) =>
      m.call("GET", `/api/v1/sync/pull?cursor=${cursor}&limit=${limit}`);

    async function seedItem(name = "Milk") {
      const listId = randomUUID();
      const itemId = randomUUID();
      const [l, i] = await push(
        editor,
        mut("list", listId, "create", { name: "Groceries" }),
        mut("item", itemId, "create", { listId, name, quantity: "1" }),
      );
      expect(l!.status).toBe("accepted");
      expect(i!.status).toBe("accepted");
      return { listId, itemId, version: i!.change.data.version as number };
    }

    it("creates entities and replays a retried mutation idempotently", async () => {
      const listId = randomUUID();
      const itemId = randomUUID();
      const batch = [
        mut("list", listId, "create", { name: "Groceries" }),
        mut("item", itemId, "create", { listId, name: "Eggs", quantity: "6" }),
      ];
      const first = await push(editor, ...batch);
      expect(first.map((r) => r.status)).toEqual(["accepted", "accepted"]);
      const activityBefore = await prisma.activityEvent.count();
      const again = await push(editor, ...batch);
      expect(again.map((r) => r.duplicate)).toEqual([true, true]);
      expect(again[1]!.change.id).toBe(itemId);
      expect(await prisma.activityEvent.count()).toBe(activityBefore);
      expect(await prisma.shoppingItem.count()).toBe(1);
      expect(await prisma.syncMutation.count()).toBe(2);
    });

    it("rejects mutation id reuse with different content", async () => {
      const { itemId } = await seedItem();
      const a = mut("item", itemId, "update", { note: "x" });
      await push(editor, a);
      const [r] = await push(editor, { ...a, payload: { note: "y" } });
      expect(r!.code).toBe("mutation_id_reuse");
    });

    it("rejects invalid mutations individually without failing the batch", async () => {
      const { itemId } = await seedItem();
      const results = await push(
        editor,
        mut("item", itemId, "update", { name: "" }),
        { ...mut("item", itemId, "update", {}), op: "explode" },
        mut("item", itemId, "update", { note: "ok" }),
      );
      expect(results.map((r) => r.code ?? r.status)).toEqual([
        "validation_error",
        "validation_error",
        "accepted",
      ]);
    });

    it("handles out-of-order batches: the dependent mutation is retryable", async () => {
      const listId = randomUUID();
      const itemId = randomUUID();
      const create = mut("item", itemId, "create", { listId, name: "Tea" });
      const update = mut("item", itemId, "update", { note: "green" });
      const lst = mut("list", listId, "create", { name: "L" });
      const first = await push(editor, update, create);
      expect(first[0]).toMatchObject({
        status: "rejected",
        code: "entity_not_found",
        retryable: true,
      });
      expect(first[1]!.code).toBe("list_not_found");
      await push(editor, lst);
      const second = await push(editor, create, update);
      expect(second.map((r) => r.status)).toEqual(["accepted", "accepted"]);
      expect(second[1]!.change.data.note).toBe("green");
    });

    it("merges different-field edits and converges same-field conflicts", async () => {
      const { itemId, version } = await seedItem();
      const a = { deviceId: "dev-a", baseVersion: version };
      const b = { deviceId: "dev-b", baseVersion: version };
      const results = await push(
        editor,
        mut(
          "item",
          itemId,
          "update",
          { name: "Oat milk" },
          { ...a, clientTime: 5000 },
        ),
        mut(
          "item",
          itemId,
          "update",
          { note: "fresh" },
          { ...b, clientTime: 4000 },
        ),
        // same field, older stamp arrives later: loses
        mut(
          "item",
          itemId,
          "update",
          { name: "Old name" },
          { ...b, clientTime: 4500 },
        ),
      );
      expect(results.map((r) => r.status)).toEqual([
        "accepted",
        "accepted",
        "conflict_resolved",
      ]);
      expect(results[2]!.conflicts).toEqual([
        { group: "name", resolution: "incoming_lost" },
      ]);
      const item = json(await owner.call("GET", `/api/v1/items/${itemId}`));
      expect(item.name).toBe("Oat milk");
      expect(item.note).toBe("fresh");
    });

    it("never silently loses a concurrent quantity edit", async () => {
      const { itemId, version } = await seedItem();
      await push(
        editor,
        mut(
          "item",
          itemId,
          "update",
          { quantity: "5" },
          { baseVersion: version, deviceId: "dev-a", clientTime: 9000 },
        ),
      );
      const [r] = await push(
        editor,
        mut(
          "item",
          itemId,
          "update",
          { quantity: "3" },
          { baseVersion: version, deviceId: "dev-b", clientTime: 9500 },
        ),
      );
      expect(r!.status).toBe("conflict_resolved");
      expect(r!.conflicts[0].resolution).toBe("max_quantity");
      expect(r!.change.data.quantity).toBe("5");
    });

    it("resolves check/uncheck races by stamp", async () => {
      const { itemId } = await seedItem();
      await push(
        editor,
        mut(
          "item",
          itemId,
          "uncheck",
          {},
          { clientTime: 7000, deviceId: "dev-b" },
        ),
      );
      const [check] = await push(
        editor,
        mut(
          "item",
          itemId,
          "check",
          {},
          { clientTime: 6000, deviceId: "dev-a" },
        ),
      );
      // the uncheck at 7000 already stamped the group; the older check is superseded
      expect(check!.change.data.checked).toBe(false);
      const [later] = await push(
        editor,
        mut(
          "item",
          itemId,
          "check",
          {},
          { clientTime: 8000, deviceId: "dev-a" },
        ),
      );
      expect(later!.change.data.checked).toBe(true);
    });

    it("tombstone wins over an edit unless restored later", async () => {
      const { itemId, version } = await seedItem();
      const [del] = await push(
        editor,
        mut("item", itemId, "delete", {}, { clientTime: 5000 }),
      );
      expect(del!.change.deleted).toBe(true);
      const [edit] = await push(
        editor,
        mut(
          "item",
          itemId,
          "update",
          { name: "Edited" },
          { baseVersion: version, clientTime: 5100 },
        ),
      );
      expect(edit).toMatchObject({ status: "conflict_resolved" });
      expect(edit!.change.deleted).toBe(true);
      expect(edit!.change.data.name).toBe("Milk");
      const [oldRestore] = await push(
        editor,
        mut("item", itemId, "restore", {}, { clientTime: 4000 }),
      );
      expect(oldRestore!.change.deleted).toBe(true);
      const [restore] = await push(
        editor,
        mut("item", itemId, "restore", {}, { clientTime: 6000 }),
      );
      expect(restore!.change.deleted).toBe(false);
    });

    it("rejects viewers visibly and changes nothing", async () => {
      const { itemId } = await seedItem();
      const seqBefore = (await prisma.householdSeq.findUnique({
        where: { householdId },
      }))!.lastSeq;
      const [r] = await push(viewer, mut("item", itemId, "delete"));
      expect(r).toMatchObject({
        status: "rejected",
        code: "insufficient_role",
        retryable: false,
      });
      expect(
        (await prisma.householdSeq.findUnique({ where: { householdId } }))!
          .lastSeq,
      ).toBe(seqBefore);
      expect(
        (await prisma.shoppingItem.findUnique({ where: { id: itemId } }))!
          .deletedAt,
      ).toBeNull();
    });

    it("lets viewers pull and snapshot", async () => {
      await seedItem();
      const snap = json(await viewer.call("GET", "/api/v1/sync/snapshot"));
      expect(snap.items).toHaveLength(1);
      expect(snap.lists).toHaveLength(1);
      expect(snap.categories.length).toBeGreaterThan(5);
      const after = json(await pull(viewer, snap.cursor));
      expect(after.changes).toEqual([]);
      expect(after.cursor).toBe(snap.cursor);
    });

    it("pulls tombstones and paginates deterministically", async () => {
      const { listId, itemId } = await seedItem();
      for (let i = 0; i < 12; i++)
        await push(
          editor,
          mut("item", randomUUID(), "create", { listId, name: `Item ${i}` }),
        );
      await push(editor, mut("item", itemId, "delete"));
      const seen = new Map<string, any>(); // eslint-disable-line @typescript-eslint/no-explicit-any
      let cursor = "0";
      let pages = 0;
      for (;;) {
        const page = json(await pull(editor, cursor, 5));
        pages++;
        for (const c of page.changes) seen.set(`${c.entity}:${c.id}`, c);
        const seqs = page.changes.map((c: { serverSeq: string }) =>
          BigInt(c.serverSeq),
        );
        expect(seqs).toEqual([...seqs].sort((a, b) => (a < b ? -1 : 1)));
        cursor = page.cursor;
        if (!page.hasMore) break;
      }
      expect(pages).toBeGreaterThan(2);
      expect(seen.get(`item:${itemId}`).deleted).toBe(true);
      expect(
        [...seen.keys()].filter((k) => k.startsWith("item:")),
      ).toHaveLength(13);
    });

    it("never skips a change when writes commit during pagination", async () => {
      const { listId } = await seedItem();
      const created = new Set<string>();
      const writer = (async () => {
        for (let batch = 0; batch < 8; batch++) {
          await Promise.all(
            Array.from({ length: 5 }, async () => {
              const id = randomUUID();
              const [r] = await push(
                editor,
                mut("item", id, "create", {
                  listId,
                  name: `n${id.slice(0, 4)}`,
                }),
              );
              if (r!.status === "accepted") created.add(id);
            }),
          );
        }
      })();
      const seen = new Set<string>();
      let cursor = "0";
      const drain = async () => {
        for (;;) {
          const page = json(await pull(owner, cursor, 4));
          for (const c of page.changes) if (c.entity === "item") seen.add(c.id);
          cursor = page.cursor;
          if (!page.hasMore) return;
        }
      };
      while (created.size < 40) {
        await drain();
        await new Promise((r) => setTimeout(r, 5));
      }
      await writer;
      await drain();
      for (const id of created) expect(seen.has(id)).toBe(true);
    });

    it("requires a resync when the cursor predates purged tombstones or the server", async () => {
      await seedItem();
      const head = (await prisma.householdSeq.findUnique({
        where: { householdId },
      }))!.lastSeq;
      await prisma.householdSeq.update({
        where: { householdId },
        data: { purgedThroughSeq: head },
      });
      const stale = await pull(editor, "1");
      expect(stale.statusCode).toBe(410);
      expect(json(stale).error.code).toBe("resync_required");
      expect((await pull(editor, "0")).statusCode).toBe(200);
      expect((await pull(editor, head.toString())).statusCode).toBe(200);
      const future = await pull(editor, (head + 100n).toString());
      expect(future.statusCode).toBe(410);
      expect((await pull(editor, "abc")).statusCode).toBe(400);
    });

    it("requires authentication", async () => {
      const r = await app.inject({ method: "GET", url: "/api/v1/sync/pull" });
      expect(r.statusCode).toBe(401);
    });

    it("clamps a far-future clock without letting it win forever or reorder itself", async () => {
      const { itemId } = await seedItem();
      const future = Date.now() + 10 * 86_400_000;
      // Same far-future device edits the same field twice in one batch.
      const results = await push(
        editor,
        mut(
          "item",
          itemId,
          "update",
          { name: "First" },
          { clientTime: future },
        ),
        mut(
          "item",
          itemId,
          "update",
          { name: "Second" },
          { clientTime: future + 1 },
        ),
      );
      expect(results.map((r) => r.status)).toEqual(["accepted", "accepted"]);
      expect(
        json(await owner.call("GET", `/api/v1/items/${itemId}`)).name,
      ).toBe("Second");
      // Well after the clamp window, a correct clock wins again.
      const row = await prisma.shoppingItem.findUniqueOrThrow({
        where: { id: itemId },
      });
      const stamp = (row.fieldMeta as Record<string, { t: number }>).name!.t;
      expect(stamp).toBeLessThan(Date.now() + 6 * 60_000);
      const later = await push(
        owner,
        mut(
          "item",
          itemId,
          "update",
          { name: "Fixed" },
          { deviceId: "dev-ok", clientTime: stamp + 1 },
        ),
      );
      expect(later[0]!.status).toBe("accepted");
    });

    it("merges concurrent edits of two devices to the same state in any order", async () => {
      // Two independent households of state, same mutations in opposite order.
      const run = async (reverse: boolean) => {
        const { itemId, version } = await seedItem();
        const ms = [
          mut(
            "item",
            itemId,
            "update",
            { name: "A", quantity: "2" },
            { deviceId: "dev-a", baseVersion: version, clientTime: 20_000 },
          ),
          mut(
            "item",
            itemId,
            "update",
            { name: "B", quantity: "4", note: "n" },
            { deviceId: "dev-b", baseVersion: version, clientTime: 20_001 },
          ),
          mut(
            "item",
            itemId,
            "check",
            {},
            { deviceId: "dev-a", baseVersion: version, clientTime: 20_002 },
          ),
          mut(
            "item",
            itemId,
            "uncheck",
            {},
            { deviceId: "dev-b", baseVersion: version, clientTime: 20_003 },
          ),
        ];
        for (const m of reverse ? [...ms].reverse() : ms) await push(editor, m);
        const i = json(await owner.call("GET", `/api/v1/items/${itemId}`));
        return [i.name, i.quantity, i.note, i.checked];
      };
      const forward = await run(false);
      await resetAndRelogin();
      const backward = await run(true);
      expect(backward).toEqual(forward);
      expect(forward).toEqual(["B", "4", "n", false]);
    });

    async function resetAndRelogin() {
      await resetDatabase();
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/setup",
        payload: setupBody({ client: "mobile" }),
      });
      const body = json(response);
      householdId = body.user.householdId;
      owner = member(body.tokens.accessToken, body.user.id);
      editor = await addMember("editor", "editor@example.com");
    }
  },
);
