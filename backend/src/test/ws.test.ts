import { PrismaClient, type Role } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";

import { hashPassword } from "../modules/auth/password.js";
import { EventBus } from "../events.js";
import {
  GOOD_PASSWORD,
  TEST_DATABASE_URL,
  cookieFrom,
  createTestApp,
  json,
  migrateTestDatabase,
  resetDatabase,
  setupBody,
} from "./helpers.js";

const ORIGIN = "http://lists.test";

type Client = {
  ws: WebSocket;
  messages: Array<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
  closed: Promise<{ code: number; reason: string }>;
  opened: Promise<void>;
};

describe("event bus", () => {
  it("swallows handler errors and unsubscribes", async () => {
    const errors: unknown[] = [];
    const bus = new EventBus((e) => errors.push(e));
    const seen: string[] = [];
    bus.on("sync.changed", () => {
      throw new Error("boom");
    });
    const off = bus.on("sync.changed", (p) => void seen.push(p.serverSeq));
    bus.emit("sync.changed", { householdId: "h", serverSeq: "1" });
    off();
    bus.emit("sync.changed", { householdId: "h", serverSeq: "2" });
    expect(seen).toEqual(["1"]);
    expect(errors).toHaveLength(2);
  });
});

describe.skipIf(!TEST_DATABASE_URL)(
  "websocket change notifications (integration, PostgreSQL)",
  () => {
    let app: FastifyInstance;
    let prisma: PrismaClient;
    let base: string;
    let householdId: string;
    let ownerToken: string;
    const clients: Client[] = [];

    beforeAll(async () => {
      migrateTestDatabase();
      app = await createTestApp({
        PUBLIC_URL: ORIGIN,
        WS_AUTH_TIMEOUT_SECONDS: "0.4",
        WS_MAX_CONNECTIONS_PER_USER: "2",
        WS_MESSAGE_LIMIT: "4",
        WS_REVALIDATE_SECONDS: "3600",
      });
      await app.listen({ port: 0, host: "127.0.0.1" });
      const address = app.server.address();
      base = `ws://127.0.0.1:${typeof address === "object" ? address!.port : 0}/api/v1/ws`;
      prisma = new PrismaClient({
        datasources: { db: { url: TEST_DATABASE_URL! } },
      });
    });
    afterAll(async () => {
      await prisma.$disconnect();
      await app.close();
    });
    beforeEach(async () => {
      for (const c of clients.splice(0)) c.ws.terminate();
      await resetDatabase();
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/setup",
        payload: setupBody({ client: "mobile" }),
      });
      const body = json(response);
      householdId = body.user.householdId;
      ownerToken = body.tokens.accessToken;
    });

    function connect(
      options: { headers?: Record<string, string>; protocols?: string[] } = {},
    ): Client {
      const ws = new WebSocket(base, options.protocols ?? [], {
        headers: options.headers ?? {},
      });
      const messages: Client["messages"] = [];
      ws.on("message", (raw) =>
        messages.push(JSON.parse(raw.toString()) as Record<string, unknown>),
      );
      const closed = new Promise<{ code: number; reason: string }>(
        (resolve) => {
          ws.on("close", (code, reason) =>
            resolve({ code, reason: reason.toString() }),
          );
          ws.on("unexpected-response", (_req, res) => {
            resolve({ code: res.statusCode ?? 0, reason: "http" });
            res.resume();
          });
          ws.on("error", () => undefined);
        },
      );
      const opened = new Promise<void>((resolve, reject) => {
        ws.on("open", () => resolve());
        void closed.then(() => reject(new Error("closed before open")));
      });
      opened.catch(() => undefined);
      const client = { ws, messages, closed, opened };
      clients.push(client);
      return client;
    }
    const until = async (cond: () => boolean, ms = 3000) => {
      const start = Date.now();
      while (!cond()) {
        if (Date.now() - start > ms) throw new Error("timed out");
        await new Promise((r) => setTimeout(r, 10));
      }
    };

    async function addMember(role: Role, email: string) {
      const user = await prisma.user.create({
        data: {
          email,
          displayName: email,
          passwordHash: await hashPassword(GOOD_PASSWORD),
          memberships: { create: { householdId, role } },
        },
      });
      const mobile = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email, password: GOOD_PASSWORD, client: "mobile" },
      });
      const web = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email, password: GOOD_PASSWORD, client: "web" },
      });
      return {
        userId: user.id,
        token: json(mobile).tokens.accessToken as string,
        cookie: cookieFrom(web)!,
      };
    }
    const bearerProtocols = (token: string) => [
      "opentrolley.v1",
      `bearer.${token}`,
    ];
    const rest = (
      token: string,
      method: "POST" | "PATCH" | "DELETE",
      url: string,
      payload?: unknown,
    ) =>
      app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${token}` },
        ...(payload === undefined ? {} : { payload: payload as object }),
      });

    it("rejects connections without valid credentials", async () => {
      const none = connect();
      await none.opened;
      expect((await none.closed).code).toBe(4408);

      const bad = connect({ protocols: bearerProtocols("ots_nope") });
      expect((await bad.closed).code).toBe(401);

      const badFirst = connect();
      await badFirst.opened;
      badFirst.ws.send(JSON.stringify({ type: "auth", token: "ots_nope" }));
      expect((await badFirst.closed).code).toBe(4401);
    });

    it("rejects cookie sessions with a missing or foreign Origin (CSWSH)", async () => {
      const editor = await addMember("editor", "editor@example.com");
      const cookie = `ot_session=${editor.cookie}`;
      const foreign = connect({
        headers: { cookie, origin: "http://evil.test" },
      });
      expect((await foreign.closed).code).toBe(403);
      const missing = connect({ headers: { cookie } });
      expect((await missing.closed).code).toBe(403);
      const good = connect({ headers: { cookie, origin: ORIGIN } });
      await good.opened;
      await until(() => good.messages.length > 0);
      expect(good.messages[0]).toMatchObject({ type: "hello", householdId });
    });

    it("authenticates a bearer token via Sec-WebSocket-Protocol or first message", async () => {
      const viaProtocol = connect({ protocols: bearerProtocols(ownerToken) });
      await viaProtocol.opened;
      await until(() => viaProtocol.messages.length > 0);
      expect(viaProtocol.ws.protocol).toBe("opentrolley.v1");
      expect(viaProtocol.messages[0]).toMatchObject({ type: "hello" });

      const viaMessage = connect();
      await viaMessage.opened;
      viaMessage.ws.send(JSON.stringify({ type: "auth", token: ownerToken }));
      await until(() => viaMessage.messages.length > 0);
      expect(viaMessage.messages[0]).toMatchObject({ type: "hello" });
    });

    it("sends a change hint (no data) to household members after a mutation", async () => {
      const editor = await addMember("editor", "editor@example.com");
      const client = connect({ protocols: bearerProtocols(editor.token) });
      await client.opened;
      await until(() => client.messages.length > 0);
      const created = await rest(ownerToken, "POST", "/api/v1/lists", {
        name: "Hardware",
      });
      expect(created.statusCode).toBe(201);
      await until(() => client.messages.some((m) => m.type === "changed"));
      const hint = client.messages.find((m) => m.type === "changed")!;
      expect(Object.keys(hint).sort()).toEqual([
        "householdId",
        "serverSeq",
        "type",
      ]);
      const head = (await prisma.householdSeq.findUnique({
        where: { householdId },
      }))!.lastSeq;
      expect(BigInt(hint.serverSeq)).toBeLessThanOrEqual(head);
      expect(JSON.stringify(hint)).not.toContain("Hardware");
    });

    it("answers app-level pings and closes sockets that exceed the message rate", async () => {
      const client = connect({ protocols: bearerProtocols(ownerToken) });
      await client.opened;
      client.ws.send(JSON.stringify({ type: "ping" }));
      await until(() => client.messages.some((m) => m.type === "pong"));
      for (let i = 0; i < 6; i++)
        client.ws.send(JSON.stringify({ type: "ping" }));
      expect((await client.closed).code).toBe(4429);
    });

    it("limits connections per user by evicting the oldest", async () => {
      const first = connect({ protocols: bearerProtocols(ownerToken) });
      await first.opened;
      const second = connect({ protocols: bearerProtocols(ownerToken) });
      await second.opened;
      const third = connect({ protocols: bearerProtocols(ownerToken) });
      await third.opened;
      expect((await first.closed).code).toBe(4409);
      await until(() => app.wsGateway.connectionCount() === 2);
    });

    it("closes the socket when the session is revoked", async () => {
      const editor = await addMember("editor", "editor@example.com");
      const client = connect({ protocols: bearerProtocols(editor.token) });
      await client.opened;
      await until(() => client.messages.length > 0);
      const session = await prisma.session.findFirst({
        where: { userId: editor.userId, kind: "mobile" },
      });
      expect(
        (
          await rest(
            editor.token,
            "DELETE",
            `/api/v1/auth/sessions/${session!.id}`,
          )
        ).statusCode,
      ).toBe(204);
      expect((await client.closed).code).toBe(4401);
    });

    it("closes sockets when the member is disabled, removed or changes role", async () => {
      const a = await addMember("editor", "a@example.com");
      const b = await addMember("editor", "b@example.com");
      const c = await addMember("editor", "c@example.com");
      const open = async (m: { token: string }) => {
        const client = connect({ protocols: bearerProtocols(m.token) });
        await client.opened;
        await until(() => client.messages.length > 0);
        return client;
      };
      const [wa, wb, wc] = [await open(a), await open(b), await open(c)];
      expect(
        (
          await rest(ownerToken, "PATCH", `/api/v1/members/${a.userId}`, {
            role: "viewer",
          })
        ).statusCode,
      ).toBe(204);
      expect((await wa.closed).code).toBe(4001);
      expect(
        (await rest(ownerToken, "POST", `/api/v1/members/${b.userId}/disable`))
          .statusCode,
      ).toBe(204);
      expect((await wb.closed).code).toBe(4401);
      expect(
        (await rest(ownerToken, "DELETE", `/api/v1/members/${c.userId}`))
          .statusCode,
      ).toBe(204);
      expect((await wc.closed).code).toBe(4401);
    });

    it("re-authenticates periodically as a safety net", async () => {
      const editor = await addMember("editor", "editor@example.com");
      const client = connect({ protocols: bearerProtocols(editor.token) });
      await client.opened;
      await until(() => client.messages.length > 0);
      await prisma.session.updateMany({
        where: { userId: editor.userId },
        data: { revokedAt: new Date() },
      });
      await app.wsGateway.reauthenticate(() => true);
      expect((await client.closed).code).toBe(4401);
    });
  },
);
