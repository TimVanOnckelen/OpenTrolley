import { randomBytes } from "node:crypto";

import { PrismaClient } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { isAllowedPushEndpoint } from "../modules/notifications/endpoint.js";
import {
  buildPayload,
  notificationTypeOf,
} from "../modules/notifications/payload.js";
import type {
  ExpoReceipt,
  ExpoTicket,
  PushProviders,
} from "../modules/notifications/providers.js";
import { addMember, call, setupOwner, type Actor } from "./actors.js";
import {
  TEST_DATABASE_URL,
  createTestApp,
  json,
  migrateTestDatabase,
  resetDatabase,
} from "./helpers.js";

describe("notification payload (pure)", () => {
  it("classifies actions; reorders and moves never notify", () => {
    expect(notificationTypeOf("item.created")).toBe("item_added");
    expect(notificationTypeOf("item.checked")).toBe("item_checked");
    expect(notificationTypeOf("item.moved")).toBeNull();
    expect(notificationTypeOf("list.moved")).toBeNull();
    expect(notificationTypeOf("list.category_order_changed")).toBeNull();
  });

  it("builds minimal payloads and only includes names on request", () => {
    const base = { listId: "l1", listName: "Groceries" };
    const one = buildPayload({
      ...base,
      summary: { counts: { item_added: 1 }, names: ["Milk"] },
    });
    expect(one.title).toBe("Groceries");
    expect(one.body).toBe("1 item added: Milk");
    const mixed = buildPayload({
      ...base,
      summary: { counts: { item_added: 2, item_checked: 3 } },
    });
    expect(mixed.body).toBe("5 changes");
    expect(mixed.data).not.toHaveProperty("server");
  });

  it("adds only the PUBLIC_URL origin as data.server when configured", () => {
    const input = {
      listId: null,
      listName: "x",
      summary: { counts: { item_added: 1 } },
    };
    expect(
      buildPayload({ ...input, publicUrl: "https://a.example:8443/sub/path/" })
        .data.server,
    ).toBe("https://a.example:8443");
    expect(
      buildPayload({ ...input, publicUrl: "not a url" }).data,
    ).not.toHaveProperty("server");
  });
});

type Sent = { endpoint: string; body: string; ttl: number; topic?: string };

function fakeProviders() {
  const web: Sent[] = [];
  const webFail = new Map<string, unknown>();
  const expoSent: { to: string; body: string }[][] = [];
  const state = {
    tickets: undefined as ((n: number) => ExpoTicket[]) | undefined,
    receipts: {} as Record<string, ExpoReceipt>,
    expoThrows: false,
  };
  const providers: PushProviders = {
    web: {
      async send(target, body, options) {
        const failure = webFail.get(target.endpoint);
        if (failure) throw failure;
        web.push({
          endpoint: target.endpoint,
          body,
          ttl: options.ttl,
          ...(options.topic ? { topic: options.topic } : {}),
        });
      },
    },
    expo: {
      async send(messages) {
        if (state.expoThrows) throw new Error("expo down");
        expoSent.push(
          messages.map((m) => ({ to: String(m.to), body: String(m.body) })),
        );
        return state.tickets
          ? state.tickets(messages.length)
          : messages.map((_, i) => ({ status: "ok" as const, id: `t${i}` }));
      },
      async receipts() {
        return state.receipts;
      },
    },
  };
  return { providers, web, webFail, expoSent, state };
}

const FAR = () => new Date(Date.now() + 10 * 60_000);
let counter = 0;
const webSub = (extra: Record<string, unknown> = {}) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/send/${++counter}-${Math.random().toString(36).slice(2)}`,
  keys: {
    p256dh: Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString(
      "base64url",
    ),
    auth: randomBytes(16).toString("base64url"),
  },
  ...extra,
});
const expoToken = (n: string) => `ExponentPushToken[${n}]`;

describe("push endpoint allowlist (SSRF guard)", () => {
  const list = [
    "fcm.googleapis.com",
    "*.notify.windows.com",
    "push.internal.example:8443",
  ];
  it("accepts only https URLs on allowlisted hosts", () => {
    expect(
      isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/x", list),
    ).toBe(true);
    expect(
      isAllowedPushEndpoint(
        "https://wns2-par02p.notify.windows.com/w/?token=x",
        list,
      ),
    ).toBe(true);
    expect(
      isAllowedPushEndpoint("https://push.internal.example:8443/x", list),
    ).toBe(true);
    for (const bad of [
      "http://fcm.googleapis.com/x",
      "https://localhost/x",
      "https://127.0.0.1/x",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/x",
      "https://10.0.0.5/x",
      "https://2130706433/x",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evilfcm.googleapis.com/x",
      "https://notify.windows.com/x",
      "https://evil.example/x",
      "https://fcm.googleapis.com:8443/x",
      "https://push.internal.example/x",
      "https://u:p@fcm.googleapis.com/x",
      "ftp://fcm.googleapis.com/x",
      "not a url",
    ])
      expect(isAllowedPushEndpoint(bad, list), bad).toBe(false);
  });
});

describe.skipIf(!TEST_DATABASE_URL)(
  "notifications and push (integration, PostgreSQL)",
  () => {
    let app: FastifyInstance;
    let prisma: PrismaClient;
    let fake: ReturnType<typeof fakeProviders>;
    let owner: Actor;
    let editor: Actor;
    let viewer: Actor;
    let listId: string;

    beforeAll(() => {
      migrateTestDatabase();
      prisma = new PrismaClient({
        datasources: { db: { url: TEST_DATABASE_URL! } },
      });
    });
    afterAll(async () => {
      await prisma.$disconnect();
    });

    async function boot(overrides: Record<string, string> = {}) {
      await app?.close();
      await resetDatabase();
      fake = fakeProviders();
      app = await createTestApp(overrides, undefined, fake.providers);
      owner = await setupOwner(app);
      editor = await addMember(app, owner, "editor");
      viewer = await addMember(app, owner, "viewer");
      const created = await call(app, owner, "POST", "/api/v1/lists", {
        name: "Groceries",
      });
      listId = json(created).id;
      await app.notifications.drain();
      // Setup activity is history, not news.
      await prisma.notificationDelivery.deleteMany();
    }

    beforeEach(() => boot());
    afterAll(async () => {
      await app?.close();
    });

    async function subscribe(actor: Actor, body = webSub()) {
      const response = await call(
        app,
        actor,
        "POST",
        "/api/v1/push/web/subscriptions",
        body,
      );
      expect(response.statusCode).toBe(201);
      return { id: json(response).id as string, endpoint: body.endpoint };
    }

    async function addItem(
      actor: Actor,
      name: string,
      extra: Record<string, unknown> = {},
    ) {
      const response = await call(
        app,
        actor,
        "POST",
        `/api/v1/lists/${listId}/items`,
        { name, ...extra },
      );
      expect(response.statusCode).toBe(201);
      await app.notifications.drain();
      return json(response).item ?? json(response);
    }

    it("never notifies the actor, but notifies other members", async () => {
      const own = await subscribe(owner);
      const other = await subscribe(editor);
      await addItem(owner, "Milk");
      expect(await app.notifications.processDue(FAR())).toBe(1);
      expect(fake.web.map((s) => s.endpoint)).toEqual([other.endpoint]);
      expect(fake.web.some((s) => s.endpoint === own.endpoint)).toBe(false);
    });

    it("collapses rapid changes into one notification per user and list", async () => {
      await subscribe(editor);
      const a = await addItem(owner, "Milk");
      await addItem(owner, "Eggs");
      await addItem(owner, "Bread");
      await call(app, owner, "POST", `/api/v1/items/${a.id}/move`, {});
      await call(app, owner, "PATCH", `/api/v1/lists/${listId}`, {
        name: "Weekly",
      });
      await app.notifications.drain();
      // Still inside the window: nothing is sent yet.
      expect(await app.notifications.processDue(new Date())).toBe(0);
      expect(await prisma.notificationDelivery.count()).toBe(1);
      expect(await app.notifications.processDue(FAR())).toBe(1);
      expect(fake.web).toHaveLength(1);
      const sent = JSON.parse(fake.web[0]!.body);
      expect(sent.body).toBe("3 items added");
      expect(sent.data.listId).toBe(listId);
      expect(fake.web[0]!.ttl).toBeGreaterThan(0);
      expect(fake.web[0]!.topic).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
      // Sent deliveries are not sent again.
      expect(await app.notifications.processDue(FAR())).toBe(0);
    });

    it("respects per-event and global preferences", async () => {
      await subscribe(editor);
      let res = await call(
        app,
        editor,
        "PUT",
        "/api/v1/notifications/preferences",
        {
          events: { item_added: false },
        },
      );
      expect(res.statusCode).toBe(200);
      expect(json(res).events.item_added).toBe(false);
      expect(json(res).events.item_checked).toBe(true);
      const item = await addItem(owner, "Milk");
      expect(await prisma.notificationDelivery.count()).toBe(0);
      await call(app, owner, "POST", `/api/v1/items/${item.id}/check`);
      await app.notifications.drain();
      expect(await prisma.notificationDelivery.count()).toBe(1);

      res = await call(
        app,
        editor,
        "PUT",
        "/api/v1/notifications/preferences",
        { enabled: false },
      );
      expect(json(res).enabled).toBe(false);
      await app.notifications.processDue(FAR());
      expect(fake.web).toHaveLength(0);
      expect((await prisma.notificationDelivery.findFirst())!.status).toBe(
        "skipped",
      );

      res = await call(
        app,
        editor,
        "PUT",
        "/api/v1/notifications/preferences",
        { events: { bogus: true } },
      );
      expect(res.statusCode).toBe(400);
      res = await call(app, editor, "GET", "/api/v1/notifications/preferences");
      expect(json(res).enabled).toBe(false);
    });

    it("keeps note text and secrets out of payloads; names only when opted in", async () => {
      await subscribe(editor);
      await addItem(owner, "Milk", { note: "SECRET-NOTE-123" });
      await app.notifications.processDue(FAR());
      let raw = fake.web[0]!.body;
      expect(raw).not.toContain("SECRET-NOTE");
      expect(raw).not.toContain("Milk");
      await call(app, editor, "PUT", "/api/v1/notifications/preferences", {
        includeNames: true,
      });
      await addItem(owner, "Eggs", { note: "SECRET-NOTE-456" });
      await app.notifications.processDue(FAR());
      raw = fake.web[1]!.body;
      expect(raw).toContain("Eggs");
      expect(raw).not.toContain("SECRET-NOTE");
      expect(raw).not.toMatch(/token|password|invite|recovery/i);
    });

    it("removes subscriptions the push service reports gone (404/410)", async () => {
      const gone = await subscribe(editor);
      const ok = await subscribe(viewer);
      fake.webFail.set(gone.endpoint, { statusCode: 410 });
      await addItem(owner, "Milk");
      await app.notifications.processDue(FAR());
      expect(
        await prisma.webPushSubscription.findUnique({ where: { id: gone.id } }),
      ).toBeNull();
      expect(
        await prisma.webPushSubscription.findUnique({ where: { id: ok.id } }),
      ).not.toBeNull();
      expect(fake.web.map((s) => s.endpoint)).toEqual([ok.endpoint]);
    });

    it("never fails the mutation when a provider throws; retries with backoff", async () => {
      const sub = await subscribe(editor);
      fake.webFail.set(sub.endpoint, new Error("boom"));
      fake.state.expoThrows = true;
      const res = await call(
        app,
        owner,
        "POST",
        `/api/v1/lists/${listId}/items`,
        { name: "Milk" },
      );
      expect(res.statusCode).toBe(201);
      await app.notifications.drain();
      expect(await app.notifications.processDue(FAR())).toBe(1);
      let row = (await prisma.notificationDelivery.findFirst())!;
      expect(row.status).toBe("pending");
      expect(row.attempts).toBe(1);
      expect(row.dueAt.getTime()).toBeGreaterThan(Date.now() + 5 * 60_000 - 1);
      fake.webFail.clear();
      expect(
        await app.notifications.processDue(new Date(Date.now() + 20 * 60_000)),
      ).toBe(1);
      row = (await prisma.notificationDelivery.findFirst())!;
      expect(row.status).toBe("sent");
      expect(fake.web).toHaveLength(1);
    });

    it("gives up after the maximum number of attempts", async () => {
      await boot({ NOTIFY_MAX_ATTEMPTS: "2" });
      const sub = await subscribe(editor);
      fake.webFail.set(sub.endpoint, new Error("boom"));
      await addItem(owner, "Milk");
      await app.notifications.processDue(FAR());
      await app.notifications.processDue(new Date(Date.now() + 60 * 60_000));
      expect((await prisma.notificationDelivery.findFirst())!.status).toBe(
        "failed",
      );
    });

    it("sends to Expo registrations and processes receipts", async () => {
      const reg = (token: string, deviceId: string) =>
        call(app, editor, "POST", "/api/v1/push/expo/registrations", {
          token: expoToken(token),
          deviceId,
          platform: "ios",
        });
      const r1 = json(await reg("aaa", "dev-1")).id as string;
      const r2 = json(await reg("bbb", "dev-2")).id as string;
      await addItem(owner, "Milk");
      await app.notifications.processDue(FAR());
      expect(fake.expoSent).toHaveLength(1);
      expect(fake.expoSent[0]!.map((m) => m.to).sort()).toEqual([
        expoToken("aaa"),
        expoToken("bbb"),
      ]);
      expect(await prisma.expoPushTicket.count()).toBe(2);
      const tickets = await prisma.expoPushTicket.findMany();
      const forR1 = tickets.find((t) => t.registrationId === r1)!;
      const forR2 = tickets.find((t) => t.registrationId === r2)!;
      // Receipts are not due yet.
      await app.notifications.processReceipts(new Date());
      expect(await prisma.expoPushTicket.count()).toBe(2);
      fake.state.receipts = {
        [forR1.ticketId]: {
          status: "error",
          error: "DeviceNotRegistered",
          message: "gone",
        },
        [forR2.ticketId]: { status: "ok" },
      };
      await app.notifications.processReceipts(
        new Date(Date.now() + 40 * 60_000),
      );
      await app.notifications.processReceipts(
        new Date(Date.now() + 40 * 60_000),
      ); // idempotent
      expect(
        await prisma.expoPushRegistration.findUnique({ where: { id: r1 } }),
      ).toBeNull();
      expect(
        await prisma.expoPushRegistration.findUnique({ where: { id: r2 } }),
      ).not.toBeNull();
      expect(await prisma.expoPushTicket.count()).toBe(0);
    });

    it("removes Expo registrations on DeviceNotRegistered tickets without touching others", async () => {
      await call(app, editor, "POST", "/api/v1/push/expo/registrations", {
        token: expoToken("a"),
        deviceId: "d1",
      });
      await call(app, editor, "POST", "/api/v1/push/expo/registrations", {
        token: expoToken("b"),
        deviceId: "d2",
      });
      fake.state.tickets = () => [
        { status: "error", message: "x", error: "DeviceNotRegistered" },
        { status: "ok", id: "ok-1" },
      ];
      await addItem(owner, "Milk");
      await app.notifications.processDue(FAR());
      const left = await prisma.expoPushRegistration.findMany();
      expect(left).toHaveLength(1);
      expect(await prisma.expoPushTicket.count()).toBe(1);
    });

    it("rejects internal/unlisted endpoints and malformed keys; honours PUSH_ENDPOINT_ALLOWLIST", async () => {
      const post = (b: unknown) =>
        call(app, editor, "POST", "/api/v1/push/web/subscriptions", b);
      for (const endpoint of [
        "https://169.254.169.254/latest",
        "https://localhost:3000/x",
        "https://evil.example/x",
      ])
        expect((await post({ ...webSub(), endpoint })).statusCode).toBe(400);
      expect(
        (
          await post({
            ...webSub(),
            keys: { p256dh: "AAAAAAAAAAAA", auth: "AAAAAAAAAAAA" },
          })
        ).statusCode,
      ).toBe(400);
      await boot({ PUSH_ENDPOINT_ALLOWLIST: "push.mine.example" });
      const mine = {
        ...webSub(),
        endpoint: "https://push.mine.example/abc",
      };
      expect(
        (
          await call(
            app,
            editor,
            "POST",
            "/api/v1/push/web/subscriptions",
            mine,
          )
        ).statusCode,
      ).toBe(201);
      expect(
        (
          await call(
            app,
            editor,
            "POST",
            "/api/v1/push/web/subscriptions",
            webSub(),
          )
        ).statusCode,
      ).toBe(400);
    });

    it("never sends to a stored endpoint that is no longer allowlisted", async () => {
      const sub = await subscribe(editor);
      await prisma.webPushSubscription.update({
        where: { id: sub.id },
        data: { endpoint: "https://169.254.169.254/latest" },
      });
      await addItem(owner, "Milk");
      await app.notifications.processDue(FAR());
      expect(fake.web).toHaveLength(0);
      expect(await prisma.webPushSubscription.count()).toBe(0);
    });

    it("drops queued notifications for removed members and revoked sessions", async () => {
      await subscribe(editor);
      await subscribe(viewer);
      await addItem(owner, "Milk");
      expect(await prisma.notificationDelivery.count()).toBe(2);
      await prisma.membership.deleteMany({ where: { userId: editor.id } });
      await prisma.session.updateMany({
        where: { userId: viewer.id },
        data: { revokedAt: new Date() },
      });
      await app.notifications.processDue(FAR());
      expect(fake.web).toHaveLength(0);
    });

    it("lets only one worker claim a delivery and keeps events arriving mid-send", async () => {
      await subscribe(editor);
      await addItem(owner, "Milk");
      const [a, b] = await Promise.all([
        app.notifications.processDue(FAR()),
        app.notifications.processDue(FAR()),
      ]);
      expect(a + b).toBe(1);
      expect(fake.web).toHaveLength(1);
      // A freshly claimed row is not stale: no second worker may steal it.
      const row = (await prisma.notificationDelivery.findFirst())!;
      await prisma.notificationDelivery.update({
        where: { id: row.id },
        data: { status: "sending", dueAt: new Date() },
      });
      expect(await app.notifications.processDue(new Date())).toBe(0);
    });

    it("password change and recovery remove push registrations of revoked sessions (AUTH-10)", async () => {
      await subscribe(editor);
      const sessionId = (
        await prisma.webPushSubscription.findFirstOrThrow({
          where: { userId: editor.id },
        })
      ).sessionId;
      await prisma.session.update({
        where: { id: sessionId },
        data: { revokedAt: new Date(), revokedReason: "refresh_token_reuse" },
      });
      await addItem(owner, "Milk");
      await app.notifications.processDue(FAR());
      expect(fake.web).toHaveLength(0);
    });

    it("validates registrations and enforces the per-user cap", async () => {
      await boot({ PUSH_MAX_REGISTRATIONS_PER_USER: "2" });
      const post = (b: unknown) =>
        call(app, editor, "POST", "/api/v1/push/web/subscriptions", b);
      expect(
        (await post({ ...webSub(), endpoint: "http://fcm.googleapis.com/x" }))
          .statusCode,
      ).toBe(400);
      expect(
        (
          await post({
            ...webSub(),
            endpoint: "https://user:pw@fcm.googleapis.com/x",
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (await post({ ...webSub(), endpoint: "not a url" })).statusCode,
      ).toBe(400);
      const first = webSub();
      expect((await post(first)).statusCode).toBe(201);
      expect((await post(first)).statusCode).toBe(200); // same endpoint: idempotent
      expect((await post(webSub())).statusCode).toBe(201);
      const over = await post(webSub());
      expect(over.statusCode).toBe(409);
      expect(json(over).error.code).toBe("push_registration_limit");

      const reg = (token: string, deviceId: string) =>
        call(app, editor, "POST", "/api/v1/push/expo/registrations", {
          token,
          deviceId,
        });
      expect((await reg("not-a-token", "d")).statusCode).toBe(400);
      expect((await reg(expoToken("1"), "d1")).statusCode).toBe(201);
      expect((await reg(expoToken("2"), "d1")).statusCode).toBe(200); // token rotated
      expect(await prisma.expoPushRegistration.count()).toBe(1);
      expect((await reg(expoToken("3"), "d2")).statusCode).toBe(201);
      expect((await reg(expoToken("4"), "d3")).statusCode).toBe(409);
    });

    it("requires authentication and only lets users remove their own registrations", async () => {
      expect(
        (await call(app, null, "GET", "/api/v1/push/web/vapid-public-key"))
          .statusCode,
      ).toBe(401);
      expect(
        (await call(app, null, "GET", "/api/v1/notifications/preferences"))
          .statusCode,
      ).toBe(401);
      expect(
        (
          await call(
            app,
            null,
            "POST",
            "/api/v1/push/web/subscriptions",
            webSub(),
          )
        ).statusCode,
      ).toBe(401);
      const mine = await subscribe(editor);
      const expo = json(
        await call(app, editor, "POST", "/api/v1/push/expo/registrations", {
          token: expoToken("x"),
          deviceId: "d",
        }),
      ).id;
      expect(
        (
          await call(
            app,
            viewer,
            "DELETE",
            `/api/v1/push/web/subscriptions/${mine.id}`,
          )
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await call(
            app,
            viewer,
            "DELETE",
            `/api/v1/push/expo/registrations/${expo}`,
          )
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await call(
            app,
            editor,
            "DELETE",
            `/api/v1/push/web/subscriptions/${mine.id}`,
          )
        ).statusCode,
      ).toBe(204);
      expect(
        (
          await call(
            app,
            editor,
            "DELETE",
            `/api/v1/push/expo/registrations/${expo}`,
          )
        ).statusCode,
      ).toBe(204);
      expect(await prisma.webPushSubscription.count()).toBe(0);
    });

    it("revoking a session or disabling a member removes push registrations (AUTH-10)", async () => {
      await subscribe(editor);
      await call(app, editor, "POST", "/api/v1/push/expo/registrations", {
        token: expoToken("x"),
        deviceId: "d",
      });
      await subscribe(viewer);
      const sessions = json(
        await call(app, viewer, "GET", "/api/v1/auth/sessions"),
      ).sessions;
      expect(
        (
          await call(
            app,
            viewer,
            "DELETE",
            `/api/v1/auth/sessions/${sessions[0].id}`,
          )
        ).statusCode,
      ).toBe(204);
      expect(
        await prisma.webPushSubscription.count({
          where: { userId: viewer.id },
        }),
      ).toBe(0);
      expect(
        await prisma.webPushSubscription.count({
          where: { userId: editor.id },
        }),
      ).toBe(1);
      const res = await call(
        app,
        owner,
        "POST",
        `/api/v1/members/${editor.id}/disable`,
      );
      expect(res.statusCode).toBe(204);
      expect(await prisma.webPushSubscription.count()).toBe(0);
      expect(await prisma.expoPushRegistration.count()).toBe(0);
    });

    it("generates VAPID keys once, exposes only the public key, and reports status", async () => {
      const a = json(
        await call(app, viewer, "GET", "/api/v1/push/web/vapid-public-key"),
      );
      const b = json(
        await call(app, viewer, "GET", "/api/v1/push/web/vapid-public-key"),
      );
      expect(a.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
      expect(b.publicKey).toBe(a.publicKey);
      const settings = await call(app, owner, "GET", "/api/v1/admin/settings");
      const text = settings.body;
      const priv = (await prisma.setting.findUnique({
        where: { key: "push.vapidPrivateKey" },
      }))!.value;
      expect(text).not.toContain(priv);
      const status = json(
        await call(app, owner, "GET", "/api/v1/admin/status"),
      );
      expect(status.push.webPushConfigured).toBe(true);
      expect(status.push.enabled).toBe(true);
    });

    it("uses VAPID keys from the environment", async () => {
      await boot({
        VAPID_PUBLIC_KEY: "env-pub",
        VAPID_PRIVATE_KEY: "env-priv",
        VAPID_SUBJECT: "mailto:a@b.c",
      });
      const a = json(
        await call(app, viewer, "GET", "/api/v1/push/web/vapid-public-key"),
      );
      expect(a.publicKey).toBe("env-pub");
      expect(
        await prisma.setting.count({ where: { key: "push.vapidPrivateKey" } }),
      ).toBe(0);
    });

    it("does nothing when notifications are disabled on the server", async () => {
      await boot({ NOTIFICATIONS_ENABLED: "false" });
      const res = await call(
        app,
        editor,
        "POST",
        "/api/v1/push/web/subscriptions",
        webSub(),
      );
      expect(res.statusCode).toBe(503);
      await addItem(owner, "Milk");
      expect(await prisma.notificationDelivery.count()).toBe(0);
    });

    it("does not queue anything for users without registrations", async () => {
      await addItem(owner, "Milk");
      expect(await prisma.notificationDelivery.count()).toBe(0);
    });

    it("notifies admins when a member joins", async () => {
      await subscribe(owner);
      await addMember(app, owner, "admin");
      await app.notifications.drain();
      const rows = await prisma.notificationDelivery.findMany({
        where: { userId: owner.id },
      });
      expect(rows).toHaveLength(1);
      expect((rows[0]!.summary as { counts: object }).counts).toEqual({
        member_changes: 1,
      });
    });
  },
);
