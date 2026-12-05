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
  token: string;
  userId: string;
  call: (
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    url: string,
    payload?: unknown,
  ) => Promise<LightMyRequestResponse>;
};

describe.skipIf(!TEST_DATABASE_URL)(
  "lists, items, categories, activity (integration, PostgreSQL)",
  () => {
    let app: FastifyInstance;
    let prisma: PrismaClient;
    let householdId: string;
    let owner: Member;
    let admin: Member;
    let editor: Member;
    let viewer: Member;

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

    function member(token: string, userId: string): Member {
      return {
        token,
        userId,
        call: (method, url, payload) =>
          app.inject({
            method,
            url,
            headers: { authorization: `Bearer ${token}` },
            ...(payload === undefined ? {} : { payload: payload as object }),
          }),
      };
    }

    async function login(email: string): Promise<string> {
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email, password: GOOD_PASSWORD, client: "mobile" },
      });
      expect(response.statusCode).toBe(200);
      return json(response).tokens.accessToken;
    }

    async function addMember(
      role: Role,
      email: string,
      displayName: string,
      hid = householdId,
    ): Promise<Member> {
      const user = await prisma.user.create({
        data: {
          email,
          displayName,
          passwordHash: await hashPassword(GOOD_PASSWORD),
          memberships: { create: { householdId: hid, role } },
        },
      });
      return member(await login(email), user.id);
    }

    beforeEach(async () => {
      await resetDatabase();
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/setup",
        payload: setupBody({ client: "mobile" }),
      });
      expect(response.statusCode).toBe(201);
      const body = json(response);
      householdId = body.user.householdId;
      owner = member(body.tokens.accessToken, body.user.id);
      admin = await addMember("admin", "admin@example.com", "Ada Admin");
      editor = await addMember("editor", "editor@example.com", "Eddie Editor");
      viewer = await addMember("viewer", "viewer@example.com", "Vera Viewer");
    });

    const createList = async (m: Member, name: string, extra = {}) => {
      const response = await m.call("POST", "/api/v1/lists", {
        name,
        ...extra,
      });
      expect(response.statusCode).toBe(201);
      return json(response);
    };
    const createItem = async (
      m: Member,
      listId: string,
      body: Record<string, unknown>,
    ) => {
      const response = await m.call(
        "POST",
        `/api/v1/lists/${listId}/items`,
        body,
      );
      expect([200, 201]).toContain(response.statusCode);
      return json(response).item;
    };
    const listNames = async (m: Member, status = "active") =>
      json(await m.call("GET", `/api/v1/lists?status=${status}`)).lists.map(
        (l: { name: string }) => l.name,
      );
    const itemNames = async (m: Member, listId: string, status = "all") =>
      json(
        await m.call("GET", `/api/v1/lists/${listId}/items?status=${status}`),
      ).items.map((i: { name: string }) => i.name);

    // ------------------------------------------------------------- lists

    describe("lists", () => {
      it("runs the full lifecycle with consistent ordering and filters", async () => {
        const a = await createList(editor, "Groceries");
        const b = await createList(editor, "Market");
        const c = await createList(editor, "Hardware");
        expect(await listNames(viewer)).toEqual([
          "Groceries",
          "Market",
          "Hardware",
        ]);

        // rename bumps the version
        const renamed = json(
          await editor.call("PATCH", `/api/v1/lists/${a.id}`, {
            name: " Food ",
          }),
        );
        expect(renamed.name).toBe("Food");
        expect(renamed.version).toBe(a.version + 1);

        // reorder: move Hardware before Market, then Food to the end
        await editor.call("POST", `/api/v1/lists/${c.id}/move`, {
          beforeId: b.id,
        });
        expect(await listNames(viewer)).toEqual(["Food", "Hardware", "Market"]);
        await editor.call("POST", `/api/v1/lists/${a.id}/move`, {});
        expect(await listNames(viewer)).toEqual(["Hardware", "Market", "Food"]);
        await editor.call("POST", `/api/v1/lists/${a.id}/move`, {
          afterId: c.id,
        });
        expect(await listNames(viewer)).toEqual(["Hardware", "Food", "Market"]);

        // moving touches only the moved list's rank
        const after = json(await viewer.call("GET", `/api/v1/lists/${b.id}`));
        expect(after.rank).toBe(b.rank);
        expect(after.version).toBe(b.version);

        // archive / unarchive
        const archived = json(
          await editor.call("POST", `/api/v1/lists/${b.id}/archive`),
        );
        expect(archived.archivedAt).not.toBeNull();
        expect(await listNames(viewer)).toEqual(["Hardware", "Food"]);
        expect(await listNames(viewer, "archived")).toEqual(["Market"]);
        expect(await listNames(viewer, "all")).toHaveLength(3);
        await editor.call("POST", `/api/v1/lists/${b.id}/unarchive`);
        expect(await listNames(viewer, "archived")).toEqual([]);

        // delete -> tombstone -> restore, items preserved
        await createItem(editor, c.id, { name: "Hammer" });
        const deleted = json(
          await editor.call("DELETE", `/api/v1/lists/${c.id}`),
        );
        expect(deleted.deletedAt).not.toBeNull();
        expect(await listNames(viewer)).toEqual(["Food", "Market"]);
        expect(await listNames(viewer, "deleted")).toEqual(["Hardware"]);
        expect(
          (await editor.call("GET", `/api/v1/lists/${c.id}/items`)).statusCode,
        ).toBe(404);
        expect(
          (
            await editor.call("POST", `/api/v1/lists/${c.id}/items`, {
              name: "x",
            })
          ).statusCode,
        ).toBe(404);
        const restored = json(
          await editor.call("POST", `/api/v1/lists/${c.id}/restore`),
        );
        expect(restored.deletedAt).toBeNull();
        expect(await itemNames(viewer, c.id)).toEqual(["Hammer"]);
        // a restored list returns to its old position
        expect(await listNames(viewer)).toEqual(["Hardware", "Food", "Market"]);
      });

      it("reports item counts and repeating transitions is a no-op", async () => {
        const list = await createList(editor, "Groceries");
        const item = await createItem(editor, list.id, { name: "Milk" });
        await createItem(editor, list.id, { name: "Bread" });
        await editor.call("POST", `/api/v1/items/${item.id}/check`);
        const overview = json(await viewer.call("GET", "/api/v1/lists"))
          .lists[0];
        expect(overview.itemCount).toBe(2);
        expect(overview.checkedCount).toBe(1);

        const first = json(
          await editor.call("POST", `/api/v1/lists/${list.id}/archive`),
        );
        const again = json(
          await editor.call("POST", `/api/v1/lists/${list.id}/archive`),
        );
        expect(again.version).toBe(first.version);
      });

      it("validates input", async () => {
        const bad = async (payload: unknown) =>
          (await editor.call("POST", "/api/v1/lists", payload)).statusCode;
        expect(await bad({})).toBe(400);
        expect(await bad({ name: "   " })).toBe(400);
        expect(await bad({ name: "x".repeat(101) })).toBe(400);
        expect(await bad({ name: "ok", id: "not-a-uuid" })).toBe(400);
        expect(await bad({ name: "ok", rank: "!!" })).toBe(400);
        expect(
          await bad({ name: "ok", rank: "a0", beforeId: crypto.randomUUID() }),
        ).toBe(400);
        const list = await createList(editor, "A");
        const response = await editor.call("POST", "/api/v1/lists", {
          name: "B",
          beforeId: crypto.randomUUID(),
        });
        expect(response.statusCode).toBe(400);
        expect(json(response).error.code).toBe("invalid_reference");
        expect(
          (await editor.call("PATCH", `/api/v1/lists/${list.id}`, { name: "" }))
            .statusCode,
        ).toBe(400);
        expect(
          (await editor.call("GET", "/api/v1/lists/nope")).statusCode,
        ).toBe(400);
        expect(
          (await editor.call("GET", "/api/v1/lists?status=weird")).statusCode,
        ).toBe(400);
        expect(
          json(await editor.call("POST", "/api/v1/lists", {})).error.code,
        ).toBe("validation_error");
      });

      it("supports client-generated ids and rejects reuse", async () => {
        const id = crypto.randomUUID();
        const list = await createList(editor, "Mine", { id });
        expect(list.id).toBe(id);
        const dup = await editor.call("POST", "/api/v1/lists", {
          name: "Again",
          id,
        });
        expect(dup.statusCode).toBe(409);
        expect(json(dup).error.code).toBe("id_exists");
      });

      it("detects stale edits with expectedVersion", async () => {
        const list = await createList(editor, "A");
        await editor.call("PATCH", `/api/v1/lists/${list.id}`, { name: "B" });
        const stale = await editor.call("PATCH", `/api/v1/lists/${list.id}`, {
          name: "C",
          expectedVersion: list.version,
        });
        expect(stale.statusCode).toBe(409);
        expect(json(stale).error.code).toBe("version_conflict");
      });

      it("orders ties deterministically by id regardless of insert order", async () => {
        const ids = ["c", "a", "b"].map(
          (ch) =>
            `00000000-0000-4000-8000-00000000000${ch === "a" ? 1 : ch === "b" ? 2 : 3}`,
        );
        for (const id of [ids[2]!, ids[0]!, ids[1]!]) {
          await createList(editor, `L-${id.slice(-1)}`, { id, rank: "a5" });
        }
        const order = json(await viewer.call("GET", "/api/v1/lists")).lists.map(
          (l: { id: string }) => l.id,
        );
        expect(order).toEqual([...ids].sort());
        // appending after a tied group lands after all of them
        const last = await createList(editor, "last");
        expect(
          json(await viewer.call("GET", "/api/v1/lists")).lists.at(-1).id,
        ).toBe(last.id);
      });

      it("concurrent writers get unique, increasing server sequences", async () => {
        const results = await Promise.all(
          Array.from({ length: 12 }, (_, i) =>
            editor.call("POST", "/api/v1/lists", { name: `L${i}` }),
          ),
        );
        const seqs = results.map((r) => BigInt(json(r).serverSeq));
        expect(new Set(seqs).size).toBe(12);
        const rows = await prisma.activityEvent.findMany({
          where: { householdId },
          orderBy: { serverSeq: "asc" },
        });
        expect(new Set(rows.map((r) => r.serverSeq)).size).toBe(rows.length);
      });
    });

    // ----------------------------------------------------- authorization

    describe("authorization", () => {
      it("requires authentication", async () => {
        const response = await app.inject({
          method: "GET",
          url: "/api/v1/lists",
        });
        expect(response.statusCode).toBe(401);
      });

      it("lets viewers read but not mutate", async () => {
        const list = await createList(editor, "Groceries");
        const item = await createItem(editor, list.id, { name: "Milk" });
        expect((await viewer.call("GET", "/api/v1/lists")).statusCode).toBe(
          200,
        );
        expect(
          (await viewer.call("GET", `/api/v1/lists/${list.id}/items`))
            .statusCode,
        ).toBe(200);
        expect((await viewer.call("GET", "/api/v1/activity")).statusCode).toBe(
          200,
        );
        expect(
          (await viewer.call("GET", "/api/v1/categories")).statusCode,
        ).toBe(200);
        expect(
          (await viewer.call("GET", "/api/v1/suggestions?q=mi")).statusCode,
        ).toBe(200);
        const forbidden: [Parameters<Member["call"]>[0], string, unknown?][] = [
          ["POST", "/api/v1/lists", { name: "x" }],
          ["PATCH", `/api/v1/lists/${list.id}`, { name: "x" }],
          ["POST", `/api/v1/lists/${list.id}/archive`],
          ["DELETE", `/api/v1/lists/${list.id}`],
          ["POST", `/api/v1/lists/${list.id}/items`, { name: "x" }],
          ["POST", `/api/v1/lists/${list.id}/quick-add`, { text: "2 milk" }],
          ["PATCH", `/api/v1/items/${item.id}`, { name: "x" }],
          ["POST", `/api/v1/items/${item.id}/check`],
          ["DELETE", `/api/v1/items/${item.id}`],
          ["POST", `/api/v1/lists/${list.id}/items/clear-completed`],
          [
            "PUT",
            `/api/v1/lists/${list.id}/category-order/${crypto.randomUUID()}`,
            {},
          ],
          ["POST", "/api/v1/categories", { label: "x" }],
        ];
        for (const [method, url, payload] of forbidden) {
          const response = await viewer.call(method, url, payload);
          expect(response.statusCode, `${method} ${url}`).toBe(403);
          expect(json(response).error.code).toBe("insufficient_role");
        }
        // viewers manage their own favorites
        const favorite = await viewer.call("POST", "/api/v1/favorites", {
          name: "Tea",
        });
        expect(favorite.statusCode).toBe(201);
      });

      it("restricts category defaults and recents clearing to admins/owners", async () => {
        const body = { label: "Garden" };
        expect(
          (await editor.call("POST", "/api/v1/categories", body)).statusCode,
        ).toBe(403);
        expect(
          (await editor.call("DELETE", "/api/v1/recents")).statusCode,
        ).toBe(403);
        expect(
          (await admin.call("POST", "/api/v1/categories", body)).statusCode,
        ).toBe(201);
        expect(
          (await owner.call("POST", "/api/v1/categories", { label: "Pool" }))
            .statusCode,
        ).toBe(201);
        expect((await admin.call("DELETE", "/api/v1/recents")).statusCode).toBe(
          200,
        );
      });

      it("never exposes another household's data", async () => {
        const other = await prisma.household.create({
          data: { name: "Other" },
        });
        const otherUser = await addMember(
          "owner",
          "other@example.com",
          "Otto",
          other.id,
        );
        const theirs = await createList(otherUser, "Secret list");
        const theirItem = await createItem(otherUser, theirs.id, {
          name: "Secret",
          note: "n",
        });
        const theirCategories = json(
          await otherUser.call("GET", "/api/v1/categories"),
        ).categories;
        expect(await listNames(editor)).toEqual([]);

        const mine = await createList(editor, "Mine");
        const myItem = await createItem(editor, mine.id, { name: "Mine" });
        const notFound: [Parameters<Member["call"]>[0], string, unknown?][] = [
          ["GET", `/api/v1/lists/${theirs.id}`],
          ["PATCH", `/api/v1/lists/${theirs.id}`, { name: "x" }],
          ["DELETE", `/api/v1/lists/${theirs.id}`],
          ["POST", `/api/v1/lists/${theirs.id}/archive`],
          ["POST", `/api/v1/lists/${theirs.id}/restore`],
          ["GET", `/api/v1/lists/${theirs.id}/items`],
          ["POST", `/api/v1/lists/${theirs.id}/items`, { name: "x" }],
          ["POST", `/api/v1/lists/${theirs.id}/quick-add`, { text: "milk" }],
          ["GET", `/api/v1/items/${theirItem.id}`],
          ["PATCH", `/api/v1/items/${theirItem.id}`, { name: "x" }],
          ["POST", `/api/v1/items/${theirItem.id}/check`],
          ["DELETE", `/api/v1/items/${theirItem.id}`],
          ["POST", `/api/v1/lists/${theirs.id}/items/clear-completed`],
          ["GET", `/api/v1/lists/${theirs.id}/category-order`],
          [
            "PATCH",
            `/api/v1/categories/${theirCategories[0].id}`,
            { hidden: true },
          ],
        ];
        for (const [method, url, payload] of notFound) {
          const caller = url.startsWith("/api/v1/categories") ? admin : editor;
          const response = await caller.call(method, url, payload);
          expect(response.statusCode, `${method} ${url}`).toBe(404);
        }
        // foreign ids inside bodies are rejected as invalid references
        const checks = [
          editor.call("POST", "/api/v1/lists", {
            name: "x",
            beforeId: theirs.id,
          }),
          editor.call("POST", `/api/v1/lists/${mine.id}/items`, {
            name: "x",
            categoryId: theirCategories[0].id,
          }),
          editor.call("POST", `/api/v1/lists/${mine.id}/items`, {
            name: "x",
            beforeId: theirItem.id,
          }),
          editor.call("PATCH", `/api/v1/items/${myItem.id}`, {
            categoryId: theirCategories[0].id,
          }),
          editor.call("POST", `/api/v1/items/${myItem.id}/move`, {
            afterId: theirItem.id,
          }),
          editor.call(
            "PUT",
            `/api/v1/lists/${mine.id}/category-order/${theirCategories[0].id}`,
            {},
          ),
        ];
        const statuses = (await Promise.all(checks)).map((r) => r.statusCode);
        expect(statuses.slice(0, 5)).toEqual([400, 400, 400, 400, 400]);
        expect(statuses[5]).toBe(404);
        // reusing a foreign id when creating is rejected without leaking
        const reuse = await editor.call("POST", "/api/v1/lists", {
          name: "x",
          id: theirs.id,
        });
        expect(reuse.statusCode).toBe(409);
        // the other household never sees my activity
        const theirActivity = json(
          await otherUser.call("GET", "/api/v1/activity"),
        ).events;
        expect(
          theirActivity.every(
            (e: { listId: string | null }) =>
              e.listId === theirs.id || e.listId === null,
          ),
        ).toBe(true);
      });
    });

    // ------------------------------------------------------------- items

    describe("items", () => {
      it("stores every item field and runs check/uncheck/delete/restore", async () => {
        const list = await createList(editor, "Groceries");
        const category = json(
          await viewer.call("GET", "/api/v1/categories"),
        ).categories.find(
          (c: { catalogKey: string }) => c.catalogKey === "pantry",
        );
        const response = await editor.call(
          "POST",
          `/api/v1/lists/${list.id}/items`,
          {
            name: "Penne",
            catalogId: "penne-not-in-catalog",
            originalText: "500 g penne",
            iconKey: "pasta",
            quantity: "500",
            unit: "g",
            note: "whole wheat",
            categoryId: category.id,
          },
        );
        expect(response.statusCode).toBe(201);
        const item = json(response).item;
        expect(item).toMatchObject({
          listId: list.id,
          name: "Penne",
          catalogId: "penne-not-in-catalog",
          originalText: "500 g penne",
          iconKey: "pasta",
          quantity: "500",
          unit: "g",
          note: "whole wheat",
          categoryId: category.id,
          effectiveCategoryId: category.id,
          checked: false,
          checkedAt: null,
          checkedBy: null,
          createdBy: { id: editor.userId, name: "Eddie Editor" },
          version: 1,
        });
        expect(item.rank).toMatch(/^a/);
        expect(BigInt(item.serverSeq)).toBeGreaterThan(0n);

        // edit: only the changed fields bump the version; no-op does not
        const noop = json(
          await editor.call("PATCH", `/api/v1/items/${item.id}`, {
            name: "Penne",
          }),
        );
        expect(noop.version).toBe(1);
        const patched = json(
          await editor.call("PATCH", `/api/v1/items/${item.id}`, {
            quantity: "1,5",
            unit: "kg",
            note: null,
          }),
        );
        expect(patched).toMatchObject({
          quantity: "1.5",
          unit: "kg",
          note: null,
          version: 2,
        });
        const cleared = json(
          await editor.call("PATCH", `/api/v1/items/${item.id}`, {
            quantity: null,
            unit: null,
          }),
        );
        expect(cleared).toMatchObject({ quantity: null, unit: null });

        // check / uncheck
        const checked = json(
          await owner.call("POST", `/api/v1/items/${item.id}/check`),
        );
        expect(checked).toMatchObject({
          checked: true,
          checkedBy: { id: owner.userId, name: "Olivia Owner" },
        });
        expect(checked.checkedAt).toBeTruthy();
        const rechecked = json(
          await owner.call("POST", `/api/v1/items/${item.id}/check`),
        );
        expect(rechecked.version).toBe(checked.version);
        const unchecked = json(
          await owner.call("POST", `/api/v1/items/${item.id}/uncheck`),
        );
        expect(unchecked).toMatchObject({
          checked: false,
          checkedAt: null,
          checkedBy: null,
        });

        // delete -> tombstone -> restore
        const deleted = json(
          await editor.call("DELETE", `/api/v1/items/${item.id}`),
        );
        expect(deleted.deletedAt).toBeTruthy();
        expect(await itemNames(viewer, list.id)).toEqual([]);
        expect(await itemNames(viewer, list.id, "deleted")).toEqual(["Penne"]);
        expect(
          (
            await editor.call("PATCH", `/api/v1/items/${item.id}`, {
              name: "x",
            })
          ).statusCode,
        ).toBe(404);
        const restored = json(
          await editor.call("POST", `/api/v1/items/${item.id}/restore`),
        );
        expect(restored.deletedAt).toBeNull();
        expect(await itemNames(viewer, list.id)).toEqual(["Penne"]);
      });

      it("orders unchecked by rank and completed by most recent completion", async () => {
        const list = await createList(editor, "Groceries");
        const a = await createItem(editor, list.id, { name: "A" });
        const b = await createItem(editor, list.id, { name: "B" });
        const c = await createItem(editor, list.id, { name: "C" });
        expect(await itemNames(viewer, list.id)).toEqual(["A", "B", "C"]);
        await editor.call("POST", `/api/v1/items/${c.id}/move`, {
          beforeId: a.id,
        });
        expect(await itemNames(viewer, list.id)).toEqual(["C", "A", "B"]);
        const moved = json(await viewer.call("GET", `/api/v1/items/${a.id}`));
        expect(moved.version).toBe(a.version); // siblings untouched

        await editor.call("POST", `/api/v1/items/${a.id}/check`);
        await new Promise((r) => setTimeout(r, 15));
        await editor.call("POST", `/api/v1/items/${b.id}/check`);
        expect(await itemNames(viewer, list.id)).toEqual(["C", "B", "A"]);
        expect(await itemNames(viewer, list.id, "active")).toEqual(["C"]);
        expect(await itemNames(viewer, list.id, "checked")).toEqual(["B", "A"]);

        // unchecking returns the item to its previous rank position
        await editor.call("POST", `/api/v1/items/${a.id}/uncheck`);
        expect(await itemNames(viewer, list.id, "active")).toEqual(["C", "A"]);

        const cleared = json(
          await editor.call(
            "POST",
            `/api/v1/lists/${list.id}/items/clear-completed`,
          ),
        );
        expect(cleared.cleared).toBe(1);
        expect(await itemNames(viewer, list.id, "checked")).toEqual([]);
        expect(await itemNames(viewer, list.id, "deleted")).toEqual(["B"]);
        await editor.call("POST", `/api/v1/items/${b.id}/restore`);
        expect(await itemNames(viewer, list.id)).toContain("B");
      });

      it("orders tied ranks deterministically by id", async () => {
        const list = await createList(editor, "Groceries");
        const ids = [3, 1, 2].map(
          (n) => `00000000-0000-4000-8000-00000000010${n}`,
        );
        for (const id of ids) {
          await createItem(editor, list.id, {
            id,
            name: `I${id.slice(-1)}`,
            rank: "a7",
          });
        }
        expect(await itemNames(viewer, list.id)).toEqual(["I1", "I2", "I3"]);
      });

      it("validates item input", async () => {
        const list = await createList(editor, "Groceries");
        const bad = async (payload: unknown) => {
          const response = await editor.call(
            "POST",
            `/api/v1/lists/${list.id}/items`,
            payload,
          );
          expect(json(response).error.code).toBe("validation_error");
          return response.statusCode;
        };
        expect(await bad({})).toBe(400);
        expect(await bad({ name: "  " })).toBe(400);
        expect(await bad({ name: "x".repeat(201) })).toBe(400);
        expect(await bad({ name: "x", quantity: "abc" })).toBe(400);
        expect(await bad({ name: "x", quantity: "0" })).toBe(400);
        expect(await bad({ name: "x", quantity: "-1" })).toBe(400);
        expect(await bad({ name: "x", quantity: "100001" })).toBe(400);
        expect(await bad({ name: "x", quantity: "1.1234567" })).toBe(400);
        expect(await bad({ name: "x", unit: "parsecs" })).toBe(400);
        expect(await bad({ name: "x", note: "n".repeat(1001) })).toBe(400);
        expect(await bad({ name: "x", categoryId: "nope" })).toBe(400);
        expect(await bad({ name: "x", onDuplicate: "sometimes" })).toBe(400);
        const missing = await editor.call(
          "POST",
          `/api/v1/lists/${list.id}/items`,
          {
            name: "x",
            categoryId: crypto.randomUUID(),
          },
        );
        expect(json(missing).error.code).toBe("invalid_reference");
      });

      it("uses a catalog link to infer icon and category", async () => {
        const list = await createList(editor, "Groceries");
        const item = await createItem(editor, list.id, {
          name: "Appel",
          catalogId: "apple",
        });
        const categories = json(
          await viewer.call("GET", "/api/v1/categories"),
        ).categories;
        const produce = categories.find(
          (c: { catalogKey: string }) => c.catalogKey === "produce",
        );
        expect(item.categoryId).toBe(produce.id);
        expect(item.iconKey).toBe("apple");
        // custom items are first-class: no catalog, no category -> "other"
        const custom = await createItem(editor, list.id, { name: "Gift wrap" });
        const other = categories.find(
          (c: { catalogKey: string }) => c.catalogKey === "other",
        );
        expect(custom.categoryId).toBeNull();
        expect(custom.effectiveCategoryId).toBe(other.id);
      });

      it("detects concurrent edits with expectedVersion", async () => {
        const list = await createList(editor, "Groceries");
        const item = await createItem(editor, list.id, { name: "Milk" });
        await editor.call("PATCH", `/api/v1/items/${item.id}`, {
          name: "Oat milk",
        });
        const stale = await editor.call("PATCH", `/api/v1/items/${item.id}`, {
          note: "x",
          expectedVersion: item.version,
        });
        expect(stale.statusCode).toBe(409);
        expect(json(stale).error.details.currentVersion).toBe(2);
      });
    });

    // ---------------------------------------------------------- quick add

    describe("quick add", () => {
      const quick = (listId: string, text: string, extra = {}) =>
        editor.call("POST", `/api/v1/lists/${listId}/quick-add`, {
          text,
          ...extra,
        });

      it("parses quantity, unit and name and keeps the original text", async () => {
        const list = await createList(editor, "Groceries");
        const r1 = await quick(list.id, "2 kg apples");
        expect(r1.statusCode).toBe(201);
        expect(json(r1).item).toMatchObject({
          name: "Apple",
          catalogId: "apple",
          quantity: "2",
          unit: "kg",
          originalText: "2 kg apples",
        });
        expect(json(r1).parsed).toEqual({
          quantity: "2",
          unit: "kg",
          name: "apples",
        });

        const r2 = await quick(list.id, "6 x eieren", { locale: "nl" });
        expect(json(r2).item).toMatchObject({
          quantity: "6",
          unit: null,
          originalText: "6 x eieren",
        });
        expect(json(r2).item.catalogId).toBeTruthy();

        const r3 = await quick(list.id, "1,5 l semi-skimmed milk");
        expect(json(r3).item).toMatchObject({ quantity: "1.5", unit: "l" });

        // custom (unknown) item with a quantity stays a first-class item
        const r4 = await quick(list.id, "3 zebra stickers");
        expect(json(r4).item).toMatchObject({
          name: "zebra stickers",
          catalogId: null,
          quantity: "3",
          originalText: "3 zebra stickers",
        });

        // ambiguous input falls back to a plain custom item
        const r5 = await quick(list.id, "7up");
        expect(json(r5).item).toMatchObject({
          name: "7up",
          quantity: null,
          originalText: "7up",
        });

        // localized name for a catalog hit follows the requested locale
        const nlList = await createList(editor, "Boodschappen");
        const r6 = await quick(nlList.id, "appels", { locale: "nl" });
        expect(json(r6).item.name).toBe("Appel");
      });

      it("rejects empty and nameless input", async () => {
        const list = await createList(editor, "Groceries");
        expect((await quick(list.id, "   ")).statusCode).toBe(400);
        expect((await quick(list.id, "½ kg")).statusCode).toBe(400);
        expect((await quick(list.id, "x".repeat(301))).statusCode).toBe(400);
      });
    });

    // ----------------------------------------- equivalent active items

    describe("equivalent active items", () => {
      it("asks by default, then merges quantities or duplicates on request", async () => {
        const list = await createList(editor, "Groceries");
        const first = await createItem(editor, list.id, {
          name: "Apple",
          catalogId: "apple",
          quantity: "2",
          unit: "kg",
        });
        const post = (extra: Record<string, unknown>) =>
          editor.call("POST", `/api/v1/lists/${list.id}/items`, {
            name: "Apple",
            catalogId: "apple",
            quantity: "1.5",
            unit: "kg",
            ...extra,
          });

        const ask = await post({});
        expect(ask.statusCode).toBe(409);
        expect(json(ask).error.code).toBe("equivalent_item_exists");
        expect(json(ask).error.details.options).toEqual(["merge", "duplicate"]);
        expect(json(ask).error.details.existingItem.id).toBe(first.id);
        expect(await itemNames(viewer, list.id)).toHaveLength(1);

        const merged = await post({ onDuplicate: "merge", note: "green" });
        expect(merged.statusCode).toBe(200);
        expect(json(merged)).toMatchObject({
          merged: true,
          item: { id: first.id, quantity: "3.5", unit: "kg", note: "green" },
        });
        expect(await itemNames(viewer, list.id)).toHaveLength(1);

        const dup = await post({ onDuplicate: "duplicate" });
        expect(dup.statusCode).toBe(201);
        expect(await itemNames(viewer, list.id)).toHaveLength(2);
      });

      it("never combines different units and never silently drops quantity", async () => {
        const list = await createList(editor, "Groceries");
        await createItem(editor, list.id, {
          name: "Flour",
          quantity: "1",
          unit: "kg",
        });
        for (const onDuplicate of ["ask", "merge"]) {
          const response = await editor.call(
            "POST",
            `/api/v1/lists/${list.id}/items`,
            {
              name: "flour",
              quantity: "500",
              unit: "g",
              onDuplicate,
            },
          );
          expect(response.statusCode).toBe(409);
          expect(json(response).error.code).toBe(
            "equivalent_item_unit_mismatch",
          );
          expect(json(response).error.details.options).toEqual(["duplicate"]);
        }
        const items = json(
          await viewer.call("GET", `/api/v1/lists/${list.id}/items`),
        ).items;
        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({ quantity: "1", unit: "kg" });
      });

      it("treats a missing quantity as one piece and ignores checked items", async () => {
        const list = await createList(editor, "Groceries");
        const bread = await createItem(editor, list.id, { name: "Bread" });
        const merged = json(
          await editor.call("POST", `/api/v1/lists/${list.id}/items`, {
            name: "  BREAD ",
            onDuplicate: "merge",
          }),
        ).item;
        expect(merged).toMatchObject({ id: bread.id, quantity: "2" });
        const plusPieces = json(
          await editor.call("POST", `/api/v1/lists/${list.id}/items`, {
            name: "bread",
            quantity: "3",
            unit: "piece",
            onDuplicate: "merge",
          }),
        ).item;
        expect(plusPieces.quantity).toBe("5");

        await editor.call("POST", `/api/v1/items/${bread.id}/check`);
        const fresh = await editor.call(
          "POST",
          `/api/v1/lists/${list.id}/items`,
          { name: "Bread" },
        );
        expect(fresh.statusCode).toBe(201);
        expect(json(fresh).item.id).not.toBe(bread.id);
      });

      it("applies the same rules to quick add", async () => {
        const list = await createList(editor, "Groceries");
        const quick = (text: string, onDuplicate?: string) =>
          editor.call("POST", `/api/v1/lists/${list.id}/quick-add`, {
            text,
            onDuplicate,
          });
        await quick("2 kg apples");
        expect((await quick("1 kg apples")).statusCode).toBe(409);
        const merged = await quick("1 kg apples", "merge");
        expect(json(merged).item.quantity).toBe("3");
        expect((await quick("3 apples", "merge")).statusCode).toBe(409);
      });
    });

    // ------------------------------------------------------- suggestions

    describe("suggestions, favorites and recents", () => {
      const suggest = async (m: Member, query: string) =>
        json(await m.call("GET", `/api/v1/suggestions?${query}`))
          .suggestions as {
          name: string;
          catalogId: string | null;
          isFavorite: boolean;
          recentCount: number;
          matchedAlias: boolean;
          activeItemId: string | null;
        }[];

      it("searches the catalog by locale, alias and with typos", async () => {
        const en = await suggest(viewer, "q=appel&locale=en");
        expect(en[0]!.catalogId).toBe("apple");
        const nl = await suggest(viewer, "q=appeltjes&locale=nl");
        expect(nl[0]).toMatchObject({
          catalogId: "apple",
          name: "Appel",
          matchedAlias: true,
        });
        const typo2 = await suggest(viewer, "q=appel&locale=nl");
        expect(typo2[0]!.catalogId).toBe("apple");
        const misspelled = await suggest(viewer, "q=bananna&locale=en");
        expect(
          misspelled.some((s) => s.name.toLowerCase().includes("banana")),
        ).toBe(true);
        expect(await suggest(viewer, "q=zzzzqqqq")).toEqual([]);
        expect(
          (await viewer.call("GET", "/api/v1/suggestions?limit=0")).statusCode,
        ).toBe(400);
        expect(
          (await viewer.call("GET", "/api/v1/suggestions?locale=fr"))
            .statusCode,
        ).toBe(400);
      });

      it("boosts personal favorites and household frequency; custom items work", async () => {
        const list = await createList(editor, "Groceries");
        const base = await suggest(viewer, "q=mil&locale=en");
        expect(base.length).toBeGreaterThan(1);
        const last = base[base.length - 1]!;

        // viewer favorites a lower-ranked catalog entry: boosted for them only
        await viewer.call("POST", "/api/v1/favorites", {
          catalogId: last.catalogId,
          name: last.name,
        });
        const mine = await suggest(viewer, "q=mil&locale=en");
        expect(mine[0]).toMatchObject({
          catalogId: last.catalogId,
          isFavorite: true,
        });
        const theirs = await suggest(editor, "q=mil&locale=en");
        expect(
          theirs.find((s) => s.catalogId === last.catalogId)!.isFavorite,
        ).toBe(false);
        expect(theirs[0]!.catalogId).toBe(base[0]!.catalogId);

        // household frequency: a custom item added repeatedly shows up for everyone
        for (let i = 0; i < 3; i++) {
          await editor.call("POST", `/api/v1/lists/${list.id}/items`, {
            name: "Milk frother",
            onDuplicate: "duplicate",
          });
        }
        const custom = await suggest(viewer, "q=milk froth");
        expect(custom[0]).toMatchObject({
          name: "Milk frother",
          catalogId: null,
          recentCount: 3,
        });
        const typo = await suggest(viewer, "q=milk frothr");
        expect(typo[0]!.name).toBe("Milk frother");

        // empty query: favorites and recents only
        const empty = await suggest(viewer, "q=");
        expect(empty.map((s) => s.name)).toContain("Milk frother");
        expect(empty[0]!.isFavorite).toBe(true);

        // equivalent-active-item hint relative to a list
        const hinted = await suggest(viewer, `q=milk froth&listId=${list.id}`);
        expect(hinted[0]!.activeItemId).toBeTruthy();
      });

      it("manages favorites per user", async () => {
        const mine = json(
          await viewer.call("POST", "/api/v1/favorites", {
            catalogId: "apple",
            name: "Appel",
          }),
        );
        const again = json(
          await viewer.call("POST", "/api/v1/favorites", {
            catalogId: "apple",
            name: "Appel",
          }),
        );
        expect(again.id).toBe(mine.id); // idempotent
        expect(
          json(await viewer.call("GET", "/api/v1/favorites")).favorites,
        ).toHaveLength(1);
        expect(
          json(await editor.call("GET", "/api/v1/favorites")).favorites,
        ).toHaveLength(0);
        // another user cannot delete it
        await editor.call("DELETE", `/api/v1/favorites/${mine.id}`);
        expect(
          json(await viewer.call("GET", "/api/v1/favorites")).favorites,
        ).toHaveLength(1);
        expect(
          (await viewer.call("DELETE", `/api/v1/favorites/${mine.id}`))
            .statusCode,
        ).toBe(204);
        expect(
          json(await viewer.call("GET", "/api/v1/favorites")).favorites,
        ).toHaveLength(0);
        expect(
          (await viewer.call("POST", "/api/v1/favorites", { name: "" }))
            .statusCode,
        ).toBe(400);
      });

      it("keeps notes out of recents, suggestions and activity; admins can clear recents", async () => {
        const list = await createList(editor, "Groceries");
        const note = "SECRET-NOTE-9f3a";
        const item = await createItem(editor, list.id, {
          name: "Saffron",
          note,
        });
        await editor.call("PATCH", `/api/v1/items/${item.id}`, {
          note: `${note}-2`,
          quantity: "2",
        });
        const recents = await prisma.recentItem.findMany({
          where: { householdId },
        });
        expect(recents).toHaveLength(1);
        expect(JSON.stringify(recents)).not.toContain("SECRET");
        const suggestions = json(
          await viewer.call("GET", "/api/v1/suggestions?q=saff"),
        ).suggestions;
        expect(JSON.stringify(suggestions)).not.toContain("SECRET");
        const events = await prisma.activityEvent.findMany({
          where: { householdId },
        });
        expect(JSON.stringify(events.map((e) => e.summary))).not.toContain(
          "SECRET",
        );

        const cleared = json(await admin.call("DELETE", "/api/v1/recents"));
        expect(cleared.cleared).toBe(1);
        expect(await prisma.recentItem.count({ where: { householdId } })).toBe(
          0,
        );
        expect(
          await prisma.shoppingItem.count({ where: { householdId } }),
        ).toBe(1);
      });
    });

    // -------------------------------------------------------- categories

    describe("categories", () => {
      const categories = async (m: Member = viewer, query = "") =>
        json(await m.call("GET", `/api/v1/categories${query}`)).categories as {
          id: string;
          catalogKey: string | null;
          name: string;
          label: string | null;
          hidden: boolean;
          rank: string;
        }[];
      const keyOf = async (key: string) =>
        (await categories()).find((c) => c.catalogKey === key)!;

      it("seeds household categories from the catalog at setup and lazily later", async () => {
        const seeded = await categories();
        expect(seeded.length).toBeGreaterThanOrEqual(15);
        expect(seeded.map((c) => c.catalogKey)).toContain("other");
        expect(seeded[0]!.name).toBe("Fruit & vegetables");
        expect((await categories(viewer, "?locale=nl"))[0]!.name).toBe(
          "Groente & fruit",
        );

        // a household created without seeding (pre-existing data) is seeded on first read
        const legacy = await prisma.household.create({
          data: { name: "Legacy" },
        });
        const user = await addMember(
          "viewer",
          "legacy@example.com",
          "Legacy",
          legacy.id,
        );
        expect(
          await prisma.category.count({ where: { householdId: legacy.id } }),
        ).toBe(0);
        const lazy = json(
          await user.call("GET", "/api/v1/categories"),
        ).categories;
        expect(lazy).toHaveLength(seeded.length);
        // idempotent
        expect(
          json(await user.call("GET", "/api/v1/categories")).categories,
        ).toHaveLength(lazy.length);
      });

      it("lets admins edit labels, icons, visibility and default order", async () => {
        const dairy = await keyOf("dairy-eggs");
        const produce = await keyOf("produce");
        const renamed = json(
          await admin.call("PATCH", `/api/v1/categories/${dairy.id}`, {
            label: "Cold stuff",
            iconKey: "snowflake",
          }),
        );
        expect(renamed).toMatchObject({
          label: "Cold stuff",
          name: "Cold stuff",
          iconKey: "snowflake",
        });
        const reset = json(
          await admin.call("PATCH", `/api/v1/categories/${dairy.id}`, {
            label: null,
          }),
        );
        expect(reset.name).toBe("Dairy & eggs");

        await admin.call("POST", `/api/v1/categories/${produce.id}/move`, {
          afterId: dairy.id,
        });
        const order = (await categories()).map((c) => c.catalogKey);
        expect(order.indexOf("produce")).toBe(order.indexOf("dairy-eggs") + 1);

        expect(
          (
            await admin.call("PATCH", `/api/v1/categories/${dairy.id}`, {
              label: "",
            })
          ).statusCode,
        ).toBe(400);
      });

      it("never orphans items when categories are hidden or deleted", async () => {
        const list = await createList(editor, "Groceries");
        const produce = await keyOf("produce");
        const other = await keyOf("other");
        const apple = await createItem(editor, list.id, {
          name: "Apple",
          catalogId: "apple",
        });
        expect(apple.effectiveCategoryId).toBe(produce.id);

        // hiding: stored reference kept, display falls back to "other"
        await admin.call("PATCH", `/api/v1/categories/${produce.id}`, {
          hidden: true,
        });
        const hidden = json(
          await viewer.call("GET", `/api/v1/items/${apple.id}`),
        );
        expect(hidden.categoryId).toBe(produce.id);
        expect(hidden.effectiveCategoryId).toBe(other.id);
        await admin.call("PATCH", `/api/v1/categories/${produce.id}`, {
          hidden: false,
        });
        expect(
          json(await viewer.call("GET", `/api/v1/items/${apple.id}`))
            .effectiveCategoryId,
        ).toBe(produce.id);

        // built-in categories cannot be deleted; "other" cannot be hidden
        const del = await admin.call(
          "DELETE",
          `/api/v1/categories/${produce.id}`,
        );
        expect(json(del).error.code).toBe("category_protected");
        expect(
          (
            await admin.call("PATCH", `/api/v1/categories/${other.id}`, {
              hidden: true,
            })
          ).statusCode,
        ).toBe(409);

        // custom category: items and overrides move to "other" on delete
        const garden = json(
          await admin.call("POST", "/api/v1/categories", { label: "Garden" }),
        );
        expect(garden.catalogKey).toBeNull();
        const custom = await createItem(editor, list.id, {
          name: "Seeds",
          categoryId: garden.id,
        });
        expect(custom.effectiveCategoryId).toBe(garden.id);
        await editor.call(
          "PUT",
          `/api/v1/lists/${list.id}/category-order/${garden.id}`,
          {},
        );
        const result = json(
          await admin.call("DELETE", `/api/v1/categories/${garden.id}`),
        );
        expect(result.reassignedItems).toBe(1);
        const moved = json(
          await viewer.call("GET", `/api/v1/items/${custom.id}`),
        );
        expect(moved.categoryId).toBe(other.id);
        expect(moved.version).toBe(custom.version + 1);
        expect((await categories()).some((c) => c.id === garden.id)).toBe(
          false,
        );
        const order = json(
          await viewer.call("GET", `/api/v1/lists/${list.id}/category-order`),
        ).categories;
        expect(
          order.some((o: { categoryId: string }) => o.categoryId === garden.id),
        ).toBe(false);
        // creating an item in a deleted category is rejected
        const reject = await editor.call(
          "POST",
          `/api/v1/lists/${list.id}/items`,
          {
            name: "x",
            categoryId: garden.id,
          },
        );
        expect(reject.statusCode).toBe(400);
      });

      it("applies household defaults to lists and lets editors override per list", async () => {
        const listA = await createList(editor, "A");
        const listB = await createList(editor, "B");
        const before = json(
          await viewer.call("GET", `/api/v1/lists/${listA.id}/category-order`),
        ).categories;
        expect(
          before.every((c: { overridden: boolean }) => !c.overridden),
        ).toBe(true);
        const defaults = (await categories()).map((c) => c.id);
        expect(before.map((c: { categoryId: string }) => c.categoryId)).toEqual(
          defaults,
        );

        // admin default change shows up in lists without overrides
        const pets = await keyOf("pets");
        await admin.call("POST", `/api/v1/categories/${pets.id}/move`, {
          beforeId: defaults[0],
        });
        const afterDefault = json(
          await viewer.call("GET", `/api/v1/lists/${listB.id}/category-order`),
        ).categories;
        expect(afterDefault[0].categoryId).toBe(pets.id);

        // editor override on list A (archived lists too) leaves defaults and list B alone
        const bakery = await keyOf("bakery");
        const defaultsBefore = await categories();
        const put = await editor.call(
          "PUT",
          `/api/v1/lists/${listA.id}/category-order/${bakery.id}`,
          { beforeId: pets.id },
        );
        expect(put.statusCode).toBe(200);
        const orderA = json(
          await viewer.call("GET", `/api/v1/lists/${listA.id}/category-order`),
        ).categories;
        expect(orderA[0]).toMatchObject({
          categoryId: bakery.id,
          overridden: true,
        });
        expect(
          orderA.filter((c: { overridden: boolean }) => c.overridden),
        ).toHaveLength(1);
        expect(await categories()).toEqual(defaultsBefore);
        const orderB = json(
          await viewer.call("GET", `/api/v1/lists/${listB.id}/category-order`),
        ).categories;
        expect(orderB[0].categoryId).toBe(pets.id);
        expect(
          orderB.every((c: { overridden: boolean }) => !c.overridden),
        ).toBe(true);

        // archived lists can still be re-ordered; deleted ones cannot
        await editor.call("POST", `/api/v1/lists/${listA.id}/archive`);
        const dairy = await keyOf("dairy-eggs");
        expect(
          (
            await editor.call(
              "PUT",
              `/api/v1/lists/${listA.id}/category-order/${dairy.id}`,
              { afterId: bakery.id },
            )
          ).statusCode,
        ).toBe(200);
        await editor.call("DELETE", `/api/v1/lists/${listB.id}`);
        expect(
          (
            await editor.call(
              "PUT",
              `/api/v1/lists/${listB.id}/category-order/${dairy.id}`,
              {},
            )
          ).statusCode,
        ).toBe(404);

        // a later change of the default for an overridden category does not move the override
        await admin.call("POST", `/api/v1/categories/${bakery.id}/move`, {});
        const stillA = json(
          await viewer.call("GET", `/api/v1/lists/${listA.id}/category-order`),
        ).categories;
        expect(stillA[0].categoryId).toBe(bakery.id);

        // reset one / all overrides
        expect(
          (
            await editor.call(
              "DELETE",
              `/api/v1/lists/${listA.id}/category-order/${dairy.id}`,
            )
          ).statusCode,
        ).toBe(204);
        expect(
          json(
            await viewer.call(
              "GET",
              `/api/v1/lists/${listA.id}/category-order`,
            ),
          ).categories.filter((c: { overridden: boolean }) => c.overridden),
        ).toHaveLength(1);
        expect(
          (
            await editor.call(
              "DELETE",
              `/api/v1/lists/${listA.id}/category-order`,
            )
          ).statusCode,
        ).toBe(204);
        expect(
          json(
            await viewer.call(
              "GET",
              `/api/v1/lists/${listA.id}/category-order`,
            ),
          ).categories.every((c: { overridden: boolean }) => !c.overridden),
        ).toBe(true);
        // overrides can be set again after a reset
        expect(
          (
            await editor.call(
              "PUT",
              `/api/v1/lists/${listA.id}/category-order/${dairy.id}`,
              {},
            )
          ).statusCode,
        ).toBe(200);
      });

      it("keeps ordering deterministic when category ranks tie", async () => {
        const list = await createList(editor, "A");
        const [x, y, z] = (await categories()).slice(0, 3) as unknown as [
          { id: string },
          { id: string },
          { id: string },
        ];
        await prisma.category.updateMany({
          where: { id: { in: [x.id, y.id, z.id] } },
          data: { rank: "a1" },
        });
        const expected = [x.id, y.id, z.id].sort();
        const order = json(
          await viewer.call("GET", `/api/v1/lists/${list.id}/category-order`),
        ).categories;
        expect(
          order.slice(0, 3).map((c: { categoryId: string }) => c.categoryId),
        ).toEqual(expected);
        expect((await categories()).slice(0, 3).map((c) => c.id)).toEqual(
          expected,
        );
      });

      it("assigns item and category sequence numbers on every change", async () => {
        const produce = await keyOf("produce");
        const seqBefore = BigInt(
          json(await admin.call("GET", "/api/v1/categories")).categories.find(
            (c: { id: string }) => c.id === produce.id,
          ).serverSeq,
        );
        const changed = json(
          await admin.call("PATCH", `/api/v1/categories/${produce.id}`, {
            hidden: true,
          }),
        );
        expect(BigInt(changed.serverSeq)).toBeGreaterThan(seqBefore);
        expect(changed.version).toBe(2);
      });
    });

    // ---------------------------------------------------------- activity

    describe("activity", () => {
      type Event = {
        id: string;
        serverSeq: string;
        action: string;
        targetType: string;
        listId: string | null;
        actor: { id: string | null; name: string };
        summary: Record<string, unknown>;
      };

      it("records list and item changes with actor, target and sequence", async () => {
        const list = await createList(editor, "Groceries");
        const item = await createItem(editor, list.id, {
          name: "Milk",
          quantity: "2",
          unit: "l",
        });
        await owner.call("POST", `/api/v1/items/${item.id}/check`);
        await owner.call("POST", `/api/v1/items/${item.id}/uncheck`);
        await editor.call("PATCH", `/api/v1/items/${item.id}`, {
          name: "Oat milk",
          note: "hidden",
        });
        await editor.call("POST", `/api/v1/items/${item.id}/move`, {});
        await editor.call("DELETE", `/api/v1/items/${item.id}`);
        await editor.call("POST", `/api/v1/items/${item.id}/restore`);
        await editor.call("PATCH", `/api/v1/lists/${list.id}`, {
          name: "Food",
        });
        await editor.call("POST", `/api/v1/lists/${list.id}/archive`);

        const { events } = json(
          await viewer.call("GET", "/api/v1/activity?limit=100"),
        ) as {
          events: Event[];
        };
        expect(events.map((e) => e.action)).toEqual([
          "list.archived",
          "list.renamed",
          "item.restored",
          "item.deleted",
          "item.moved",
          "item.updated",
          "item.unchecked",
          "item.checked",
          "item.created",
          "list.created",
        ]);
        const checked = events.find((e) => e.action === "item.checked")!;
        expect(checked).toMatchObject({
          targetType: "item",
          listId: list.id,
          actor: { id: owner.userId, name: "Olivia Owner" },
        });
        const updated = events.find((e) => e.action === "item.updated")!;
        expect(updated.summary).toMatchObject({
          fields: ["name", "note"],
          from: "Milk",
          to: "Oat milk",
        });
        expect(JSON.stringify(events)).not.toContain("hidden");
        const seqs = events.map((e) => BigInt(e.serverSeq));
        expect(seqs).toEqual([...seqs].sort((a, b) => (a > b ? -1 : 1)));
        expect(new Set(seqs).size).toBe(seqs.length);

        // repeated no-op transitions do not add events
        await editor.call("POST", `/api/v1/lists/${list.id}/archive`);
        expect(
          json(await viewer.call("GET", "/api/v1/activity?limit=100")).events,
        ).toHaveLength(10);
      });

      it("paginates with a stable cursor, filters and bounds", async () => {
        const list = await createList(editor, "Groceries");
        const other = await createList(editor, "Other");
        for (let i = 0; i < 6; i++) {
          await createItem(editor, list.id, { name: `Item ${i}` });
        }
        await createItem(editor, other.id, { name: "Elsewhere" });
        const all = (
          json(await viewer.call("GET", "/api/v1/activity?limit=100"))
            .events as Event[]
        ).map((e) => e.id);
        expect(all).toHaveLength(9);

        const collected: string[] = [];
        let cursor: string | null = null;
        let pages = 0;
        do {
          const url: string = `/api/v1/activity?limit=3${cursor ? `&cursor=${cursor}` : ""}`;
          const page = json(await viewer.call("GET", url));
          expect(page.events.length).toBeLessThanOrEqual(3);
          collected.push(...page.events.map((e: Event) => e.id));
          cursor = page.nextCursor;
          pages++;
          // new activity arriving mid-pagination must not duplicate or skip entries
          if (pages === 1)
            await createItem(editor, list.id, { name: "Late arrival" });
        } while (cursor);
        expect(pages).toBe(3);
        expect(collected).toEqual(all);
        expect(new Set(collected).size).toBe(collected.length);

        const filtered = json(
          await viewer.call("GET", `/api/v1/activity?listId=${other.id}`),
        ).events;
        expect(filtered.map((e: Event) => e.action)).toEqual([
          "item.created",
          "list.created",
        ]);
        const onlyLists = json(
          await viewer.call(
            "GET",
            "/api/v1/activity?targetType=list&limit=100",
          ),
        ).events;
        expect(onlyLists.every((e: Event) => e.targetType === "list")).toBe(
          true,
        );

        for (const query of [
          "limit=0",
          "limit=101",
          "cursor=abc",
          "cursor=0",
          "targetType=x",
        ]) {
          expect(
            (await viewer.call("GET", `/api/v1/activity?${query}`)).statusCode,
            query,
          ).toBe(400);
        }
      });

      it("preserves attribution after the actor is removed", async () => {
        const list = await createList(editor, "Groceries");
        await createItem(editor, list.id, { name: "Milk" });
        await prisma.user.delete({ where: { id: editor.userId } });
        const { events } = json(
          await viewer.call("GET", "/api/v1/activity"),
        ) as { events: Event[] };
        expect(events).toHaveLength(2);
        expect(events.every((e) => e.actor.name === "Eddie Editor")).toBe(true);
        const item = json(
          await viewer.call("GET", `/api/v1/lists/${list.id}/items`),
        ).items[0];
        expect(item.createdBy.name).toBe("Eddie Editor");
      });

      it("records category and clear-completed activity", async () => {
        const list = await createList(editor, "Groceries");
        const item = await createItem(editor, list.id, { name: "Milk" });
        await editor.call("POST", `/api/v1/items/${item.id}/check`);
        await editor.call(
          "POST",
          `/api/v1/lists/${list.id}/items/clear-completed`,
        );
        const garden = json(
          await admin.call("POST", "/api/v1/categories", { label: "Garden" }),
        );
        await admin.call("DELETE", `/api/v1/categories/${garden.id}`);
        const { events } = json(
          await viewer.call("GET", "/api/v1/activity?limit=100"),
        ) as { events: Event[] };
        const actions = events.map((e) => e.action);
        expect(actions).toContain("items.cleared");
        expect(actions).toContain("category.created");
        expect(actions).toContain("category.deleted");
        expect(
          events.find((e) => e.action === "items.cleared")!.summary,
        ).toMatchObject({ count: 1 });
      });
    });
  },
);
