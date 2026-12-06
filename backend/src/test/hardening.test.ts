import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  addMember,
  call,
  createInvite,
  loginAs,
  setupOwner,
  type Actor,
} from "./actors.js";
import {
  GOOD_PASSWORD,
  TEST_DATABASE_URL,
  cookieFrom,
  createTestApp,
  json,
  loadConfigForTest,
  migrateTestDatabase,
  resetDatabase,
} from "./helpers.js";

function csp(headers: Record<string, unknown>): Map<string, string[]> {
  const raw = String(headers["content-security-policy"] ?? "");
  return new Map(
    raw
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .filter((parts) => parts[0])
      .map(([name, ...values]) => [name!, values]),
  );
}

describe("hardening configuration (unit)", () => {
  it("makes cookies Secure (and __Host- prefixed) for https PUBLIC_URL", () => {
    expect(loadConfigForTest().cookieSecure).toBe(false);
    expect(
      loadConfigForTest({ PUBLIC_URL: "https://lists.example.com" })
        .cookieSecure,
    ).toBe(true);
  });
});

describe.skipIf(!TEST_DATABASE_URL)("security hardening (integration)", () => {
  describe("response headers, cookies and CORS", () => {
    let app: FastifyInstance;
    let secure: FastifyInstance;

    beforeAll(async () => {
      migrateTestDatabase();
      await resetDatabase();
      const root = mkdtempSync(join(tmpdir(), "ot-harden-"));
      mkdirSync(join(root, "web/assets"), { recursive: true });
      mkdirSync(join(root, "admin"), { recursive: true });
      writeFileSync(join(root, "web/index.html"), "<html>web</html>");
      writeFileSync(join(root, "web/sw.js"), "self.skipWaiting();");
      writeFileSync(join(root, "admin/index.html"), "<html>admin</html>");
      const dirs = {
        WEB_DIST_DIR: join(root, "web"),
        ADMIN_DIST_DIR: join(root, "admin"),
      };
      app = await createTestApp(dirs);
      secure = await createTestApp({
        ...dirs,
        PUBLIC_URL: "https://lists.example.com",
      });
    });
    afterAll(async () => {
      await app.close();
      await secure.close();
    });

    it("sends a strict CSP, frame, referrer and permissions policy on every surface", async () => {
      for (const url of [
        "/",
        "/lists/1",
        "/admin/",
        "/sw.js",
        "/healthz",
        "/api/v1/setup/status",
        "/api/v1/nope",
      ]) {
        const response = await app.inject(url);
        const label = `${url} (${response.statusCode})`;
        const policy = csp(response.headers);
        expect(policy.get("default-src"), label).toEqual(["'self'"]);
        expect(policy.get("frame-ancestors"), label).toEqual(["'none'"]);
        expect(policy.get("object-src"), label).toEqual(["'none'"]);
        expect(policy.get("base-uri"), label).toEqual(["'self'"]);
        expect(policy.get("form-action"), label).toEqual(["'self'"]);
        expect(policy.get("connect-src"), label).toEqual(["'self'"]);
        expect(policy.get("worker-src"), label).toEqual(["'self'"]);
        expect(policy.get("script-src-attr"), label).toEqual(["'none'"]);
        // Scripts: same-origin files only, no inline/eval/remote.
        const scripts = [
          ...(policy.get("script-src") ?? policy.get("default-src") ?? []),
        ];
        expect(scripts, label).toEqual(["'self'"]);
        expect(response.headers["x-content-type-options"], label).toBe(
          "nosniff",
        );
        expect(response.headers["x-frame-options"], label).toBe("SAMEORIGIN");
        expect(response.headers["referrer-policy"], label).toBe("no-referrer");
        expect(response.headers["cross-origin-opener-policy"], label).toBe(
          "same-origin",
        );
        expect(response.headers["cross-origin-resource-policy"], label).toBe(
          "same-origin",
        );
        const permissions = String(response.headers["permissions-policy"]);
        for (const feature of ["camera", "microphone", "geolocation", "usb"]) {
          expect(permissions, label).toContain(`${feature}=()`);
        }
        expect(response.headers["x-powered-by"], label).toBeUndefined();
      }
    });

    it("sends HSTS only when the deployment is https", async () => {
      expect((await app.inject("/")).headers["strict-transport-security"]).toBe(
        undefined,
      );
      const hsts = (await secure.inject("/")).headers[
        "strict-transport-security"
      ];
      expect(String(hsts)).toMatch(/max-age=\d{7,}/);
    });

    it("never caches API responses and always revalidates the service worker", async () => {
      const api = await app.inject("/api/v1/setup/status");
      expect(api.headers["cache-control"]).toBe("no-store");
      expect((await app.inject("/sw.js")).headers["cache-control"]).toBe(
        "no-cache",
      );
    });

    it("has no CORS: no preflight handling and no allow-origin headers", async () => {
      for (const url of ["/api/v1/auth/login", "/api/v1/lists", "/healthz"]) {
        const preflight = await app.inject({
          method: "OPTIONS",
          url,
          headers: {
            origin: "https://evil.example",
            "access-control-request-method": "POST",
          },
        });
        expect(preflight.headers["access-control-allow-origin"], url).toBe(
          undefined,
        );
        expect(preflight.headers["access-control-allow-credentials"]).toBe(
          undefined,
        );
        const simple = await app.inject({
          method: "GET",
          url,
          headers: { origin: "https://evil.example" },
        });
        expect(simple.headers["access-control-allow-origin"], url).toBe(
          undefined,
        );
      }
    });

    it("issues HttpOnly SameSite=Lax host-only session cookies, Secure and __Host- over https", async () => {
      for (const [instance, secureCookie] of [
        [app, false],
        [secure, true],
      ] as const) {
        await resetDatabase();
        const response = await instance.inject({
          method: "POST",
          url: "/api/v1/setup",
          payload: {
            email: "owner@example.com",
            password: GOOD_PASSWORD,
            displayName: "Owner",
            householdName: "Home",
          },
        });
        expect(response.statusCode).toBe(201);
        const header = String(response.headers["set-cookie"]);
        expect(header).toMatch(/HttpOnly/i);
        expect(header).toMatch(/SameSite=Lax/i);
        expect(header).toMatch(/Path=\//);
        expect(header).not.toMatch(/Domain=/i);
        expect(header).toMatch(/Max-Age=\d+/);
        if (secureCookie) {
          expect(header).toMatch(/Secure/i);
          expect(header.startsWith("__Host-ot_session=")).toBe(true);
        } else {
          expect(header).not.toMatch(/Secure/i);
          expect(header.startsWith("ot_session=")).toBe(true);
        }
      }
    });
  });

  describe("rate limits", () => {
    let app: FastifyInstance;
    let owner: Actor;
    let admin: Actor;

    beforeAll(async () => {
      migrateTestDatabase();
      await resetDatabase();
      app = await createTestApp({ LOGIN_RATE_LIMIT_MAX: "3" });
      owner = await setupOwner(app);
    });
    afterAll(async () => {
      await app.close();
    });

    it("limits every unauthenticated, token-accepting endpoint per client", async () => {
      const fresh = await createTestApp({ LOGIN_RATE_LIMIT_MAX: "3" });
      try {
        await checkUnauthenticatedLimits(fresh);
      } finally {
        await fresh.close();
      }
    });

    const checkUnauthenticatedLimits = async (app: FastifyInstance) => {
      const targets: [string, string, unknown?][] = [
        ["POST", "/api/v1/setup", {}],
        ["POST", "/api/v1/setup/restore", {}],
        ["POST", "/api/v1/auth/login", {}],
        ["POST", "/api/v1/auth/refresh", {}],
        ["POST", "/api/v1/invitations/preview", {}],
        ["POST", "/api/v1/invitations/redeem", {}],
        ["POST", "/api/v1/recovery/redeem", {}],
        ["POST", "/api/v1/auth/oidc/start", {}],
        ["GET", "/api/v1/auth/oidc/callback?code=x&state=y"],
      ];
      for (const [method, url, body] of targets) {
        const codes: number[] = [];
        for (let i = 0; i < 5; i += 1) {
          const response = await app.inject({
            method: method as "GET",
            url,
            ...(body === undefined ? {} : { payload: body as object }),
          });
          codes.push(response.statusCode);
          if (response.statusCode === 429) {
            expect(json(response).error.code).toBe("rate_limited");
            expect(Number(response.headers["retry-after"])).toBeGreaterThan(0);
          }
        }
        expect(codes.slice(0, 3), `${method} ${url}`).not.toContain(429);
        expect(codes.slice(3), `${method} ${url}`).toEqual([429, 429]);
      }
    };

    it("limits expensive endpoints per user, not per client address", async () => {
      admin = await addMember(app, owner, "admin");
      const run = (actor: Actor) =>
        call(app, actor, "POST", "/api/v1/admin/jobs/nonexistent/run");
      const codes: number[] = [];
      for (let i = 0; i < 22; i += 1) codes.push((await run(admin)).statusCode);
      expect(codes.slice(0, 20)).not.toContain(429);
      expect(codes.slice(20)).toEqual([429, 429]);
      // Same IP, different user: unaffected.
      expect((await run(owner)).statusCode).toBe(404);
      // The limit is enforced after authentication and authorization.
      const viewer = await addMember(app, owner, "viewer");
      expect((await run(viewer)).statusCode).toBe(403);
    });

    it("limits backup exports per owner", async () => {
      const codes: number[] = [];
      for (let i = 0; i < 12; i += 1) {
        codes.push(
          (await call(app, owner, "POST", "/api/v1/admin/backup/export", {}))
            .statusCode,
        );
      }
      expect(codes.slice(0, 10).every((code) => code === 200)).toBe(true);
      expect(codes.slice(10)).toEqual([429, 429]);
    });
  });

  describe("session hardening", () => {
    let app: FastifyInstance;
    let owner: Actor;
    let viewer: Actor;

    beforeAll(async () => {
      migrateTestDatabase();
      await resetDatabase();
      app = await createTestApp();
      owner = await setupOwner(app);
      viewer = await addMember(app, owner, "viewer");
    });
    afterAll(async () => {
      await app.close();
    });

    it("issues a fresh server-generated session on every login (no session fixation)", async () => {
      const attacker = "ots_attacker-chosen-value";
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        headers: { cookie: `ot_session=${attacker}` },
        payload: { email: "viewer@example.com", password: GOOD_PASSWORD },
      });
      expect(response.statusCode).toBe(200);
      const issued = cookieFrom(response)!;
      expect(issued).not.toBe(attacker);
      expect(issued).not.toBe(viewer.cookie);
      expect(issued.length).toBeGreaterThanOrEqual(40);
      expect(
        (
          await app.inject({
            url: "/api/v1/auth/session",
            headers: { cookie: `ot_session=${attacker}` },
          })
        ).statusCode,
      ).toBe(401);
      // Logging in again yields another distinct session id.
      const again = await loginAs(app, "viewer@example.com");
      expect(again.cookie).not.toBe(issued);
      const ids = (
        await app.prisma.session.findMany({
          where: { userId: viewer.id },
          select: { id: true },
        })
      ).map((row) => row.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("signs out everywhere for any role: web, mobile, cookie cleared", async () => {
      const web = await loginAs(app, "viewer@example.com");
      const mobile = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: {
          email: "viewer@example.com",
          password: GOOD_PASSWORD,
          client: "mobile",
        },
      });
      const { accessToken, refreshToken } = json(mobile).tokens;
      const other = await loginAs(app, "owner@example.com");

      const response = await call(app, web, "POST", "/api/v1/auth/logout-all");
      expect(response.statusCode).toBe(200);
      expect(json(response).revoked).toBeGreaterThanOrEqual(3);
      expect(String(response.headers["set-cookie"])).toMatch(
        /ot_session=;|Max-Age=0|Expires=/,
      );

      for (const actor of [web, viewer]) {
        expect(
          (await call(app, actor, "GET", "/api/v1/lists")).statusCode,
        ).toBe(401);
      }
      expect(
        (
          await app.inject({
            url: "/api/v1/lists",
            headers: { authorization: `Bearer ${accessToken}` },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/v1/auth/refresh",
            payload: { refreshToken },
          })
        ).statusCode,
      ).toBe(401);
      // Other users are untouched.
      expect((await call(app, other, "GET", "/api/v1/lists")).statusCode).toBe(
        200,
      );
      viewer = await loginAs(app, "viewer@example.com");
    });

    it("rotates away every other session when the password changes", async () => {
      const first = await loginAs(app, "viewer@example.com");
      const second = await loginAs(app, "viewer@example.com");
      const response = await call(
        app,
        second,
        "POST",
        "/api/v1/auth/password",
        {
          currentPassword: GOOD_PASSWORD,
          newPassword: "another correct horse battery",
        },
      );
      expect(response.statusCode).toBe(204);
      expect((await call(app, first, "GET", "/api/v1/lists")).statusCode).toBe(
        401,
      );
      expect((await call(app, second, "GET", "/api/v1/lists")).statusCode).toBe(
        200,
      );
    });

    it("expires web sessions absolutely and when idle, and mobile access tokens quickly", () => {
      const config = loadConfigForTest();
      expect(config.webSessionIdleMs).toBeLessThanOrEqual(
        config.webSessionTtlMs,
      );
      expect(config.webSessionTtlMs).toBeLessThanOrEqual(90 * 24 * 3_600_000);
      expect(config.accessTokenTtlMs).toBeLessThanOrEqual(60 * 60_000);
      expect(config.refreshTokenTtlMs).toBeLessThanOrEqual(
        180 * 24 * 3_600_000,
      );
    });
  });

  describe("logs contain no personal data or secrets by default", () => {
    it("keeps emails, names, tokens, passwords, notes and item names out of the log across a full flow", async () => {
      migrateTestDatabase();
      await resetDatabase();
      const lines: string[] = [];
      const stream = new Writable({
        write(chunk: Buffer, _enc, done) {
          lines.push(chunk.toString());
          done();
        },
      });
      const root = mkdtempSync(join(tmpdir(), "ot-logs-"));
      mkdirSync(join(root, "web"), { recursive: true });
      writeFileSync(join(root, "web/index.html"), "<html>web</html>");
      const app = await createTestApp(
        { LOG_LEVEL: "debug", WEB_DIST_DIR: join(root, "web") },
        stream,
      );
      try {
        const secrets = {
          ownerEmail: "marker.owner@pii-example.test",
          ownerName: "Marker Ownername",
          ownerPassword: "Marker-Owner-Passw0rd-xyz",
          household: "Marker Householdname",
          memberEmail: "marker.member@pii-example.test",
          memberPassword: "Marker-Member-Passw0rd-xyz",
          wrongPassword: "Marker-Wrong-Passw0rd-xyz",
          newPassword: "Marker-Recovered-Passw0rd-xyz",
          list: "Marker Listname",
          item: "Marker Itemname Quinoa",
          note: "Marker private note text",
          passphrase: "marker-backup-passphrase-xyz",
          expoToken: "ExponentPushToken[marker-expo-token-xyz]",
        };
        const setup = await app.inject({
          method: "POST",
          url: "/api/v1/setup",
          payload: {
            email: secrets.ownerEmail,
            password: secrets.ownerPassword,
            displayName: secrets.ownerName,
            householdName: secrets.household,
          },
        });
        expect(setup.statusCode).toBe(201);
        const body = json(setup);
        const owner: Actor = {
          id: body.user.id,
          email: secrets.ownerEmail,
          role: "owner",
          cookie: cookieFrom(setup)!,
          csrf: body.csrfToken,
        };
        const tokens = [owner.cookie, owner.csrf];

        const invite = await createInvite(app, owner, { role: "editor" });
        tokens.push(invite.token);
        await app.inject({
          method: "POST",
          url: "/api/v1/invitations/preview",
          payload: { token: invite.token },
        });
        const redeemed = await app.inject({
          method: "POST",
          url: "/api/v1/invitations/redeem",
          payload: {
            token: invite.token,
            email: secrets.memberEmail,
            password: secrets.memberPassword,
            displayName: "Marker Membername",
          },
        });
        expect(redeemed.statusCode).toBe(201);
        const member = json(redeemed);
        const memberActor: Actor = {
          id: member.user.id,
          email: secrets.memberEmail,
          role: "editor",
          cookie: cookieFrom(redeemed)!,
          csrf: member.csrfToken,
        };
        tokens.push(memberActor.cookie, memberActor.csrf);

        // Failed attempts must not echo the credentials either.
        await app.inject({
          method: "POST",
          url: "/api/v1/auth/login",
          payload: {
            email: secrets.memberEmail,
            password: secrets.wrongPassword,
          },
        });
        const mobile = await app.inject({
          method: "POST",
          url: "/api/v1/auth/login",
          payload: {
            email: secrets.memberEmail,
            password: secrets.memberPassword,
            client: "mobile",
            deviceName: "Marker Phone",
          },
        });
        const mobileTokens = json(mobile).tokens;
        tokens.push(mobileTokens.accessToken, mobileTokens.refreshToken);
        const refreshed = await app.inject({
          method: "POST",
          url: "/api/v1/auth/refresh",
          payload: { refreshToken: mobileTokens.refreshToken },
        });
        tokens.push(json(refreshed).tokens.refreshToken);
        // Replaying the rotated token logs a reuse warning.
        await app.inject({
          method: "POST",
          url: "/api/v1/auth/refresh",
          payload: { refreshToken: mobileTokens.refreshToken },
        });

        const list = json(
          await call(app, memberActor, "POST", "/api/v1/lists", {
            name: secrets.list,
          }),
        );
        const item = await call(
          app,
          memberActor,
          "POST",
          `/api/v1/lists/${list.id}/items`,
          { name: secrets.item, note: secrets.note },
        );
        expect(item.statusCode).toBe(201);
        await call(app, memberActor, "POST", "/api/v1/sync/push", {
          deviceId: "marker-device",
          mutations: [],
        });
        await call(app, memberActor, "GET", "/api/v1/suggestions?q=Marker");
        await call(
          app,
          memberActor,
          "POST",
          "/api/v1/push/expo/registrations",
          {
            token: secrets.expoToken,
            deviceId: "marker-device",
          },
        );
        // An invalid payload and a malformed body, which log validation errors.
        await call(app, memberActor, "POST", "/api/v1/lists", {
          name: secrets.list,
          unknown: secrets.note,
          rank: 5,
        });
        await app.inject({
          method: "POST",
          url: "/api/v1/auth/login",
          headers: { "content-type": "application/json" },
          payload: `{"password":"${secrets.wrongPassword}"`,
        });

        const recovery = json(
          await call(
            app,
            owner,
            "POST",
            `/api/v1/members/${memberActor.id}/recovery-links`,
            {},
          ),
        );
        const recoveryToken: string = recovery.token;
        tokens.push(recoveryToken);
        await app.inject({
          method: "POST",
          url: "/api/v1/recovery/redeem",
          payload: { token: recoveryToken, password: secrets.newPassword },
        });
        await call(app, owner, "POST", "/api/v1/auth/password", {
          currentPassword: secrets.ownerPassword,
          newPassword: "Marker-Changed-Passw0rd-xyz",
        });
        const backup = await call(
          app,
          owner,
          "POST",
          "/api/v1/admin/backup/export",
          { passphrase: secrets.passphrase },
        );
        expect(backup.statusCode).toBe(200);
        // The SPA fallback serves invite/recovery deep links; their URLs
        // contain the secret and must be logged without it.
        await app.inject(`/invite/${invite.token}`);
        await app.inject(`/recover/${recoveryToken}?token=${recoveryToken}`);
        await call(app, owner, "POST", "/api/v1/auth/logout-all");

        const log = lines.join("");
        expect(log.length).toBeGreaterThan(500);
        const forbidden = [
          ...Object.values(secrets),
          "Marker",
          "pii-example.test",
          "Passw0rd",
          "marker-device",
          ...tokens,
          recovery.url ?? "",
        ].filter(Boolean);
        for (const needle of forbidden) {
          expect(log, `log leaked ${needle.slice(0, 12)}...`).not.toContain(
            needle,
          );
        }
        // Client addresses are opt-in.
        expect(log).not.toContain("remoteAddress");
        expect(log).not.toContain("127.0.0.1");
        // And no argon2 hashes.
        expect(log).not.toContain("$argon2");
      } finally {
        await app.close();
      }
    });
  });
});
