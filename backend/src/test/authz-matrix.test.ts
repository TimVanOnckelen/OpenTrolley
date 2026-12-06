import { randomUUID } from "node:crypto";

import type { Role } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app.js";
import { hashToken } from "../modules/auth/tokens.js";
import { addMember, call, setupOwner, type Actor } from "./actors.js";
import {
  TEST_DATABASE_URL,
  json,
  migrateTestDatabase,
  resetDatabase,
  testConfig,
} from "./helpers.js";

/**
 * Authorization matrix (OT-025). Every route Fastify registers MUST be
 * classified below; adding a route without a classification fails the first
 * test. The expected minimum roles are written out here on purpose (SPEC 5.3):
 * they are an independent oracle for `modules/auth/policy.ts`, not derived
 * from it.
 */
type Policy =
  /** Reachable without credentials. Must be rate limited unless `open`. */
  | { kind: "public"; limited: boolean }
  /** Any signed-in user (self-service, no household role needed). */
  | { kind: "self" }
  /** Household role gate. */
  | { kind: "role"; min: Role }
  /** Authenticated by its own mechanism (WebSocket handshake, metrics token). */
  | { kind: "own"; note: string };

const pub = (limited = true): Policy => ({ kind: "public", limited });
const self: Policy = { kind: "self" };
const role = (min: Role): Policy => ({ kind: "role", min });

const POLICY: Record<string, Policy> = {
  // --- unauthenticated -------------------------------------------------------
  "GET /healthz": pub(false),
  "GET /readyz": pub(false),
  "GET /api/v1/health": pub(false),
  "GET /api/v1/auth/providers": pub(false),
  "GET /api/v1/setup/status": pub(false),
  "POST /api/v1/setup": pub(),
  "POST /api/v1/setup/restore": pub(),
  "POST /api/v1/auth/login": pub(),
  "POST /api/v1/auth/refresh": pub(),
  "POST /api/v1/invitations/preview": pub(),
  "POST /api/v1/invitations/redeem": pub(),
  "POST /api/v1/recovery/redeem": pub(),
  "POST /api/v1/auth/oidc/start": pub(),
  "GET /api/v1/auth/oidc/callback": pub(),
  // --- own authentication ----------------------------------------------------
  "GET /api/v1/ws": { kind: "own", note: "first-message / ticket auth" },
  "GET /metrics": { kind: "own", note: "bearer METRICS_TOKEN" },
  // --- any signed-in user ------------------------------------------------------
  "POST /api/v1/auth/logout": self,
  "POST /api/v1/auth/logout-all": self,
  "GET /api/v1/auth/session": self,
  "GET /api/v1/auth/sessions": self,
  "DELETE /api/v1/auth/sessions/:id": self,
  "POST /api/v1/auth/password": self,
  "POST /api/v1/auth/oidc/link/start": self,
  "GET /api/v1/auth/oidc/identities": self,
  "DELETE /api/v1/auth/oidc/identities/:id": self,
  "GET /api/v1/notifications/preferences": self,
  "PUT /api/v1/notifications/preferences": self,
  "GET /api/v1/push/web/vapid-public-key": self,
  "POST /api/v1/push/web/subscriptions": self,
  "DELETE /api/v1/push/web/subscriptions/:id": self,
  "POST /api/v1/push/expo/registrations": self,
  "DELETE /api/v1/push/expo/registrations/:id": self,
  // --- viewer ------------------------------------------------------------------
  "GET /api/v1/activity": role("viewer"),
  "GET /api/v1/categories": role("viewer"),
  "GET /api/v1/favorites": role("viewer"),
  "POST /api/v1/favorites": role("viewer"),
  "DELETE /api/v1/favorites/:id": role("viewer"),
  "GET /api/v1/lists": role("viewer"),
  "GET /api/v1/lists/:id": role("viewer"),
  "GET /api/v1/lists/:id/category-order": role("viewer"),
  "GET /api/v1/lists/:listId/items": role("viewer"),
  "GET /api/v1/items/:id": role("viewer"),
  "GET /api/v1/suggestions": role("viewer"),
  "GET /api/v1/sync/pull": role("viewer"),
  "GET /api/v1/sync/snapshot": role("viewer"),
  "POST /api/v1/sync/push": role("viewer"),
  "POST /api/v1/members/me/leave": role("viewer"),
  // --- editor ------------------------------------------------------------------
  "POST /api/v1/lists": role("editor"),
  "PATCH /api/v1/lists/:id": role("editor"),
  "DELETE /api/v1/lists/:id": role("editor"),
  "POST /api/v1/lists/:id/move": role("editor"),
  "POST /api/v1/lists/:id/archive": role("editor"),
  "POST /api/v1/lists/:id/unarchive": role("editor"),
  "POST /api/v1/lists/:id/restore": role("editor"),
  "PUT /api/v1/lists/:id/category-order/:categoryId": role("editor"),
  "DELETE /api/v1/lists/:id/category-order/:categoryId": role("editor"),
  "DELETE /api/v1/lists/:id/category-order": role("editor"),
  "POST /api/v1/lists/:listId/items": role("editor"),
  "POST /api/v1/lists/:listId/quick-add": role("editor"),
  "POST /api/v1/lists/:listId/items/clear-completed": role("editor"),
  "PATCH /api/v1/items/:id": role("editor"),
  "DELETE /api/v1/items/:id": role("editor"),
  "POST /api/v1/items/:id/move": role("editor"),
  "POST /api/v1/items/:id/check": role("editor"),
  "POST /api/v1/items/:id/uncheck": role("editor"),
  "POST /api/v1/items/:id/restore": role("editor"),
  // --- admin -------------------------------------------------------------------
  "POST /api/v1/categories": role("admin"),
  "PATCH /api/v1/categories/:id": role("admin"),
  "DELETE /api/v1/categories/:id": role("admin"),
  "POST /api/v1/categories/:id/move": role("admin"),
  "DELETE /api/v1/recents": role("admin"),
  "GET /api/v1/invitations": role("admin"),
  "POST /api/v1/invitations": role("admin"),
  "DELETE /api/v1/invitations/:id": role("admin"),
  "GET /api/v1/recovery-links": role("admin"),
  "DELETE /api/v1/recovery-links/:id": role("admin"),
  "POST /api/v1/members/:userId/recovery-links": role("admin"),
  "GET /api/v1/members": role("admin"),
  "PATCH /api/v1/members/:userId": role("admin"),
  "DELETE /api/v1/members/:userId": role("admin"),
  "POST /api/v1/members/:userId/disable": role("admin"),
  "POST /api/v1/members/:userId/enable": role("admin"),
  "DELETE /api/v1/users/:userId/sessions": role("admin"),
  "GET /api/v1/admin/settings": role("admin"),
  "PUT /api/v1/admin/settings": role("admin"),
  "GET /api/v1/admin/status": role("admin"),
  "POST /api/v1/admin/jobs/:name/run": role("admin"),
  // --- owner -------------------------------------------------------------------
  "POST /api/v1/admin/backup/export": role("owner"),
  "POST /api/v1/members/transfer-ownership": role("owner"),
};

/** Routes whose allowed-role request would change the caller's own access. */
const SELF_DESTRUCTIVE = new Set([
  "POST /api/v1/members/me/leave",
  "POST /api/v1/auth/logout",
  "POST /api/v1/auth/logout-all",
]);

const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };
const ROLES: Role[] = ["viewer", "editor", "admin", "owner"];
const ZERO = "00000000-0000-4000-8000-000000000000";
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

type RouteKey = { method: string; url: string; key: string };

const fill = (url: string, id = ZERO) =>
  url.replace(/:name/g, "nonexistent").replace(/:\w+/g, id);

describe.skipIf(!TEST_DATABASE_URL)(
  "authorization matrix (every registered route)",
  () => {
    let app: FastifyInstance;
    const routes: RouteKey[] = [];
    const actors = {} as Record<Role, Actor>;

    beforeAll(async () => {
      migrateTestDatabase();
      await resetDatabase();
      app = await buildApp({
        config: testConfig({
          METRICS_ENABLED: "true",
          METRICS_TOKEN: "metrics-token-0123456789",
        }),
        logger: false,
        onRoute: ({ method, url }) => {
          if (method === "HEAD" || method === "OPTIONS") return;
          routes.push({ method, url, key: `${method} ${url}` });
        },
      });
      await app.ready();
      actors.owner = await setupOwner(app);
      actors.admin = await addMember(app, actors.owner, "admin");
      actors.editor = await addMember(app, actors.owner, "editor");
      actors.viewer = await addMember(app, actors.owner, "viewer");
    });
    afterAll(async () => {
      await app.close();
    });

    const protectedRoutes = () =>
      routes.filter((r) => {
        const p = POLICY[r.key];
        return p?.kind === "role" || p?.kind === "self";
      });

    it("classifies every registered route (new routes must be added to POLICY)", () => {
      const unclassified = routes
        .filter((r) => !(r.key in POLICY))
        .map((r) => r.key);
      expect(unclassified, "routes missing from POLICY").toEqual([]);
      const known = new Set(routes.map((r) => r.key));
      const stale = Object.keys(POLICY).filter((key) => !known.has(key));
      expect(stale, "POLICY entries without a route").toEqual([]);
    });

    it("rejects every protected route without credentials with 401", async () => {
      for (const route of protectedRoutes()) {
        const response = await app.inject({
          method: route.method as "GET",
          url: fill(route.url),
          payload: MUTATING.has(route.method) ? {} : undefined,
        });
        expect(response.statusCode, route.key).toBe(401);
        expect(json(response).error.code, route.key).toMatch(
          /unauthorized|invalid_session/,
        );
      }
    });

    it("rejects garbage cookies and bearer tokens with 401", async () => {
      for (const route of protectedRoutes()) {
        for (const headers of [
          { cookie: "ot_session=ots_bogus" },
          { authorization: "Bearer ots_bogus" },
          { authorization: "Basic dXNlcjpwYXNz" },
        ]) {
          const response = await app.inject({
            method: route.method as "GET",
            url: fill(route.url),
            headers: { ...headers, "x-csrf-token": "x" },
            payload: MUTATING.has(route.method) ? {} : undefined,
          });
          expect(
            response.statusCode,
            `${route.key} ${JSON.stringify(headers)}`,
          ).toBe(401);
        }
      }
    });

    it("requires the CSRF token for every mutating cookie request, but not for bearer", async () => {
      const owner = actors.owner;
      const mutating = protectedRoutes().filter((r) => MUTATING.has(r.method));
      expect(mutating.length).toBeGreaterThan(30);
      for (const route of mutating) {
        for (const csrf of [undefined, "wrong-token", actors.viewer.csrf]) {
          const response = await app.inject({
            method: route.method as "POST",
            url: fill(route.url),
            headers: {
              cookie: `ot_session=${owner.cookie}`,
              ...(csrf ? { "x-csrf-token": csrf } : {}),
            },
            payload: {},
          });
          expect(response.statusCode, `${route.key} csrf=${csrf}`).toBe(403);
          expect(json(response).error.code).toBe("csrf_invalid");
        }
      }
      // Safe methods never need it.
      const read = await app.inject({
        method: "GET",
        url: "/api/v1/lists",
        headers: { cookie: `ot_session=${owner.cookie}` },
      });
      expect(read.statusCode).toBe(200);
    });

    it("enforces the documented minimum role on every role-gated route", async () => {
      const gated = protectedRoutes().filter(
        (r) => POLICY[r.key]!.kind === "role",
      );
      expect(gated.length).toBeGreaterThan(50);
      for (const route of gated) {
        const min = (POLICY[route.key] as { min: Role }).min;
        for (const r of ROLES) {
          const allowed = RANK[r] >= RANK[min];
          if (allowed && SELF_DESTRUCTIVE.has(route.key)) continue;
          const response = await call(
            app,
            actors[r],
            route.method as "GET",
            fill(route.url),
            MUTATING.has(route.method) ? {} : undefined,
          );
          const label = `${route.key} as ${r} (min ${min}) -> ${response.statusCode}`;
          if (allowed) {
            expect([401, 403], label).not.toContain(response.statusCode);
          } else {
            expect(response.statusCode, label).toBe(403);
            expect(json(response).error.code, label).toBe("insufficient_role");
          }
        }
      }
    });

    it("lets every signed-in role reach self-service routes", async () => {
      for (const route of protectedRoutes().filter(
        (r) => POLICY[r.key]!.kind === "self" && !SELF_DESTRUCTIVE.has(r.key),
      )) {
        for (const r of ROLES) {
          const response = await call(
            app,
            actors[r],
            route.method as "GET",
            fill(route.url),
            MUTATING.has(route.method) ? {} : undefined,
          );
          expect(
            [401, 403],
            `${route.key} as ${r} -> ${response.statusCode}`,
          ).not.toContain(response.statusCode);
        }
      }
    });

    it("keeps public routes limited to the explicit allowlist", () => {
      const open = routes
        .filter((r) => POLICY[r.key]?.kind === "public")
        .map((r) => r.key)
        .sort();
      expect(open).toEqual(
        [
          "GET /healthz",
          "GET /readyz",
          "GET /api/v1/health",
          "GET /api/v1/auth/providers",
          "GET /api/v1/setup/status",
          "POST /api/v1/setup",
          "POST /api/v1/setup/restore",
          "POST /api/v1/auth/login",
          "POST /api/v1/auth/refresh",
          "POST /api/v1/invitations/preview",
          "POST /api/v1/invitations/redeem",
          "POST /api/v1/recovery/redeem",
          "POST /api/v1/auth/oidc/start",
          "GET /api/v1/auth/oidc/callback",
        ].sort(),
      );
    });

    it("protects metrics and the WebSocket handshake by their own mechanisms", async () => {
      expect((await app.inject("/metrics")).statusCode).toBe(401);
      expect(
        (
          await app.inject({
            url: "/metrics",
            headers: { authorization: "Bearer wrong-token-0123456789" },
          })
        ).statusCode,
      ).toBe(401);
      // A plain HTTP GET (no upgrade) never yields a socket or data.
      const ws = await app.inject("/api/v1/ws");
      expect(ws.statusCode).toBeGreaterThanOrEqual(400);
    });

    describe("cross-household identifiers", () => {
      it("answer 404 for every parameterised route", async () => {
        const prisma = app.prisma;
        const household = await prisma.household.create({
          data: { name: "Foreign" },
        });
        const user = await prisma.user.create({
          data: { email: "foreign@example.com", displayName: "Foreign" },
        });
        await prisma.membership.create({
          data: { householdId: household.id, userId: user.id, role: "viewer" },
        });
        const session = await prisma.session.create({
          data: {
            userId: user.id,
            kind: "web",
            tokenHash: hashToken("foreign-session"),
            expiresAt: new Date(Date.now() + 3_600_000),
          },
        });
        const list = await prisma.shoppingList.create({
          data: {
            householdId: household.id,
            name: "Foreign list",
            rank: "a0",
            serverSeq: 1n,
          },
        });
        const item = await prisma.shoppingItem.create({
          data: {
            householdId: household.id,
            listId: list.id,
            name: "Foreign item",
            rank: "a0",
            serverSeq: 1n,
          },
        });
        const category = await prisma.category.create({
          data: {
            householdId: household.id,
            label: "Foreign",
            iconKey: "other",
            rank: "a0",
            serverSeq: 1n,
          },
        });
        const favorite = await prisma.favorite.create({
          data: {
            householdId: household.id,
            userId: user.id,
            key: "n:foreign",
            name: "Foreign",
          },
        });
        const invitation = await prisma.invitation.create({
          data: {
            householdId: household.id,
            tokenHash: hashToken("foreign-invite"),
            role: "viewer",
            maxUses: 1,
            expiresAt: new Date(Date.now() + 3_600_000),
          },
        });
        const grant = await prisma.recoveryGrant.create({
          data: {
            householdId: household.id,
            userId: user.id,
            tokenHash: hashToken("foreign-recovery"),
            expiresAt: new Date(Date.now() + 3_600_000),
          },
        });
        const identity = await prisma.externalIdentity.create({
          data: {
            userId: user.id,
            issuer: "https://idp.example",
            subject: "x",
          },
        });
        const webPush = await prisma.webPushSubscription.create({
          data: {
            userId: user.id,
            sessionId: session.id,
            endpoint: "https://push.example/foreign",
            p256dh: "k",
            auth: "a",
          },
        });
        const expo = await prisma.expoPushRegistration.create({
          data: {
            userId: user.id,
            sessionId: session.id,
            deviceId: "d",
            token: "ExponentPushToken[foreign]",
          },
        });
        const myList = json(
          await call(app, actors.owner, "POST", "/api/v1/lists", {
            name: "Mine",
          }),
        ) as { id: string };

        const foreignId = (key: string): string | undefined => {
          const url = key.slice(key.indexOf(" ") + 1);
          if (url.includes("/category-order/:categoryId")) return list.id;
          if (url.startsWith("/api/v1/lists/")) return list.id;
          if (url.startsWith("/api/v1/items/")) return item.id;
          if (url.startsWith("/api/v1/categories/")) return category.id;
          if (url.startsWith("/api/v1/favorites/")) return favorite.id;
          if (url.startsWith("/api/v1/invitations/")) return invitation.id;
          if (url.startsWith("/api/v1/recovery-links/")) return grant.id;
          if (url.startsWith("/api/v1/members/")) return user.id;
          if (url.startsWith("/api/v1/users/")) return user.id;
          if (url.startsWith("/api/v1/auth/sessions/")) return session.id;
          if (url.startsWith("/api/v1/auth/oidc/identities/"))
            return identity.id;
          if (url.startsWith("/api/v1/push/web/")) return webPush.id;
          if (url.startsWith("/api/v1/push/expo/")) return expo.id;
          return undefined;
        };
        const bodies: Record<string, unknown> = {
          "PATCH /api/v1/lists/:id": { name: "x" },
          "PATCH /api/v1/items/:id": { name: "x" },
          "PATCH /api/v1/categories/:id": { hidden: true },
          "PATCH /api/v1/members/:userId": { role: "editor" },
          "POST /api/v1/lists/:id/move": { afterId: myList.id },
          "POST /api/v1/items/:id/move": { afterId: myList.id },
          "POST /api/v1/categories/:id/move": { afterId: category.id },
          "POST /api/v1/lists/:listId/items": { name: "x" },
          "POST /api/v1/lists/:listId/quick-add": { text: "milk" },
          "PUT /api/v1/lists/:id/category-order/:categoryId": {},
          "POST /api/v1/members/:userId/recovery-links": {},
        };
        const checked: string[] = [];
        for (const route of routes) {
          if (!route.url.includes(":")) continue;
          if (route.url.includes(":name")) continue; // job names, not tenant data
          const id = foreignId(route.key);
          expect(id, `no foreign fixture for ${route.key}`).toBeDefined();
          const response = await call(
            app,
            actors.owner,
            route.method as "GET",
            fill(route.url, id),
            bodies[route.key] ?? (MUTATING.has(route.method) ? {} : undefined),
          );
          // Personal-favorite delete is an idempotent no-op scoped to the
          // caller (204); the row check below proves nothing foreign changed.
          const expected =
            route.key === "DELETE /api/v1/favorites/:id" ? 204 : 404;
          expect(response.statusCode, `${route.key} -> ${response.body}`).toBe(
            expected,
          );
          checked.push(route.key);
        }
        expect(checked.length).toBeGreaterThan(30);

        // Own list, foreign category (and the reverse) is also a 404.
        const ownList = await call(
          app,
          actors.owner,
          "PUT",
          `/api/v1/lists/${myList.id}/category-order/${category.id}`,
          {},
        );
        expect(ownList.statusCode).toBe(404);

        // Nothing of the foreign household was changed or leaked.
        expect(
          await prisma.favorite.count({ where: { id: favorite.id } }),
        ).toBe(1);
        expect(
          await prisma.webPushSubscription.count({ where: { id: webPush.id } }),
        ).toBe(1);
        expect(
          await prisma.expoPushRegistration.count({ where: { id: expo.id } }),
        ).toBe(1);
        expect(
          await prisma.externalIdentity.count({ where: { id: identity.id } }),
        ).toBe(1);
        expect(
          await prisma.category.count({
            where: { id: category.id, deletedAt: null, hidden: false },
          }),
        ).toBe(1);
        expect(
          await prisma.shoppingList.count({
            where: {
              id: list.id,
              deletedAt: null,
              archivedAt: null,
              name: "Foreign list",
            },
          }),
        ).toBe(1);
        expect(
          await prisma.shoppingItem.count({
            where: { id: item.id, deletedAt: null, checkedAt: null },
          }),
        ).toBe(1);
        expect(
          await prisma.session.count({
            where: { id: session.id, revokedAt: null },
          }),
        ).toBe(1);
        const lists = json(
          await call(app, actors.owner, "GET", "/api/v1/lists"),
        );
        expect(JSON.stringify(lists)).not.toContain("Foreign");
        const pulled = await call(
          app,
          actors.owner,
          "GET",
          "/api/v1/sync/pull",
        );
        expect(pulled.body).not.toContain("Foreign");
        const snapshot = await call(
          app,
          actors.owner,
          "GET",
          "/api/v1/sync/snapshot",
        );
        expect(snapshot.body).not.toContain("Foreign");
        expect(randomUUID()).toBeTruthy();
      });
    });
  },
);
