import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { hashToken } from "../modules/auth/tokens.js";
import {
  type Actor,
  addMember,
  call,
  createInvite,
  loginAs,
  setupOwner,
} from "./actors.js";
import {
  GOOD_PASSWORD,
  TEST_DATABASE_URL,
  createTestApp,
  json,
  migrateTestDatabase,
  resetDatabase,
} from "./helpers.js";

const NEW_PASSWORD = "a brand new passphrase 42";

describe.skipIf(!TEST_DATABASE_URL)(
  "invitations, members, recovery (integration, PostgreSQL)",
  () => {
    let app: FastifyInstance;
    let logs = "";

    beforeAll(async () => {
      migrateTestDatabase();
      const stream = new Writable({
        write(chunk, _enc, done) {
          logs += String(chunk);
          done();
        },
      });
      app = await createTestApp({}, stream);
    });
    afterAll(async () => {
      await app.close();
    });
    beforeEach(async () => {
      await resetDatabase();
      logs = "";
    });

    async function household() {
      const owner = await setupOwner(app);
      const admin = await addMember(app, owner, "admin");
      const editor = await addMember(app, owner, "editor");
      const viewer = await addMember(app, owner, "viewer");
      return { owner, admin, editor, viewer };
    }

    async function seedOtherHousehold() {
      const h = await app.prisma.household.create({ data: { name: "Other" } });
      const user = await app.prisma.user.create({
        data: { email: "other@example.com", displayName: "Other" },
      });
      await app.prisma.membership.create({
        data: { householdId: h.id, userId: user.id, role: "viewer" },
      });
      const invitation = await app.prisma.invitation.create({
        data: {
          householdId: h.id,
          tokenHash: hashToken("other-invite-token"),
          role: "viewer",
          maxUses: 5,
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      });
      const grant = await app.prisma.recoveryGrant.create({
        data: {
          householdId: h.id,
          userId: user.id,
          tokenHash: hashToken("other-recovery-token"),
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      });
      return { household: h, user, invitation, grant };
    }

    describe("authorization matrix", () => {
      const rand = () => randomUUID();
      type Endpoint = {
        name: string;
        min: "admin" | "owner";
        run: (a: Actor | null) => ReturnType<typeof call>;
      };
      const endpoints = (): Endpoint[] => [
        {
          name: "GET members",
          min: "admin",
          run: (a) => call(app, a, "GET", "/api/v1/members"),
        },
        {
          name: "PATCH member role",
          min: "admin",
          run: (a) =>
            call(app, a, "PATCH", `/api/v1/members/${rand()}`, {
              role: "viewer",
            }),
        },
        {
          name: "DELETE member",
          min: "admin",
          run: (a) => call(app, a, "DELETE", `/api/v1/members/${rand()}`),
        },
        {
          name: "disable member",
          min: "admin",
          run: (a) => call(app, a, "POST", `/api/v1/members/${rand()}/disable`),
        },
        {
          name: "enable member",
          min: "admin",
          run: (a) => call(app, a, "POST", `/api/v1/members/${rand()}/enable`),
        },
        {
          name: "create recovery link",
          min: "admin",
          run: (a) =>
            call(
              app,
              a,
              "POST",
              `/api/v1/members/${rand()}/recovery-links`,
              {},
            ),
        },
        {
          name: "list recovery links",
          min: "admin",
          run: (a) => call(app, a, "GET", "/api/v1/recovery-links"),
        },
        {
          name: "revoke recovery link",
          min: "admin",
          run: (a) =>
            call(app, a, "DELETE", `/api/v1/recovery-links/${rand()}`),
        },
        {
          name: "create invitation",
          min: "admin",
          run: (a) =>
            call(app, a, "POST", "/api/v1/invitations", { role: "viewer" }),
        },
        {
          name: "list invitations",
          min: "admin",
          run: (a) => call(app, a, "GET", "/api/v1/invitations"),
        },
        {
          name: "revoke invitation",
          min: "admin",
          run: (a) => call(app, a, "DELETE", `/api/v1/invitations/${rand()}`),
        },
        {
          name: "revoke user sessions",
          min: "admin",
          run: (a) =>
            call(app, a, "DELETE", `/api/v1/users/${rand()}/sessions`),
        },
        {
          name: "transfer ownership",
          min: "owner",
          run: (a) =>
            call(app, a, "POST", "/api/v1/members/transfer-ownership", {
              userId: rand(),
            }),
        },
      ];
      const order = ["viewer", "editor", "admin", "owner"] as const;

      it("allows exactly the roles the policy names, for every role", async () => {
        const actors = await household();
        for (const endpoint of endpoints()) {
          const unauth = await endpoint.run(null);
          expect(unauth.statusCode, `${endpoint.name} unauthenticated`).toBe(
            401,
          );
          for (const role of order) {
            const response = await endpoint.run(actors[role]);
            const allowed = order.indexOf(role) >= order.indexOf(endpoint.min);
            if (allowed) {
              expect(
                [401, 403].includes(response.statusCode),
                `${endpoint.name} as ${role}: ${response.statusCode} ${response.body}`,
              ).toBe(false);
            } else {
              expect(response.statusCode, `${endpoint.name} as ${role}`).toBe(
                403,
              );
              expect(json(response).error.code).toBe("insufficient_role");
            }
          }
        }
      });

      it("rejects cookie mutations without a CSRF token", async () => {
        const { owner } = await household();
        const response = await app.inject({
          method: "POST",
          url: "/api/v1/invitations",
          payload: { role: "viewer" },
          headers: { cookie: `ot_session=${owner.cookie}` },
        });
        expect(response.statusCode).toBe(403);
        expect(json(response).error.code).toBe("csrf_invalid");
      });

      it("keeps viewers and editors from every management mutation", async () => {
        const { viewer, editor, admin } = await household();
        for (const actor of [viewer, editor]) {
          const created = await call(
            app,
            actor,
            "POST",
            "/api/v1/invitations",
            { role: "viewer" },
          );
          expect(created.statusCode).toBe(403);
          const disabled = await call(
            app,
            actor,
            "POST",
            `/api/v1/members/${admin.id}/disable`,
          );
          expect(disabled.statusCode).toBe(403);
        }
        // ...and the targets are untouched.
        const row = await app.prisma.user.findUniqueOrThrow({
          where: { id: admin.id },
        });
        expect(row.disabledAt).toBeNull();
      });
    });

    describe("cross-household identifiers", () => {
      it("never lets one household touch another's members, invitations or recovery links", async () => {
        const { owner } = await household();
        const other = await seedOtherHousehold();
        const targets: [string, string, unknown?][] = [
          ["PATCH", `/api/v1/members/${other.user.id}`, { role: "editor" }],
          ["DELETE", `/api/v1/members/${other.user.id}`],
          ["POST", `/api/v1/members/${other.user.id}/disable`],
          ["POST", `/api/v1/members/${other.user.id}/enable`],
          ["POST", `/api/v1/members/${other.user.id}/recovery-links`, {}],
          [
            "POST",
            "/api/v1/members/transfer-ownership",
            { userId: other.user.id },
          ],
          ["DELETE", `/api/v1/users/${other.user.id}/sessions`],
          ["DELETE", `/api/v1/invitations/${other.invitation.id}`],
          ["DELETE", `/api/v1/recovery-links/${other.grant.id}`],
        ];
        for (const [method, url, body] of targets) {
          const response = await call(app, owner, method as "GET", url, body);
          expect(response.statusCode, `${method} ${url}`).toBe(404);
        }
        const invitation = await app.prisma.invitation.findUniqueOrThrow({
          where: { id: other.invitation.id },
        });
        expect(invitation.revokedAt).toBeNull();
        const grant = await app.prisma.recoveryGrant.findUniqueOrThrow({
          where: { id: other.grant.id },
        });
        expect(grant.revokedAt).toBeNull();
        const member = await app.prisma.membership.findFirstOrThrow({
          where: { userId: other.user.id },
        });
        expect(member.role).toBe("viewer");

        const members = json(
          await call(app, owner, "GET", "/api/v1/members"),
        ).members;
        expect(members.map((m: { userId: string }) => m.userId)).not.toContain(
          other.user.id,
        );
        expect(
          json(await call(app, owner, "GET", "/api/v1/invitations"))
            .invitations,
        ).toHaveLength(3);
        expect(
          json(await call(app, owner, "GET", "/api/v1/recovery-links"))
            .recoveryLinks,
        ).toHaveLength(0);
      });
    });

    describe("invitations", () => {
      it("creates, lists and hides the token at rest", async () => {
        const { owner } = await household();
        const created = await createInvite(app, owner, {
          role: "editor",
          maxUses: 3,
          expiresInHours: 2,
          label: "family",
        });
        expect(created.token).toMatch(/^oti_/);
        expect(created.url).toMatch(new RegExp(`/invite/${created.token}$`));
        expect(created.qrPayload).toContain(`token=${created.token}`);
        expect(created.qrPayload).not.toContain("password");
        const rows = await app.prisma.invitation.findMany();
        expect(JSON.stringify(rows)).not.toContain(created.token);
        const list = json(
          await call(app, owner, "GET", "/api/v1/invitations"),
        ).invitations;
        const entry = list.find(
          (i: { id: string }) => i.id === created.invitation.id,
        );
        expect(entry).toMatchObject({
          role: "editor",
          maxUses: 3,
          useCount: 0,
          status: "active",
          label: "family",
        });
        expect(JSON.stringify(list)).not.toContain(created.token);
      });

      it("limits which roles each inviter can grant and never grants owner", async () => {
        const { owner, admin } = await household();
        const asAdmin = await call(app, admin, "POST", "/api/v1/invitations", {
          role: "admin",
        });
        expect(asAdmin.statusCode).toBe(403);
        expect(json(asAdmin).error.code).toBe("role_not_grantable");
        expect(
          (
            await call(app, admin, "POST", "/api/v1/invitations", {
              role: "editor",
            })
          ).statusCode,
        ).toBe(201);
        expect(
          (
            await call(app, owner, "POST", "/api/v1/invitations", {
              role: "admin",
            })
          ).statusCode,
        ).toBe(201);
        const asOwner = await call(app, owner, "POST", "/api/v1/invitations", {
          role: "owner",
        });
        expect(asOwner.statusCode).toBe(400);
      });

      const redeem = (
        token: string,
        email: string,
        extra: Record<string, unknown> = {},
      ) =>
        app.inject({
          method: "POST",
          url: "/api/v1/invitations/redeem",
          payload: {
            token,
            email,
            password: GOOD_PASSWORD,
            displayName: "New Person",
            ...extra,
          },
        });

      it("previews and redeems into a membership with the granted role", async () => {
        const { owner } = await household();
        const { token } = await createInvite(app, owner, { role: "editor" });
        const preview = await app.inject({
          method: "POST",
          url: "/api/v1/invitations/preview",
          payload: { token },
        });
        expect(preview.statusCode).toBe(200);
        expect(json(preview)).toMatchObject({
          role: "editor",
          householdName: "The Household",
          localLoginEnabled: true,
          oidcEnabled: false,
        });
        const response = await redeem(token, "New@Example.com");
        expect(response.statusCode).toBe(201);
        expect(json(response).user).toMatchObject({
          email: "new@example.com",
          role: "editor",
        });
        expect(json(response).csrfToken).toBeTruthy();
        const login = await loginAs(app, "new@example.com");
        expect(login.role).toBe("editor");
      });

      it("rejects reuse of a single-use invitation", async () => {
        const { owner } = await household();
        const { token, invitation } = await createInvite(app, owner);
        expect((await redeem(token, "one@example.com")).statusCode).toBe(201);
        const second = await redeem(token, "two@example.com");
        expect(second.statusCode).toBe(404);
        expect(json(second).error.code).toBe("invitation_invalid");
        const list = json(
          await call(app, owner, "GET", "/api/v1/invitations"),
        ).invitations;
        expect(
          list.find((i: { id: string }) => i.id === invitation.id).status,
        ).toBe("exhausted");
        expect(
          await app.prisma.user.count({ where: { email: "two@example.com" } }),
        ).toBe(0);
      });

      it("supports multi-use up to maxUses", async () => {
        const { owner } = await household();
        const { token } = await createInvite(app, owner, {
          role: "viewer",
          maxUses: 2,
        });
        expect((await redeem(token, "a1@example.com")).statusCode).toBe(201);
        expect((await redeem(token, "a2@example.com")).statusCode).toBe(201);
        expect((await redeem(token, "a3@example.com")).statusCode).toBe(404);
      });

      it("rejects expired and revoked invitations (preview and redeem)", async () => {
        const { owner } = await household();
        const expired = await createInvite(app, owner);
        await app.prisma.invitation.update({
          where: { id: expired.invitation.id },
          data: { expiresAt: new Date(Date.now() - 1000) },
        });
        const revoked = await createInvite(app, owner);
        expect(
          (
            await call(
              app,
              owner,
              "DELETE",
              `/api/v1/invitations/${revoked.invitation.id}`,
            )
          ).statusCode,
        ).toBe(204);
        // revoking again is idempotent
        expect(
          (
            await call(
              app,
              owner,
              "DELETE",
              `/api/v1/invitations/${revoked.invitation.id}`,
            )
          ).statusCode,
        ).toBe(204);
        for (const { token } of [expired, revoked]) {
          const preview = await app.inject({
            method: "POST",
            url: "/api/v1/invitations/preview",
            payload: { token },
          });
          expect(preview.statusCode).toBe(404);
          const response = await redeem(token, "late@example.com");
          expect(response.statusCode).toBe(404);
          expect(json(response).error.code).toBe("invitation_invalid");
        }
        const list = json(
          await call(app, owner, "GET", "/api/v1/invitations"),
        ).invitations;
        expect(list.map((i: { status: string }) => i.status)).toEqual(
          expect.arrayContaining(["expired", "revoked"]),
        );
        expect(
          (await redeem("totally-unknown-token", "x@example.com")).statusCode,
        ).toBe(404);
      });

      it("consumes a single-use invitation exactly once under concurrency", async () => {
        const { owner } = await household();
        const { token, invitation } = await createInvite(app, owner);
        const results = await Promise.all(
          Array.from({ length: 6 }, (_, i) =>
            redeem(token, `race${i}@example.com`),
          ),
        );
        expect(results.filter((r) => r.statusCode === 201)).toHaveLength(1);
        expect(results.filter((r) => r.statusCode === 404)).toHaveLength(5);
        const row = await app.prisma.invitation.findUniqueOrThrow({
          where: { id: invitation.id },
        });
        expect(row.useCount).toBe(1);
        expect(
          await app.prisma.user.count({
            where: { email: { startsWith: "race" } },
          }),
        ).toBe(1);
      });

      it("revocation racing redemption never yields more accounts than uses", async () => {
        const { owner } = await household();
        const { token, invitation } = await createInvite(app, owner, {
          role: "viewer",
          maxUses: 20,
        });
        const [revoke, ...redeems] = await Promise.all([
          call(app, owner, "DELETE", `/api/v1/invitations/${invitation.id}`),
          ...Array.from({ length: 5 }, (_, i) =>
            redeem(token, `rev${i}@example.com`),
          ),
        ]);
        expect(revoke.statusCode).toBe(204);
        const row = await app.prisma.invitation.findUniqueOrThrow({
          where: { id: invitation.id },
        });
        expect(redeems.filter((r) => r.statusCode === 201)).toHaveLength(
          row.useCount,
        );
        expect((await redeem(token, "after@example.com")).statusCode).toBe(404);
      });

      it("keeps a failed redemption (taken email, weak password) from consuming a use", async () => {
        const { owner } = await household();
        const { token, invitation } = await createInvite(app, owner);
        const taken = await redeem(token, "owner@example.com");
        expect(taken.statusCode).toBe(409);
        expect(json(taken).error.code).toBe("email_taken");
        const weak = await redeem(token, "weak@example.com", {
          password: "short",
        });
        expect(weak.statusCode).toBe(400);
        const row = await app.prisma.invitation.findUniqueOrThrow({
          where: { id: invitation.id },
        });
        expect(row.useCount).toBe(0);
        expect((await redeem(token, "fine@example.com")).statusCode).toBe(201);
      });
    });

    describe("membership lifecycle", () => {
      it("lists members for owner/admin with status and role", async () => {
        const { owner } = await household();
        const members = json(
          await call(app, owner, "GET", "/api/v1/members"),
        ).members;
        expect(members.map((m: { role: string }) => m.role).sort()).toEqual([
          "admin",
          "editor",
          "owner",
          "viewer",
        ]);
        expect(JSON.stringify(members)).not.toMatch(/passwordHash|argon2/);
      });

      it("changes roles within policy", async () => {
        const { owner, admin, editor, viewer } = await household();
        expect(
          (
            await call(app, owner, "PATCH", `/api/v1/members/${editor.id}`, {
              role: "admin",
            })
          ).statusCode,
        ).toBe(204);
        // admin may promote viewer to editor but not to admin, and cannot touch admins/owners
        expect(
          (
            await call(app, admin, "PATCH", `/api/v1/members/${viewer.id}`, {
              role: "editor",
            })
          ).statusCode,
        ).toBe(204);
        const toAdmin = await call(
          app,
          admin,
          "PATCH",
          `/api/v1/members/${viewer.id}`,
          { role: "admin" },
        );
        expect(toAdmin.statusCode).toBe(403);
        expect(json(toAdmin).error.code).toBe("role_not_grantable");
        expect(
          (
            await call(app, admin, "PATCH", `/api/v1/members/${editor.id}`, {
              role: "viewer",
            })
          ).statusCode,
        ).toBe(403);
        const onOwner = await call(
          app,
          admin,
          "PATCH",
          `/api/v1/members/${owner.id}`,
          { role: "viewer" },
        );
        expect(json(onOwner).error.code).toBe("owner_protected");
        // owner role can only move via transfer; not via PATCH; not for self
        expect(
          (
            await call(app, owner, "PATCH", `/api/v1/members/${editor.id}`, {
              role: "owner",
            })
          ).statusCode,
        ).toBe(400);
        const self = await call(
          app,
          owner,
          "PATCH",
          `/api/v1/members/${owner.id}`,
          { role: "admin" },
        );
        expect(self.statusCode).toBe(403);
        expect(
          (
            await app.prisma.membership.findFirstOrThrow({
              where: { userId: owner.id },
            })
          ).role,
        ).toBe("owner");
      });

      it("disabling revokes sessions, blocks sign-in and keeps the user row", async () => {
        const { owner, editor } = await household();
        expect(
          (await call(app, editor, "GET", "/api/v1/auth/session")).statusCode,
        ).toBe(200);
        expect(
          (
            await call(
              app,
              owner,
              "POST",
              `/api/v1/members/${editor.id}/disable`,
            )
          ).statusCode,
        ).toBe(204);
        const stale = await call(app, editor, "GET", "/api/v1/auth/session");
        expect(stale.statusCode).toBe(401);
        const login = await app.inject({
          method: "POST",
          url: "/api/v1/auth/login",
          payload: { email: editor.email, password: GOOD_PASSWORD },
        });
        expect(login.statusCode).toBe(401);
        const sessions = await app.prisma.session.findMany({
          where: { userId: editor.id },
        });
        expect(
          sessions.every(
            (s) => s.revokedAt && s.revokedReason === "account_disabled",
          ),
        ).toBe(true);
        const status = json(
          await call(app, owner, "GET", "/api/v1/members"),
        ).members.find((m: { userId: string }) => m.userId === editor.id);
        expect(status.status).toBe("disabled");
        expect(
          (
            await call(
              app,
              owner,
              "POST",
              `/api/v1/members/${editor.id}/enable`,
            )
          ).statusCode,
        ).toBe(204);
        expect((await loginAs(app, editor.email)).role).toBe("editor");
      });

      it("protects admins, owners and self from disable/remove", async () => {
        const { owner, admin, editor } = await household();
        for (const url of [
          `/api/v1/members/${owner.id}/disable`,
          `/api/v1/members/${admin.id}/disable`,
        ]) {
          expect((await call(app, admin, "POST", url)).statusCode).toBe(403);
        }
        const ownerSelf = await call(
          app,
          owner,
          "POST",
          `/api/v1/members/${owner.id}/disable`,
        );
        expect(ownerSelf.statusCode).toBe(403);
        expect(json(ownerSelf).error.code).toBe("owner_protected");
        expect(
          (await call(app, owner, "DELETE", `/api/v1/members/${owner.id}`))
            .statusCode,
        ).toBe(403);
        expect(
          (await call(app, admin, "DELETE", `/api/v1/members/${admin.id}`))
            .statusCode,
        ).toBe(403);
        expect(
          (await call(app, admin, "DELETE", `/api/v1/members/${editor.id}`))
            .statusCode,
        ).toBe(204);
      });

      it("removal ends access but preserves attribution and frees the email", async () => {
        const { owner, viewer } = await household();
        expect(
          (await call(app, owner, "DELETE", `/api/v1/members/${viewer.id}`))
            .statusCode,
        ).toBe(204);
        expect(
          (await call(app, viewer, "GET", "/api/v1/auth/session")).statusCode,
        ).toBe(401);
        const user = await app.prisma.user.findUniqueOrThrow({
          where: { id: viewer.id },
        });
        expect(user.displayName).toBe("Test viewer");
        expect(user.disabledAt).not.toBeNull();
        expect(user.passwordHash).toBeNull();
        expect(
          await app.prisma.membership.count({ where: { userId: viewer.id } }),
        ).toBe(0);
        // the same email can be invited again as a fresh account
        const again = await addMember(app, owner, "viewer");
        expect(again.id).not.toBe(viewer.id);
      });

      it("lets non-owners leave but not the final owner", async () => {
        const { owner, editor } = await household();
        const stuck = await call(
          app,
          owner,
          "POST",
          "/api/v1/members/me/leave",
        );
        expect(stuck.statusCode).toBe(409);
        expect(json(stuck).error.code).toBe("final_owner");
        expect(
          (await call(app, editor, "POST", "/api/v1/members/me/leave"))
            .statusCode,
        ).toBe(204);
        expect(
          (await call(app, editor, "GET", "/api/v1/auth/session")).statusCode,
        ).toBe(401);
      });

      it("transfers ownership and demotes the previous owner", async () => {
        const { owner, admin, viewer } = await household();
        expect(
          (
            await call(
              app,
              admin,
              "POST",
              "/api/v1/members/transfer-ownership",
              { userId: viewer.id },
            )
          ).statusCode,
        ).toBe(403);
        expect(
          (
            await call(
              app,
              owner,
              "POST",
              "/api/v1/members/transfer-ownership",
              { userId: owner.id },
            )
          ).statusCode,
        ).toBe(400);
        expect(
          (
            await call(
              app,
              owner,
              "POST",
              "/api/v1/members/transfer-ownership",
              { userId: admin.id, demoteTo: "editor" },
            )
          ).statusCode,
        ).toBe(204);
        const roles = Object.fromEntries(
          (await app.prisma.membership.findMany()).map((m) => [
            m.userId,
            m.role,
          ]),
        );
        expect(roles[admin.id]).toBe("owner");
        expect(roles[owner.id]).toBe("editor");
        // the old owner no longer has owner powers; the new owner does
        expect(
          (await call(app, owner, "GET", "/api/v1/members")).statusCode,
        ).toBe(403);
        expect(
          (await call(app, admin, "GET", "/api/v1/members")).statusCode,
        ).toBe(200);
        // the final-owner safeguard now applies to the new owner
        expect(
          (await call(app, admin, "POST", "/api/v1/members/me/leave"))
            .statusCode,
        ).toBe(409);
      });

      it("never ends up ownerless or with two owners under concurrent transfers", async () => {
        const { owner, admin, editor } = await household();
        const results = await Promise.all([
          call(app, owner, "POST", "/api/v1/members/transfer-ownership", {
            userId: admin.id,
          }),
          call(app, owner, "POST", "/api/v1/members/transfer-ownership", {
            userId: editor.id,
          }),
        ]);
        expect(results.map((r) => r.statusCode).sort()).toEqual([204, 409]);
        expect(
          await app.prisma.membership.count({ where: { role: "owner" } }),
        ).toBe(1);
      });

      it("refuses to hand ownership to a disabled member", async () => {
        const { owner, editor } = await household();
        await call(app, owner, "POST", `/api/v1/members/${editor.id}/disable`);
        const response = await call(
          app,
          owner,
          "POST",
          "/api/v1/members/transfer-ownership",
          { userId: editor.id },
        );
        expect(response.statusCode).toBe(409);
        expect(json(response).error.code).toBe("member_disabled");
      });
    });

    describe("password change", () => {
      it("requires the current password and revokes other sessions only", async () => {
        const { editor } = await household();
        const other = await loginAs(app, editor.email);
        const wrong = await call(app, editor, "POST", "/api/v1/auth/password", {
          currentPassword: "nope nope nope",
          newPassword: NEW_PASSWORD,
        });
        expect(wrong.statusCode).toBe(403);
        expect(json(wrong).error.code).toBe("invalid_current_password");
        expect(
          (await call(app, other, "GET", "/api/v1/auth/session")).statusCode,
        ).toBe(200);
        const ok = await call(app, editor, "POST", "/api/v1/auth/password", {
          currentPassword: GOOD_PASSWORD,
          newPassword: NEW_PASSWORD,
        });
        expect(ok.statusCode).toBe(204);
        expect(
          (await call(app, editor, "GET", "/api/v1/auth/session")).statusCode,
        ).toBe(200);
        expect(
          (await call(app, other, "GET", "/api/v1/auth/session")).statusCode,
        ).toBe(401);
        expect((await loginAs(app, editor.email, NEW_PASSWORD)).role).toBe(
          "editor",
        );
        const weak = await call(app, editor, "POST", "/api/v1/auth/password", {
          currentPassword: NEW_PASSWORD,
          newPassword: "short",
        });
        expect(weak.statusCode).toBe(400);
      });
    });

    describe("recovery links", () => {
      const recover = (token: string, password = NEW_PASSWORD) =>
        app.inject({
          method: "POST",
          url: "/api/v1/recovery/redeem",
          payload: { token, password },
        });
      const issue = async (
        by: Actor,
        target: Actor,
        body: Record<string, unknown> = {},
      ) => {
        const response = await call(
          app,
          by,
          "POST",
          `/api/v1/members/${target.id}/recovery-links`,
          body,
        );
        expect(response.statusCode).toBe(201);
        return json(response) as {
          token: string;
          url: string;
          recoveryLink: { id: string; status: string };
        };
      };

      it("is single use, resets the password and revokes every session", async () => {
        const { admin, editor } = await household();
        const second = await loginAs(app, editor.email);
        const link = await issue(admin, editor);
        expect(link.token).toMatch(/^otx_/);
        expect(link.url).toMatch(new RegExp(`/recover/${link.token}$`));
        expect(
          JSON.stringify(await app.prisma.recoveryGrant.findMany()),
        ).not.toContain(link.token);

        const done = await recover(link.token);
        expect(done.statusCode).toBe(204);
        for (const actor of [editor, second]) {
          expect(
            (await call(app, actor, "GET", "/api/v1/auth/session")).statusCode,
          ).toBe(401);
        }
        const oldLogin = await app.inject({
          method: "POST",
          url: "/api/v1/auth/login",
          payload: { email: editor.email, password: GOOD_PASSWORD },
        });
        expect(oldLogin.statusCode).toBe(401);
        expect((await loginAs(app, editor.email, NEW_PASSWORD)).role).toBe(
          "editor",
        );

        const again = await recover(link.token, "another passphrase 99");
        expect(again.statusCode).toBe(404);
        expect(json(again).error.code).toBe("recovery_invalid");
        const listed = json(
          await call(app, admin, "GET", "/api/v1/recovery-links"),
        ).recoveryLinks;
        expect(listed[0]).toMatchObject({ status: "used", userId: editor.id });
      });

      it("honours expiry, revocation and supersession", async () => {
        const { owner, editor } = await household();
        const expired = await issue(owner, editor, { expiresInHours: 1 });
        await app.prisma.recoveryGrant.update({
          where: { id: expired.recoveryLink.id },
          data: { expiresAt: new Date(Date.now() - 1000) },
        });
        expect((await recover(expired.token)).statusCode).toBe(404);

        const revoked = await issue(owner, editor);
        expect(
          (
            await call(
              app,
              owner,
              "DELETE",
              `/api/v1/recovery-links/${revoked.recoveryLink.id}`,
            )
          ).statusCode,
        ).toBe(204);
        expect((await recover(revoked.token)).statusCode).toBe(404);

        const first = await issue(owner, editor);
        const latest = await issue(owner, editor);
        expect((await recover(first.token)).statusCode).toBe(404);
        expect((await recover(latest.token)).statusCode).toBe(204);
        expect((await recover("otx_unknown-token-value")).statusCode).toBe(404);
      });

      it("does not burn the link on a rejected password and is race-safe", async () => {
        const { owner, editor } = await household();
        const link = await issue(owner, editor);
        const weak = await recover(link.token, "short");
        expect(weak.statusCode).toBe(400);
        const results = await Promise.all(
          Array.from({ length: 4 }, (_, i) =>
            recover(link.token, `${NEW_PASSWORD} ${i}`),
          ),
        );
        expect(results.filter((r) => r.statusCode === 204)).toHaveLength(1);
        expect(results.filter((r) => r.statusCode === 404)).toHaveLength(3);
      });

      it("respects who may recover whom and refuses disabled accounts", async () => {
        const { owner, admin, editor } = await household();
        expect(
          (
            await call(
              app,
              admin,
              "POST",
              `/api/v1/members/${owner.id}/recovery-links`,
              {},
            )
          ).statusCode,
        ).toBe(403);
        expect(
          (
            await call(
              app,
              admin,
              "POST",
              `/api/v1/members/${admin.id}/recovery-links`,
              {},
            )
          ).statusCode,
        ).toBe(403);
        expect(
          (
            await call(
              app,
              owner,
              "POST",
              `/api/v1/members/${admin.id}/recovery-links`,
              {},
            )
          ).statusCode,
        ).toBe(201);
        await call(app, owner, "POST", `/api/v1/members/${editor.id}/disable`);
        const disabled = await call(
          app,
          owner,
          "POST",
          `/api/v1/members/${editor.id}/recovery-links`,
          {},
        );
        expect(disabled.statusCode).toBe(409);
      });

      it("disabling a member voids their outstanding recovery link", async () => {
        const { owner, editor } = await household();
        const link = await issue(owner, editor);
        await call(app, owner, "POST", `/api/v1/members/${editor.id}/disable`);
        expect((await recover(link.token)).statusCode).toBe(404);
      });
    });

    describe("log redaction", () => {
      it("never logs invitation or recovery tokens, passwords or hashes", async () => {
        const { owner, editor } = await household();
        const invite = await createInvite(app, owner);
        await app.inject({
          method: "POST",
          url: "/api/v1/invitations/preview",
          payload: { token: invite.token },
        });
        await app.inject({
          method: "POST",
          url: "/api/v1/invitations/redeem",
          payload: {
            token: invite.token,
            email: "logger@example.com",
            password: GOOD_PASSWORD,
            displayName: "Logger",
          },
        });
        const link = json(
          await call(
            app,
            owner,
            "POST",
            `/api/v1/members/${editor.id}/recovery-links`,
            {},
          ),
        );
        await app.inject({
          method: "POST",
          url: "/api/v1/recovery/redeem",
          payload: { token: link.token, password: NEW_PASSWORD },
        });
        // failures log too
        await app.inject({
          method: "POST",
          url: "/api/v1/recovery/redeem",
          payload: { token: link.token, password: NEW_PASSWORD },
        });
        await app.inject({
          method: "GET",
          url: "/api/v1/auth/oidc/callback?code=SECRETCODE&state=SECRETSTATE",
        });

        expect(logs.length).toBeGreaterThan(0);
        for (const secret of [
          invite.token,
          link.token,
          GOOD_PASSWORD,
          NEW_PASSWORD,
          "SECRETCODE",
          "SECRETSTATE",
          owner.cookie,
          owner.csrf,
        ]) {
          expect(logs, `leaked ${secret.slice(0, 6)}`).not.toContain(secret);
        }
        expect(logs).not.toMatch(/\$argon2/);
      });
    });
  },
);
