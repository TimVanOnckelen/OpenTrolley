import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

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

describe.skipIf(!TEST_DATABASE_URL)("auth (integration, PostgreSQL)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    migrateTestDatabase();
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetDatabase();
  });

  const post = (
    url: string,
    payload: unknown,
    headers: Record<string, string> = {},
  ) => app.inject({ method: "POST", url, payload: payload as object, headers });

  async function webSetup() {
    const response = await post("/api/v1/setup", setupBody());
    expect(response.statusCode).toBe(201);
    return {
      cookie: cookieFrom(response)!,
      csrf: json(response).csrfToken as string,
      body: json(response),
    };
  }
  const withCookie = (cookie: string, csrf?: string) => ({
    cookie: `ot_session=${cookie}`,
    ...(csrf ? { "x-csrf-token": csrf } : {}),
  });

  describe("health", () => {
    it("reports liveness and readiness", async () => {
      expect(json(await app.inject("/healthz"))).toEqual({ status: "ok" });
      expect(json(await app.inject("/readyz"))).toEqual({ status: "ready" });
      expect(json(await app.inject("/api/v1/health"))).toEqual({
        status: "ok",
        apiVersion: "1",
      });
    });
  });

  describe("setup", () => {
    it("reports setup status and creates owner + household", async () => {
      expect(json(await app.inject("/api/v1/setup/status"))).toEqual({
        setupRequired: true,
      });
      const { body, cookie } = await webSetup();
      expect(body.user.role).toBe("owner");
      expect(body.user.email).toBe("owner@example.com");
      expect(cookie).toMatch(/^ots_/);
      expect(json(await app.inject("/api/v1/setup/status"))).toEqual({
        setupRequired: false,
      });
    });

    it("is disabled after the first setup", async () => {
      await webSetup();
      const again = await post(
        "/api/v1/setup",
        setupBody({ email: "other@example.com" }),
      );
      expect(again.statusCode).toBe(409);
      expect(json(again).error.code).toBe("setup_already_completed");
    });

    it("lets only one of many concurrent setup requests win", async () => {
      const responses = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          post("/api/v1/setup", setupBody({ email: `owner${i}@example.com` })),
        ),
      );
      const codes = responses.map((response) => response.statusCode).sort();
      expect(codes.filter((code) => code === 201)).toHaveLength(1);
      expect(codes.filter((code) => code === 409)).toHaveLength(7);
      expect(await app.prisma.user.count()).toBe(1);
      expect(await app.prisma.household.count()).toBe(1);
      expect(
        await app.prisma.membership.count({ where: { role: "owner" } }),
      ).toBe(1);
    });

    it("enforces the password policy", async () => {
      for (const password of [
        "short",
        "password123",
        "aaaaaaaaaaaaaaaa",
        "owner@example.com",
      ]) {
        const response = await post("/api/v1/setup", setupBody({ password }));
        expect(response.statusCode, password).toBe(400);
        expect(json(response).error.code).toBe("validation_error");
      }
      expect(
        json(
          await post("/api/v1/setup", setupBody({ password: "x".repeat(200) })),
        ).error.details.password[0].code,
      ).toBe("password_too_long");
      const badEmail = await post(
        "/api/v1/setup",
        setupBody({ email: "nope" }),
      );
      expect(badEmail.statusCode).toBe(400);
      // Setup was never claimed by the failed attempts.
      expect(json(await app.inject("/api/v1/setup/status"))).toEqual({
        setupRequired: true,
      });
    });

    it("stores an Argon2id hash and only token hashes", async () => {
      const { cookie } = await webSetup();
      const user = await app.prisma.user.findFirstOrThrow();
      expect(user.passwordHash).toMatch(/^\$argon2id\$/);
      expect(user.passwordHash).not.toContain(GOOD_PASSWORD);
      const session = await app.prisma.session.findFirstOrThrow();
      expect(session.tokenHash).not.toBe(cookie);
      expect(session.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  describe("login and web sessions", () => {
    it("logs in with a case-insensitive email and rejects bad credentials uniformly", async () => {
      await webSetup();
      const ok = await post("/api/v1/auth/login", {
        email: " OWNER@example.com ",
        password: GOOD_PASSWORD,
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.headers["set-cookie"]).toContain("HttpOnly");
      expect(ok.headers["set-cookie"]).toContain("SameSite=Lax");

      const wrongPassword = await post("/api/v1/auth/login", {
        email: "owner@example.com",
        password: "wrong-password-1",
      });
      const unknownUser = await post("/api/v1/auth/login", {
        email: "nobody@example.com",
        password: "wrong-password-1",
      });
      expect(wrongPassword.statusCode).toBe(401);
      expect(unknownUser.statusCode).toBe(401);
      expect(json(wrongPassword)).toEqual(json(unknownUser));
    });

    it("requires authentication", async () => {
      expect((await app.inject("/api/v1/auth/session")).statusCode).toBe(401);
      const bogus = await app.inject({
        url: "/api/v1/auth/session",
        headers: withCookie("ots_bogus"),
      });
      expect(bogus.statusCode).toBe(401);
    });

    it("rejects mutating cookie requests without a valid CSRF token", async () => {
      const { cookie, csrf } = await webSetup();
      const noToken = await post(
        "/api/v1/auth/logout",
        undefined,
        withCookie(cookie),
      );
      expect(noToken.statusCode).toBe(403);
      expect(json(noToken).error.code).toBe("csrf_invalid");
      const wrong = await post(
        "/api/v1/auth/logout",
        undefined,
        withCookie(cookie, "x".repeat(csrf.length)),
      );
      expect(wrong.statusCode).toBe(403);
      // Safe methods do not need CSRF, and the token is retrievable for reloads.
      const me = await app.inject({
        url: "/api/v1/auth/session",
        headers: withCookie(cookie),
      });
      expect(me.statusCode).toBe(200);
      expect(json(me).csrfToken).toBe(csrf);
      const ok = await post(
        "/api/v1/auth/logout",
        undefined,
        withCookie(cookie, csrf),
      );
      expect(ok.statusCode).toBe(204);
    });

    it("does not accept a CSRF token from another session", async () => {
      const first = await webSetup();
      const second = json(
        await post("/api/v1/auth/login", {
          email: "owner@example.com",
          password: GOOD_PASSWORD,
        }),
      );
      const response = await post(
        "/api/v1/auth/logout",
        undefined,
        withCookie(first.cookie, second.csrfToken),
      );
      expect(response.statusCode).toBe(403);
    });

    it("invalidates the session on logout", async () => {
      const { cookie, csrf } = await webSetup();
      await post("/api/v1/auth/logout", undefined, withCookie(cookie, csrf));
      const after = await app.inject({
        url: "/api/v1/auth/session",
        headers: withCookie(cookie),
      });
      expect(after.statusCode).toBe(401);
    });

    it("rejects expired sessions and idle web sessions", async () => {
      const { cookie } = await webSetup();
      await app.prisma.session.updateMany({
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect(
        (
          await app.inject({
            url: "/api/v1/auth/session",
            headers: withCookie(cookie),
          })
        ).statusCode,
      ).toBe(401);

      await app.prisma.session.updateMany({
        data: {
          expiresAt: new Date(Date.now() + 100_000),
          lastUsedAt: new Date(Date.now() - 400 * 3_600_000),
        },
      });
      expect(
        (
          await app.inject({
            url: "/api/v1/auth/session",
            headers: withCookie(cookie),
          })
        ).statusCode,
      ).toBe(401);
    });

    it("rejects sessions of disabled accounts", async () => {
      const { cookie } = await webSetup();
      await app.prisma.user.updateMany({ data: { disabledAt: new Date() } });
      expect(
        (
          await app.inject({
            url: "/api/v1/auth/session",
            headers: withCookie(cookie),
          })
        ).statusCode,
      ).toBe(401);
      const login = await post("/api/v1/auth/login", {
        email: "owner@example.com",
        password: GOOD_PASSWORD,
      });
      expect(login.statusCode).toBe(401);
    });

    it("does not let a web cookie value act as a bearer token or vice versa", async () => {
      const { cookie } = await webSetup();
      const asBearer = await app.inject({
        url: "/api/v1/auth/session",
        headers: { authorization: `Bearer ${cookie}` },
      });
      expect(asBearer.statusCode).toBe(401);
      const mobile = json(
        await post("/api/v1/auth/login", {
          email: "owner@example.com",
          password: GOOD_PASSWORD,
          client: "mobile",
        }),
      );
      const asCookie = await app.inject({
        url: "/api/v1/auth/session",
        headers: withCookie(mobile.tokens.accessToken),
      });
      expect(asCookie.statusCode).toBe(401);
    });
  });

  describe("session listing and revocation", () => {
    it("lists sessions and revokes another session", async () => {
      const { cookie, csrf } = await webSetup();
      const mobile = json(
        await post("/api/v1/auth/login", {
          email: "owner@example.com",
          password: GOOD_PASSWORD,
          client: "mobile",
          deviceName: "Pixel 9",
        }),
      );
      const list = json(
        await app.inject({
          url: "/api/v1/auth/sessions",
          headers: withCookie(cookie),
        }),
      );
      expect(list.sessions).toHaveLength(2);
      expect(
        list.sessions.filter((s: { current: boolean }) => s.current),
      ).toHaveLength(1);
      expect(JSON.stringify(list)).not.toContain("tokenHash");

      const bearer = { authorization: `Bearer ${mobile.tokens.accessToken}` };
      expect(
        (await app.inject({ url: "/api/v1/auth/session", headers: bearer }))
          .statusCode,
      ).toBe(200);

      const revoke = await app.inject({
        method: "DELETE",
        url: `/api/v1/auth/sessions/${mobile.session.id}`,
        headers: withCookie(cookie, csrf),
      });
      expect(revoke.statusCode).toBe(204);
      expect(
        (await app.inject({ url: "/api/v1/auth/session", headers: bearer }))
          .statusCode,
      ).toBe(401);
      const refresh = await post("/api/v1/auth/refresh", {
        refreshToken: mobile.tokens.refreshToken,
      });
      expect(refresh.statusCode).toBe(401);

      const again = await app.inject({
        method: "DELETE",
        url: `/api/v1/auth/sessions/${mobile.session.id}`,
        headers: withCookie(cookie, csrf),
      });
      expect(again.statusCode).toBe(404);
    });

    it("cannot revoke another user's session", async () => {
      const { cookie, csrf, body } = await webSetup();
      const other = await app.prisma.user.create({
        data: { email: "b@example.com", displayName: "B" },
      });
      const session = await app.prisma.session.create({
        data: {
          userId: other.id,
          kind: "web",
          tokenHash: "h".repeat(64),
          expiresAt: new Date(Date.now() + 1e6),
        },
      });
      const response = await app.inject({
        method: "DELETE",
        url: `/api/v1/auth/sessions/${session.id}`,
        headers: withCookie(cookie, csrf),
      });
      expect(response.statusCode).toBe(404);
      expect(body.user.id).not.toBe(other.id);
    });

    it("lets an owner revoke all sessions of a member but blocks editors", async () => {
      const owner = await webSetup();
      const householdId = owner.body.user.householdId as string;
      const { hashPassword } = await import("../modules/auth/password.js");
      const passwordHash = await hashPassword(GOOD_PASSWORD);
      const editor = await app.prisma.user.create({
        data: {
          email: "editor@example.com",
          displayName: "E",
          passwordHash,
          memberships: { create: { householdId, role: "editor" } },
        },
      });
      const editorLogin = await post("/api/v1/auth/login", {
        email: "editor@example.com",
        password: GOOD_PASSWORD,
      });
      const editorCookie = cookieFrom(editorLogin)!;
      const editorCsrf = json(editorLogin).csrfToken;

      const forbidden = await app.inject({
        method: "DELETE",
        url: `/api/v1/users/${owner.body.user.id}/sessions`,
        headers: withCookie(editorCookie, editorCsrf),
      });
      expect(forbidden.statusCode).toBe(403);
      expect(json(forbidden).error.code).toBe("insufficient_role");

      const ok = await app.inject({
        method: "DELETE",
        url: `/api/v1/users/${editor.id}/sessions`,
        headers: withCookie(owner.cookie, owner.csrf),
      });
      expect(ok.statusCode).toBe(200);
      expect(json(ok).revoked).toBe(1);
      expect(
        (
          await app.inject({
            url: "/api/v1/auth/session",
            headers: withCookie(editorCookie),
          })
        ).statusCode,
      ).toBe(401);
    });
  });

  describe("mobile tokens", () => {
    async function mobileLogin() {
      await webSetup();
      return json(
        await post("/api/v1/auth/login", {
          email: "owner@example.com",
          password: GOOD_PASSWORD,
          client: "mobile",
        }),
      );
    }

    it("returns bearer tokens without setting a cookie", async () => {
      const response = await post("/api/v1/auth/login", {
        email: "x@example.com",
        password: "irrelevant-123",
      });
      expect(response.statusCode).toBe(401);
      const body = await mobileLogin();
      expect(body.tokens.tokenType).toBe("Bearer");
      expect(body.csrfToken).toBeUndefined();
      const me = await app.inject({
        url: "/api/v1/auth/session",
        headers: { authorization: `Bearer ${body.tokens.accessToken}` },
      });
      expect(me.statusCode).toBe(200);
      // Bearer requests are not subject to CSRF.
      const logout = await post("/api/v1/auth/logout", undefined, {
        authorization: `Bearer ${body.tokens.accessToken}`,
      });
      expect(logout.statusCode).toBe(204);
    });

    it("rotates refresh tokens and invalidates the previous access token", async () => {
      const first = await mobileLogin();
      const refreshed = json(
        await post("/api/v1/auth/refresh", {
          refreshToken: first.tokens.refreshToken,
        }),
      );
      expect(refreshed.tokens.refreshToken).not.toBe(first.tokens.refreshToken);
      expect(refreshed.tokens.accessToken).not.toBe(first.tokens.accessToken);
      expect(refreshed.session.id).toBe(first.session.id);
      const oldAccess = await app.inject({
        url: "/api/v1/auth/session",
        headers: { authorization: `Bearer ${first.tokens.accessToken}` },
      });
      expect(oldAccess.statusCode).toBe(401);
      const newAccess = await app.inject({
        url: "/api/v1/auth/session",
        headers: { authorization: `Bearer ${refreshed.tokens.accessToken}` },
      });
      expect(newAccess.statusCode).toBe(200);
    });

    it("revokes the session when an old refresh token is replayed", async () => {
      const first = await mobileLogin();
      const second = json(
        await post("/api/v1/auth/refresh", {
          refreshToken: first.tokens.refreshToken,
        }),
      );
      const replay = await post("/api/v1/auth/refresh", {
        refreshToken: first.tokens.refreshToken,
      });
      expect(replay.statusCode).toBe(401);
      // The legitimate holder of the newest token is cut off too.
      const latest = await post("/api/v1/auth/refresh", {
        refreshToken: second.tokens.refreshToken,
      });
      expect(latest.statusCode).toBe(401);
      const session = await app.prisma.session.findFirstOrThrow({
        where: { kind: "mobile" },
      });
      expect(session.revokedReason).toBe("refresh_token_reuse");
    });

    it("lets only one of concurrent refreshes with the same token succeed", async () => {
      const first = await mobileLogin();
      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          post("/api/v1/auth/refresh", {
            refreshToken: first.tokens.refreshToken,
          }),
        ),
      );
      expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    });

    it("rejects expired access and refresh tokens", async () => {
      const first = await mobileLogin();
      await app.prisma.session.updateMany({
        where: { kind: "mobile" },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const expiredAccess = await app.inject({
        url: "/api/v1/auth/session",
        headers: { authorization: `Bearer ${first.tokens.accessToken}` },
      });
      expect(expiredAccess.statusCode).toBe(401);
      // Refresh still works while the refresh token is valid ...
      const ok = json(
        await post("/api/v1/auth/refresh", {
          refreshToken: first.tokens.refreshToken,
        }),
      );
      expect(ok.tokens.accessToken).toBeTruthy();
      // ... and not once it has expired.
      await app.prisma.session.updateMany({
        where: { kind: "mobile" },
        data: { refreshExpiresAt: new Date(Date.now() - 1000) },
      });
      const expired = await post("/api/v1/auth/refresh", {
        refreshToken: ok.tokens.refreshToken,
      });
      expect(expired.statusCode).toBe(401);
      expect(json(expired).error.code).toBe("invalid_refresh_token");
    });
  });

  describe("rate limiting", () => {
    it("limits repeated login attempts per client", async () => {
      const limited = await createTestApp({
        LOGIN_RATE_LIMIT_MAX: "3",
        LOGIN_RATE_LIMIT_WINDOW_SECONDS: "60",
      });
      try {
        const attempt = () =>
          limited.inject({
            method: "POST",
            url: "/api/v1/auth/login",
            payload: { email: "a@example.com", password: "wrong-password-1" },
          });
        const statuses: number[] = [];
        for (let i = 0; i < 5; i++) statuses.push((await attempt()).statusCode);
        expect(statuses).toEqual([401, 401, 401, 429, 429]);
        const blocked = await attempt();
        expect(json(blocked).error.code).toBe("rate_limited");
        expect(blocked.headers["retry-after"]).toBeDefined();
      } finally {
        await limited.close();
      }
    });
  });

  describe("trusted proxy", () => {
    it("ignores X-Forwarded-For unless the proxy is trusted", async () => {
      const untrusted = await createTestApp();
      const trusted = await createTestApp({ TRUST_PROXY: "1" });
      try {
        const headers = { "x-forwarded-for": "203.0.113.9" };
        const login = (target: FastifyInstance) =>
          target.inject({
            method: "POST",
            url: "/api/v1/auth/login",
            payload: { email: "owner@example.com", password: GOOD_PASSWORD },
            headers,
          });
        await webSetup();
        await login(untrusted);
        let session = await app.prisma.session.findFirstOrThrow({
          orderBy: { createdAt: "desc" },
        });
        expect(session.ipAddress).not.toBe("203.0.113.9");
        await login(trusted);
        session = await app.prisma.session.findFirstOrThrow({
          orderBy: { createdAt: "desc" },
        });
        expect(session.ipAddress).toBe("203.0.113.9");
      } finally {
        await untrusted.close();
        await trusted.close();
      }
    });
  });
});
