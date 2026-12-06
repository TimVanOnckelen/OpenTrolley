import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { runAuthCleanup, runRetention } from "../modules/jobs/retention.js";
import { nextSeq } from "../modules/common/core.js";
import { addMember, call, setupOwner, type Actor } from "./actors.js";
import {
  TEST_DATABASE_URL,
  createTestApp,
  json,
  migrateTestDatabase,
  resetDatabase,
} from "./helpers.js";

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

describe.skipIf(!TEST_DATABASE_URL)(
  "administration, settings, retention jobs (integration, PostgreSQL)",
  () => {
    let app: FastifyInstance;
    let owner: Actor;
    let householdId: string;

    beforeAll(async () => {
      migrateTestDatabase();
      app = await createTestApp({ VAPID_PUBLIC_KEY: "env-public-key" });
    });
    afterAll(async () => {
      await app.close();
    });
    beforeEach(async () => {
      await resetDatabase();
      owner = await setupOwner(app);
      householdId = (await app.prisma.household.findFirstOrThrow()).id;
    });

    async function seq(): Promise<bigint> {
      return app.prisma.$transaction((tx) => nextSeq(tx, householdId));
    }

    async function makeList(name = "Groceries", deletedAt?: Date) {
      return app.prisma.shoppingList.create({
        data: {
          householdId,
          name,
          rank: "a0",
          serverSeq: await seq(),
          ...(deletedAt ? { deletedAt } : {}),
        },
      });
    }

    async function makeItem(
      listId: string,
      opts: { checkedAt?: Date; deletedAt?: Date; name?: string } = {},
    ) {
      return app.prisma.shoppingItem.create({
        data: {
          householdId,
          listId,
          name: opts.name ?? "Milk",
          rank: "a0",
          serverSeq: await seq(),
          checkedAt: opts.checkedAt ?? null,
          deletedAt: opts.deletedAt ?? null,
        },
      });
    }

    describe("retention cleanup", () => {
      it("tombstones completed items only after the retention boundary", async () => {
        const list = await makeList();
        const old = await makeItem(list.id, { checkedAt: ago(31) });
        const recent = await makeItem(list.id, { checkedAt: ago(29) });
        const active = await makeItem(list.id);
        const counts = await runRetention(app.prisma, app.config);
        expect(counts.completedItemsTombstoned).toBe(1);
        const byId = async (id: string) =>
          app.prisma.shoppingItem.findUniqueOrThrow({ where: { id } });
        const o = await byId(old.id);
        expect(o.deletedAt).not.toBeNull();
        expect(o.version).toBe(2);
        expect(o.serverSeq > old.serverSeq).toBe(true);
        expect((await byId(recent.id)).deletedAt).toBeNull();
        expect((await byId(active.id)).deletedAt).toBeNull();
      });

      it("deletes activity older than the retention period", async () => {
        const base = {
          householdId,
          actorName: "x",
          action: "a",
          targetType: "list",
          targetId: householdId,
          summary: {},
        };
        await app.prisma.activityEvent.create({
          data: { ...base, serverSeq: await seq(), createdAt: ago(91) },
        });
        await app.prisma.activityEvent.create({
          data: { ...base, serverSeq: await seq(), createdAt: ago(89) },
        });
        const counts = await runRetention(app.prisma, app.config);
        expect(counts.activityDeleted).toBe(1);
        expect(await app.prisma.activityEvent.count()).toBe(1);
      });

      it("purges old tombstones, keeps recent ones and active data, and records the purge horizon", async () => {
        const list = await makeList();
        const oldTomb = await makeItem(list.id, { deletedAt: ago(31) });
        const newTomb = await makeItem(list.id, { deletedAt: ago(29) });
        const live = await makeItem(list.id, { name: "Bread" });
        const oldList = await makeList("Old", ago(40));
        const category = await app.prisma.category.create({
          data: {
            householdId,
            label: "Gone",
            iconKey: "x",
            rank: "a0",
            serverSeq: await seq(),
            deletedAt: ago(45),
          },
        });
        const counts = await runRetention(app.prisma, app.config);
        expect(counts).toMatchObject({
          itemsPurged: 1,
          listsPurged: 1,
          categoriesPurged: 1,
        });
        const left = await app.prisma.shoppingItem.findMany();
        expect(left.map((i) => i.id).sort()).toEqual(
          [newTomb.id, live.id].sort(),
        );
        expect(
          await app.prisma.shoppingList.findUnique({ where: { id: list.id } }),
        ).not.toBeNull();
        expect(
          await app.prisma.shoppingList.findUnique({
            where: { id: oldList.id },
          }),
        ).toBeNull();
        expect(
          await app.prisma.category.findUnique({ where: { id: category.id } }),
        ).toBeNull();
        const row = await app.prisma.householdSeq.findUniqueOrThrow({
          where: { householdId },
        });
        const highest = [oldTomb, oldList, category]
          .map((r) => r.serverSeq)
          .reduce((a, b) => (a > b ? a : b));
        expect(row.purgedThroughSeq).toBe(highest);
      });

      it("deletes sync_mutations older than the tombstone retention", async () => {
        const user = await app.prisma.user.findFirstOrThrow();
        const row = (createdAt: Date) => ({
          householdId,
          mutationId: crypto.randomUUID(),
          deviceId: "dev",
          userId: user.id,
          entity: "item",
          entityId: crypto.randomUUID(),
          op: "create",
          requestHash: "h",
          status: "applied",
          result: {},
          createdAt,
        });
        await app.prisma.syncMutation.createMany({
          data: [row(ago(60)), row(ago(1))],
        });
        const counts = await runRetention(app.prisma, app.config);
        expect(counts.syncMutationsDeleted).toBe(1);
        expect(await app.prisma.syncMutation.count()).toBe(1);
      });

      it("is idempotent and never lowers the purge horizon", async () => {
        const list = await makeList();
        await makeItem(list.id, { checkedAt: ago(40) });
        await makeItem(list.id, { deletedAt: ago(50) });
        const first = await runRetention(app.prisma, app.config);
        expect(first.itemsPurged).toBe(1);
        const horizon = (
          await app.prisma.householdSeq.findUniqueOrThrow({
            where: { householdId },
          })
        ).purgedThroughSeq;
        const snapshot = await app.prisma.shoppingItem.findMany({
          orderBy: { id: "asc" },
        });
        const second = await runRetention(app.prisma, app.config);
        expect(Object.values(second).every((n) => n === 0)).toBe(true);
        expect(
          await app.prisma.shoppingItem.findMany({ orderBy: { id: "asc" } }),
        ).toEqual(snapshot);
        expect(
          (
            await app.prisma.householdSeq.findUniqueOrThrow({
              where: { householdId },
            })
          ).purgedThroughSeq,
        ).toBe(horizon);
      });

      it("does not purge tombstones younger than the configured period", async () => {
        const list = await makeList();
        await makeItem(list.id, { deletedAt: ago(45) });
        await app.prisma.setting.create({
          data: { key: "retention.tombstoneDays", value: "60" },
        });
        const counts = await runRetention(app.prisma, app.config);
        expect(counts.itemsPurged).toBe(0);
      });

      it("enforces the minimum even if a smaller value reaches the database", async () => {
        const list = await makeList();
        await makeItem(list.id, { deletedAt: ago(10) });
        await app.prisma.setting.create({
          data: { key: "retention.tombstoneDays", value: "1" },
        });
        const counts = await runRetention(app.prisma, app.config);
        expect(counts.itemsPurged).toBe(0);
      });

      it("auth cleanup removes expired transient data only", async () => {
        const user = await app.prisma.user.findFirstOrThrow();
        await app.prisma.oidcLoginState.create({
          data: {
            stateHash: "s1",
            nonce: "n",
            codeVerifier: "v",
            purpose: "login",
            expiresAt: ago(1),
          },
        });
        await app.prisma.session.create({
          data: {
            userId: user.id,
            kind: "web",
            tokenHash: "old",
            expiresAt: ago(40),
          },
        });
        const before = await app.prisma.session.count();
        const counts = await runAuthCleanup(app.prisma);
        expect(counts.oidcStatesDeleted).toBe(1);
        expect(counts.sessionsDeleted).toBe(1);
        expect(await app.prisma.session.count()).toBe(before - 1);
      });
    });

    describe("settings API", () => {
      it("returns defaults with env-locked flags and no secrets", async () => {
        const res = await call(app, owner, "GET", "/api/v1/admin/settings");
        expect(res.statusCode).toBe(200);
        const body = json(res);
        expect(body.household.name).toBe("The Household");
        expect(body.retention).toEqual({
          completedItemsDays: 30,
          activityDays: 90,
          tombstoneDays: 30,
        });
        const get = (key: string) =>
          body.settings.find((s: { key: string }) => s.key === key);
        expect(get("push.vapidPublicKey")).toMatchObject({
          locked: true,
          source: "env",
          value: "env-public-key",
        });
        expect(get("retention.activityDays")).toMatchObject({
          locked: false,
          source: "default",
          value: 90,
        });
        expect(get("oidc.clientSecret")).toMatchObject({
          secret: true,
          isSet: false,
          value: null,
        });
      });

      it("persists safe overrides and resets them with null", async () => {
        let res = await call(app, owner, "PUT", "/api/v1/admin/settings", {
          householdName: "Casa",
          settings: {
            "retention.completedItemsDays": 7,
            "retention.tombstoneDays": 45,
          },
        });
        expect(res.statusCode).toBe(204);
        res = await call(app, owner, "GET", "/api/v1/admin/settings");
        expect(json(res).household.name).toBe("Casa");
        expect(json(res).retention).toMatchObject({
          completedItemsDays: 7,
          tombstoneDays: 45,
        });
        await call(app, owner, "PUT", "/api/v1/admin/settings", {
          settings: { "retention.completedItemsDays": null },
        });
        res = await call(app, owner, "GET", "/api/v1/admin/settings");
        expect(json(res).retention.completedItemsDays).toBe(30);
      });

      it("rejects tombstone retention below the minimum and invalid values", async () => {
        for (const settings of [
          { "retention.tombstoneDays": 29 },
          { "retention.activityDays": 0 },
          { "retention.activityDays": 1.5 },
          { "retention.activityDays": "90" },
          { "nope.unknown": 1 },
        ]) {
          const res = await call(app, owner, "PUT", "/api/v1/admin/settings", {
            settings,
          });
          expect(res.statusCode, JSON.stringify(settings)).toBe(400);
        }
        expect(await app.prisma.setting.count()).toBe(0);
      });

      it("refuses to write env-locked settings", async () => {
        const res = await call(app, owner, "PUT", "/api/v1/admin/settings", {
          settings: { "push.vapidPublicKey": "other" },
        });
        expect(res.statusCode).toBe(409);
        expect(json(res).error.code).toBe("setting_locked");
        const oidc = await call(app, owner, "PUT", "/api/v1/admin/settings", {
          settings: { "oidc.clientSecret": "x" },
        });
        expect(oidc.statusCode).toBe(409);
      });

      it("env-locked retention values win over stored ones", async () => {
        const locked = await createTestApp({
          RETENTION_ACTIVITY_DAYS: "120",
        });
        try {
          await app.prisma.setting.create({
            data: { key: "retention.activityDays", value: "10" },
          });
          const res = await call(
            locked,
            owner,
            "GET",
            "/api/v1/admin/settings",
          );
          expect(json(res).retention.activityDays).toBe(120);
          const put = await call(
            locked,
            owner,
            "PUT",
            "/api/v1/admin/settings",
            {
              settings: { "retention.activityDays": 5 },
            },
          );
          expect(put.statusCode).toBe(409);
        } finally {
          await locked.close();
        }
      });

      it("write-only secrets are never returned or logged in responses", async () => {
        const secret = "super-secret-vapid-private-key-value";
        const put = await call(app, owner, "PUT", "/api/v1/admin/settings", {
          settings: {
            "push.vapidPrivateKey": secret,
            "push.expoAccessToken": "expo-secret-token",
          },
        });
        expect(put.statusCode).toBe(204);
        for (const url of ["/api/v1/admin/settings", "/api/v1/admin/status"]) {
          const res = await call(app, owner, "GET", url);
          expect(res.body).not.toContain(secret);
          expect(res.body).not.toContain("expo-secret-token");
        }
        const settings = json(
          await call(app, owner, "GET", "/api/v1/admin/settings"),
        ).settings;
        expect(
          settings.find(
            (s: { key: string }) => s.key === "push.vapidPrivateKey",
          ),
        ).toMatchObject({ isSet: true, value: null, source: "database" });
        const status = json(
          await call(app, owner, "GET", "/api/v1/admin/status"),
        );
        expect(status.push.expoConfigured).toBe(true);
        // Clearing removes it.
        await call(app, owner, "PUT", "/api/v1/admin/settings", {
          settings: { "push.vapidPrivateKey": null },
        });
        expect(await app.prisma.setting.count()).toBe(1);
      });
    });

    describe("status and jobs", () => {
      it("reports health, counts, migrations and job runs", async () => {
        const list = await makeList();
        await makeItem(list.id);
        const run = await call(
          app,
          owner,
          "POST",
          "/api/v1/admin/jobs/retention-cleanup/run",
        );
        expect(run.statusCode).toBe(200);
        expect(json(run).run).toMatchObject({
          name: "retention-cleanup",
          trigger: "manual",
          status: "success",
        });
        expect(json(run).run.finishedAt).not.toBeNull();
        const status = json(
          await call(app, owner, "GET", "/api/v1/admin/status"),
        );
        expect(status.database.ok).toBe(true);
        expect(status.migrations.applied).toBeGreaterThan(0);
        expect(status.migrations.pending).toBe(0);
        expect(status.counts).toMatchObject({ members: 1, activeItems: 1 });
        expect(status.jobRuns).toHaveLength(1);
        expect(status.sync.purgedThroughSeq).toBe("0");
        expect(status.oidc.configured).toBe(false);
        expect(status.push.webPushConfigured).toBe(false);
      });

      it("rejects unknown jobs", async () => {
        const res = await call(
          app,
          owner,
          "POST",
          "/api/v1/admin/jobs/nope/run",
        );
        expect(res.statusCode).toBe(404);
      });

      it("records failures without leaking details", async () => {
        const original = app.prisma.activityEvent.deleteMany;
        app.prisma.activityEvent.deleteMany = (() => {
          throw new Error("secret connection string postgres://x:y@z");
        }) as never;
        try {
          const res = await call(
            app,
            owner,
            "POST",
            "/api/v1/admin/jobs/retention-cleanup/run",
          );
          expect(json(res).run.status).toBe("failed");
          expect(res.body).not.toContain("postgres://");
        } finally {
          app.prisma.activityEvent.deleteMany = original;
        }
      });
    });

    describe("permission boundaries", () => {
      it("allows admins and denies editors, viewers and anonymous callers", async () => {
        const admin = await addMember(app, owner, "admin");
        const editor = await addMember(app, owner, "editor");
        const viewer = await addMember(app, owner, "viewer");
        const endpoints: ["GET" | "PUT" | "POST", string, unknown?][] = [
          ["GET", "/api/v1/admin/settings"],
          ["PUT", "/api/v1/admin/settings", { householdName: "X" }],
          ["GET", "/api/v1/admin/status"],
          ["POST", "/api/v1/admin/jobs/auth-cleanup/run"],
        ];
        for (const [method, url, body] of endpoints) {
          for (const who of [editor, viewer]) {
            const res = await call(app, who, method, url, body);
            expect(res.statusCode, `${who.role} ${method} ${url}`).toBe(403);
          }
          expect((await call(app, null, method, url, body)).statusCode).toBe(
            401,
          );
          const ok = await call(app, admin, method, url, body);
          expect(ok.statusCode, `admin ${method} ${url}`).toBeLessThan(300);
        }
        expect((await app.prisma.household.findFirstOrThrow()).name).toBe("X");
      });

      it("keeps recents-clear from deleting items or favorites", async () => {
        const list = await makeList();
        const item = await makeItem(list.id);
        await app.prisma.recentItem.create({
          data: { householdId, key: "n:milk", name: "Milk" },
        });
        await app.prisma.favorite.create({
          data: { householdId, userId: owner.id, key: "n:milk", name: "Milk" },
        });
        const editor = await addMember(app, owner, "editor");
        expect(
          (await call(app, editor, "DELETE", "/api/v1/recents")).statusCode,
        ).toBe(403);
        const res = await call(app, owner, "DELETE", "/api/v1/recents");
        expect(json(res).cleared).toBe(1);
        expect(await app.prisma.recentItem.count()).toBe(0);
        expect(await app.prisma.favorite.count()).toBe(1);
        expect(
          await app.prisma.shoppingItem.findUnique({ where: { id: item.id } }),
        ).not.toBeNull();
      });
    });
  },
);
