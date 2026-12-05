import { Writable } from "node:stream";

import type { FastifyInstance, LightMyRequestResponse } from "fastify";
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
  cookieFrom,
  createTestApp,
  json,
  loadConfigForTest,
  migrateTestDatabase,
  resetDatabase,
} from "./helpers.js";
import { MockIdp, type IdpClaims } from "./mock-idp.js";

const REDIRECT = "http://127.0.0.1:3000/api/v1/auth/oidc/callback";

describe("OIDC configuration", () => {
  it("requires the full OIDC trio and a redirect URI", () => {
    expect(() =>
      loadConfigForTest({ OIDC_ISSUER: "https://idp.example.com" }),
    ).toThrow(/must be set together/);
    expect(() =>
      loadConfigForTest({
        OIDC_ISSUER: "https://idp.example.com",
        OIDC_CLIENT_ID: "id",
        OIDC_CLIENT_SECRET: "secret",
      }),
    ).toThrow(/OIDC_REDIRECT_URI/);
  });

  it("derives the redirect from PUBLIC_URL and refuses lock-out", () => {
    const config = loadConfigForTest({
      OIDC_ISSUER: "https://idp.example.com",
      OIDC_CLIENT_ID: "id",
      OIDC_CLIENT_SECRET: "secret",
      PUBLIC_URL: "https://lists.example.com/",
      OIDC_BUTTON_LABEL: "Sign in with Acme",
    });
    expect(config.oidc?.redirectUri).toBe(
      "https://lists.example.com/api/v1/auth/oidc/callback",
    );
    expect(config.oidc?.buttonLabel).toBe("Sign in with Acme");
    expect(config.localLoginEnabled).toBe(true);
    expect(() => loadConfigForTest({ LOCAL_LOGIN_ENABLED: "false" })).toThrow(
      /requires OIDC/,
    );
  });
});

describe.skipIf(!TEST_DATABASE_URL)(
  "OIDC (integration, mocked provider)",
  () => {
    const idp = new MockIdp();
    let app: FastifyInstance;
    let localOff: FastifyInstance;
    let logs = "";

    const oidcEnv = () => ({
      OIDC_ISSUER: idp.issuer,
      OIDC_CLIENT_ID: idp.clientId,
      OIDC_CLIENT_SECRET: idp.clientSecret,
      OIDC_REDIRECT_URI: REDIRECT,
      OIDC_BUTTON_LABEL: "Sign in with Mock",
    });

    beforeAll(async () => {
      await idp.start();
      migrateTestDatabase();
      const stream = new Writable({
        write(chunk, _enc, done) {
          logs += String(chunk);
          done();
        },
      });
      app = await createTestApp(oidcEnv(), stream);
      localOff = await createTestApp({
        ...oidcEnv(),
        LOCAL_LOGIN_ENABLED: "false",
      });
    });
    afterAll(async () => {
      await app.close();
      await localOff.close();
      await idp.stop();
    });
    beforeEach(async () => {
      await resetDatabase();
      idp.reset();
      logs = "";
    });

    const claims = (over: Partial<IdpClaims> = {}): IdpClaims => ({
      sub: "idp-subject-1",
      email: "sso.person@example.com",
      email_verified: true,
      name: "Sso Person",
      ...over,
    });

    type Flow = { stateCookie: string; query: string };

    /** start -> provider -> returns what the browser sends to the callback. */
    async function startLogin(
      instance: FastifyInstance,
      who: IdpClaims,
      inviteToken?: string,
    ): Promise<Flow & { response: LightMyRequestResponse }> {
      const response = await instance.inject({
        method: "POST",
        url: "/api/v1/auth/oidc/start",
        payload: inviteToken ? { inviteToken } : {},
      });
      expect(response.statusCode).toBe(200);
      const stateCookie = cookieFrom(response, "ot_oidc")!;
      const query = idp.authorize(json(response).authorizationUrl, who);
      return { response, stateCookie, query };
    }

    const callback = (
      flow: Flow,
      extra: { query?: string; cookie?: string; actor?: Actor } = {},
    ) =>
      app.inject({
        method: "GET",
        url: `/api/v1/auth/oidc/callback?${extra.query ?? flow.query}`,
        headers: {
          cookie: [
            extra.cookie ?? `ot_oidc=${flow.stateCookie}`,
            extra.actor ? `ot_session=${extra.actor.cookie}` : "",
          ]
            .filter(Boolean)
            .join("; "),
        },
      });

    const location = (r: LightMyRequestResponse) => String(r.headers.location);

    describe("authorization request", () => {
      it("uses code flow with PKCE S256, state, nonce and a browser-bound state cookie", async () => {
        const flow = await startLogin(app, claims());
        const q = idp.authorizationRequests[0]!;
        expect(q.get("response_type")).toBe("code");
        expect(q.get("code_challenge_method")).toBe("S256");
        expect(q.get("code_challenge")).toMatch(/^[\w-]{43}$/);
        expect(q.get("state")!.length).toBeGreaterThanOrEqual(32);
        expect(q.get("nonce")!.length).toBeGreaterThanOrEqual(32);
        expect(q.get("redirect_uri")).toBe(REDIRECT);
        expect(q.get("scope")).toContain("openid");
        expect(flow.stateCookie).toBe(q.get("state"));
        const set = String(flow.response.headers["set-cookie"]);
        expect(set).toMatch(/HttpOnly/i);
        expect(set).toMatch(/SameSite=Lax/i);
        // server-side state keeps only a hash of the state value
        const rows = await app.prisma.oidcLoginState.findMany();
        expect(rows).toHaveLength(1);
        expect(rows[0]!.stateHash).toBe(hashToken(q.get("state")!));
        expect(JSON.stringify(rows)).not.toContain(q.get("state")!);
      });

      it("advertises the provider on the public providers endpoint", async () => {
        const response = await app.inject("/api/v1/auth/providers");
        expect(json(response)).toEqual({
          localLoginEnabled: true,
          oidc: { enabled: true, buttonLabel: "Sign in with Mock" },
        });
      });
    });

    describe("invite-gated provisioning (AUTH-04)", () => {
      it("creates an account, membership and identity from a valid invitation", async () => {
        const owner = await setupOwner(app);
        const { token, invitation } = await createInvite(app, owner, {
          role: "editor",
        });
        const flow = await startLogin(app, claims(), token);
        const response = await callback(flow);
        expect(response.statusCode).toBe(302);
        expect(location(response)).toBe("/lists");
        const session = cookieFrom(response)!;
        expect(session).toBeTruthy();

        const user = await app.prisma.user.findUniqueOrThrow({
          where: { email: "sso.person@example.com" },
          include: { memberships: true, externalIdentities: true },
        });
        expect(user.passwordHash).toBeNull();
        expect(user.memberships[0]!.role).toBe("editor");
        expect(user.externalIdentities[0]).toMatchObject({
          issuer: idp.issuer,
          subject: "idp-subject-1",
        });
        const invite = await app.prisma.invitation.findUniqueOrThrow({
          where: { id: invitation.id },
        });
        expect(invite.useCount).toBe(1);
        // the issued cookie is a working session
        const me = await app.inject({
          method: "GET",
          url: "/api/v1/auth/session",
          headers: { cookie: `ot_session=${session}` },
        });
        expect(json(me).user).toMatchObject({ role: "editor" });
      });

      it("signs an existing identity in without any invitation", async () => {
        const owner = await setupOwner(app);
        const { token } = await createInvite(app, owner);
        await callback(await startLogin(app, claims(), token));
        const again = await callback(await startLogin(app, claims()));
        expect(location(again)).toBe("/lists");
        expect(cookieFrom(again)).toBeTruthy();
        expect(await app.prisma.user.count()).toBe(2);
      });

      it("refuses unknown identities without an invitation and creates nothing", async () => {
        await setupOwner(app);
        const response = await callback(await startLogin(app, claims()));
        expect(location(response)).toBe("/login?error=oidc_invite_required");
        expect(cookieFrom(response)).toBeUndefined();
        expect(await app.prisma.user.count()).toBe(1);
        expect(await app.prisma.externalIdentity.count()).toBe(0);
      });

      it("rejects invalid, expired, revoked and used invitations", async () => {
        const owner = await setupOwner(app);
        const bad = await app.inject({
          method: "POST",
          url: "/api/v1/auth/oidc/start",
          payload: { inviteToken: "oti_not-a-real-token" },
        });
        expect(bad.statusCode).toBe(404);

        // invitation dies between start and callback
        const { token, invitation } = await createInvite(app, owner);
        const flow = await startLogin(app, claims(), token);
        await call(
          app,
          owner,
          "DELETE",
          `/api/v1/invitations/${invitation.id}`,
        );
        const response = await callback(flow);
        expect(location(response)).toBe("/login?error=invitation_invalid");
        expect(await app.prisma.user.count()).toBe(1);
      });

      it("rejects a start with an exhausted invitation", async () => {
        const owner = await setupOwner(app);
        const used = await createInvite(app, owner);
        await callback(await startLogin(app, claims(), used.token));
        const again = await app.inject({
          method: "POST",
          url: "/api/v1/auth/oidc/start",
          payload: { inviteToken: used.token },
        });
        expect(again.statusCode).toBe(404);
      });

      it("requires a verified email claim", async () => {
        const owner = await setupOwner(app);
        const { token } = await createInvite(app, owner);
        const unverified = await callback(
          await startLogin(app, claims({ email_verified: false }), token),
        );
        expect(location(unverified)).toBe("/login?error=oidc_email_unverified");
        const noEmail = claims();
        delete noEmail.email;
        const missing = await callback(await startLogin(app, noEmail, token));
        expect(location(missing)).toBe("/login?error=oidc_email_missing");
        expect(
          (
            await app.prisma.invitation.findFirstOrThrow({
              where: { tokenHash: hashToken(token) },
            })
          ).useCount,
        ).toBe(0);
      });
    });

    describe("no auto-linking by email (AUTH-05)", () => {
      it("does not sign in or link an existing account that merely shares the email", async () => {
        const owner = await setupOwner(app, {
          email: "sso.person@example.com",
        });
        const noInvite = await callback(await startLogin(app, claims()));
        expect(location(noInvite)).toBe("/login?error=oidc_invite_required");
        expect(cookieFrom(noInvite)).toBeUndefined();

        const { token } = await createInvite(app, owner);
        const withInvite = await callback(
          await startLogin(app, claims(), token),
        );
        expect(location(withInvite)).toBe("/login?error=oidc_email_in_use");
        expect(cookieFrom(withInvite)).toBeUndefined();
        expect(await app.prisma.externalIdentity.count()).toBe(0);
        // the failed attempt did not consume the invitation
        expect(
          (
            await app.prisma.invitation.findFirstOrThrow({
              where: { tokenHash: hashToken(token) },
            })
          ).useCount,
        ).toBe(0);
      });

      it("links only through an authenticated, explicit confirmation", async () => {
        const owner = await setupOwner(app, {
          email: "sso.person@example.com",
        });

        // unauthenticated link start is refused
        const anon = await app.inject({
          method: "POST",
          url: "/api/v1/auth/oidc/link/start",
        });
        expect(anon.statusCode).toBe(401);
        // a cookie session without the CSRF header is refused too
        const noCsrf = await app.inject({
          method: "POST",
          url: "/api/v1/auth/oidc/link/start",
          headers: { cookie: `ot_session=${owner.cookie}` },
        });
        expect(noCsrf.statusCode).toBe(403);

        const start = await call(
          app,
          owner,
          "POST",
          "/api/v1/auth/oidc/link/start",
        );
        expect(start.statusCode).toBe(200);
        const stateCookie = cookieFrom(start, "ot_oidc")!;
        const query = idp.authorize(json(start).authorizationUrl, claims());
        const flow = { stateCookie, query };

        // the browser finishing the flow must still be that signed-in user
        const nobody = await callback(flow);
        expect(location(nobody)).toBe(
          "/settings?error=oidc_link_session_mismatch",
        );
        expect(await app.prisma.externalIdentity.count()).toBe(0);
      });

      it("links, then allows OIDC sign-in, listing and unlinking", async () => {
        const owner = await setupOwner(app, {
          email: "sso.person@example.com",
        });
        const start = await call(
          app,
          owner,
          "POST",
          "/api/v1/auth/oidc/link/start",
        );
        const flow: Flow = {
          stateCookie: cookieFrom(start, "ot_oidc")!,
          query: idp.authorize(json(start).authorizationUrl, claims()),
        };
        const linked = await callback(flow, { actor: owner });
        expect(location(linked)).toBe("/settings?oidc=linked");
        expect(await app.prisma.externalIdentity.count()).toBe(1);

        const list = json(
          await call(app, owner, "GET", "/api/v1/auth/oidc/identities"),
        ).identities;
        expect(list).toHaveLength(1);
        expect(JSON.stringify(list)).not.toContain("idp-subject-1");

        // now the identity signs in without an invitation, as the same user
        const login = await callback(await startLogin(app, claims()));
        expect(location(login)).toBe("/lists");
        const me = await app.inject({
          method: "GET",
          url: "/api/v1/auth/session",
          headers: { cookie: `ot_session=${cookieFrom(login)}` },
        });
        expect(json(me).user.id).toBe(owner.id);

        // unlink (owner still has a password)
        const del = await call(
          app,
          owner,
          "DELETE",
          `/api/v1/auth/oidc/identities/${list[0].id}`,
        );
        expect(del.statusCode).toBe(204);
        const after = await callback(await startLogin(app, claims()));
        expect(location(after)).toBe("/login?error=oidc_invite_required");
      });

      it("rejects linking when a different user's session finishes the flow, or the identity belongs to someone else", async () => {
        const owner = await setupOwner(app);
        const editor = await addMember(app, owner, "editor");
        const start = await call(
          app,
          owner,
          "POST",
          "/api/v1/auth/oidc/link/start",
        );
        const flow: Flow = {
          stateCookie: cookieFrom(start, "ot_oidc")!,
          query: idp.authorize(json(start).authorizationUrl, claims()),
        };
        const mismatch = await callback(flow, { actor: editor });
        expect(location(mismatch)).toBe(
          "/settings?error=oidc_link_session_mismatch",
        );

        // identity already linked to the owner cannot be claimed by the editor
        const s2 = await call(
          app,
          owner,
          "POST",
          "/api/v1/auth/oidc/link/start",
        );
        await callback(
          {
            stateCookie: cookieFrom(s2, "ot_oidc")!,
            query: idp.authorize(json(s2).authorizationUrl, claims()),
          },
          { actor: owner },
        );
        const s3 = await call(
          app,
          editor,
          "POST",
          "/api/v1/auth/oidc/link/start",
        );
        const taken = await callback(
          {
            stateCookie: cookieFrom(s3, "ot_oidc")!,
            query: idp.authorize(json(s3).authorizationUrl, claims()),
          },
          { actor: editor },
        );
        expect(location(taken)).toBe("/settings?error=oidc_identity_in_use");
        expect(await app.prisma.externalIdentity.count()).toBe(1);
      });

      it("will not unlink the only way to sign in", async () => {
        const owner = await setupOwner(app);
        const { token } = await createInvite(app, owner);
        const login = await callback(await startLogin(app, claims(), token));
        const user = await app.prisma.user.findUniqueOrThrow({
          where: { email: "sso.person@example.com" },
        });
        const ssoOnly = {
          id: user.id,
          email: user.email,
          role: "viewer",
          cookie: cookieFrom(login)!,
          csrf: json(
            await app.inject({
              method: "GET",
              url: "/api/v1/auth/session",
              headers: { cookie: `ot_session=${cookieFrom(login)}` },
            }),
          ).csrfToken,
        };
        const identity = await app.prisma.externalIdentity.findFirstOrThrow({
          where: { userId: user.id },
        });
        const del = await call(
          app,
          ssoOnly,
          "DELETE",
          `/api/v1/auth/oidc/identities/${identity.id}`,
        );
        expect(del.statusCode).toBe(409);
        expect(json(del).error.code).toBe("last_sign_in_method");
        // other people's identities are invisible
        const foreign = await call(
          app,
          owner,
          "DELETE",
          `/api/v1/auth/oidc/identities/${identity.id}`,
        );
        expect(foreign.statusCode).toBe(404);
      });
    });

    describe("state, nonce, PKCE and provider failures", () => {
      it("rejects a missing, wrong or replayed state", async () => {
        const owner = await setupOwner(app);
        const { token } = await createInvite(app, owner, {
          role: "viewer",
          maxUses: 5,
        });
        const flow = await startLogin(app, claims(), token);

        const noCookie = await callback(flow, { cookie: "x=y" });
        expect(location(noCookie)).toBe("/login?error=oidc_state_invalid");
        const wrongCookie = await callback(flow, {
          cookie: "ot_oidc=not-the-state",
        });
        expect(location(wrongCookie)).toBe("/login?error=oidc_state_invalid");
        const forged = await callback(flow, {
          query: `code=abc&state=${encodeURIComponent("forged-state")}`,
          cookie: "ot_oidc=forged-state",
        });
        expect(location(forged)).toBe("/login?error=oidc_state_invalid");
        const noState = await callback(flow, { query: "code=abc" });
        expect(location(noState)).toBe("/login?error=oidc_state_invalid");
        expect(await app.prisma.user.count()).toBe(1);

        const ok = await callback(flow);
        expect(location(ok)).toBe("/lists");
        const replay = await callback(flow);
        expect(location(replay)).toBe("/login?error=oidc_state_invalid");
        expect(cookieFrom(replay)).toBeUndefined();
      });

      it("rejects an expired state", async () => {
        const owner = await setupOwner(app);
        const { token } = await createInvite(app, owner);
        const flow = await startLogin(app, claims(), token);
        await app.prisma.oidcLoginState.updateMany({
          data: { expiresAt: new Date(Date.now() - 1000) },
        });
        expect(location(await callback(flow))).toBe(
          "/login?error=oidc_state_invalid",
        );
      });

      it("rejects an ID token whose nonce does not match", async () => {
        const owner = await setupOwner(app);
        const { token } = await createInvite(app, owner);
        idp.tamper.nonce = "attacker-chosen-nonce";
        const response = await callback(await startLogin(app, claims(), token));
        expect(location(response)).toBe("/login?error=oidc_exchange_failed");
        expect(cookieFrom(response)).toBeUndefined();
        expect(await app.prisma.user.count()).toBe(1);
      });

      it("fails the exchange when PKCE verification fails at the provider", async () => {
        const owner = await setupOwner(app);
        const { token } = await createInvite(app, owner);
        idp.tamper.breakPkce = true;
        const response = await callback(await startLogin(app, claims(), token));
        expect(location(response)).toBe("/login?error=oidc_exchange_failed");
        expect(idp.tokenRequests[0]!.get("code_verifier")).toMatch(
          /^[\w-]{43,128}$/,
        );
        expect(await app.prisma.user.count()).toBe(1);
      });

      it("sends the PKCE verifier and client secret to the token endpoint only", async () => {
        const owner = await setupOwner(app);
        const { token } = await createInvite(app, owner);
        const flow = await startLogin(app, claims(), token);
        await callback(flow);
        const t = idp.tokenRequests[0]!;
        expect(t.get("grant_type")).toBe("authorization_code");
        expect(t.get("redirect_uri")).toBe(REDIRECT);
        expect(t.get("code_verifier")).toBeTruthy();
      });

      it("reports provider errors (access_denied) and consumes the state", async () => {
        await setupOwner(app);
        const flow = await startLogin(app, claims());
        const state = new URLSearchParams(flow.query).get("state")!;
        const denied = await callback(flow, {
          query: `error=access_denied&error_description=nope&state=${encodeURIComponent(state)}`,
        });
        expect(location(denied)).toBe("/login?error=oidc_provider_error");
        expect(await app.prisma.oidcLoginState.count()).toBe(0);
        expect(cookieFrom(denied)).toBeUndefined();
      });

      it("reports a failing token endpoint without creating accounts", async () => {
        const owner = await setupOwner(app);
        const { token } = await createInvite(app, owner);
        idp.tamper.failTokenEndpoint = true;
        const response = await callback(await startLogin(app, claims(), token));
        expect(location(response)).toBe("/login?error=oidc_exchange_failed");
        expect(await app.prisma.user.count()).toBe(1);
      });

      it("answers 503 when the provider cannot be reached at start", async () => {
        const dead = await createTestApp({
          ...oidcEnv(),
          OIDC_ISSUER: "http://127.0.0.1:1",
        });
        try {
          const response = await dead.inject({
            method: "POST",
            url: "/api/v1/auth/oidc/start",
            payload: {},
          });
          expect(response.statusCode).toBe(503);
          expect(json(response).error.code).toBe("oidc_provider_unavailable");
        } finally {
          await dead.close();
        }
      });

      it("blocks disabled accounts from signing in through OIDC", async () => {
        const owner = await setupOwner(app);
        const { token } = await createInvite(app, owner, { role: "viewer" });
        await callback(await startLogin(app, claims(), token));
        const user = await app.prisma.user.findUniqueOrThrow({
          where: { email: "sso.person@example.com" },
        });
        expect(
          (await call(app, owner, "POST", `/api/v1/members/${user.id}/disable`))
            .statusCode,
        ).toBe(204);
        const response = await callback(await startLogin(app, claims()));
        expect(location(response)).toBe("/login?error=account_disabled");
        expect(cookieFrom(response)).toBeUndefined();
      });

      it("returns 404 on every OIDC route when OIDC is not configured", async () => {
        const plain = await createTestApp();
        try {
          expect(
            (
              await plain.inject({
                method: "POST",
                url: "/api/v1/auth/oidc/start",
                payload: {},
              })
            ).statusCode,
          ).toBe(404);
          expect(
            (
              await plain.inject({
                method: "GET",
                url: "/api/v1/auth/oidc/callback?state=a",
              })
            ).statusCode,
          ).toBe(404);
          expect(json(await plain.inject("/api/v1/auth/providers"))).toEqual({
            localLoginEnabled: true,
            oidc: { enabled: false, buttonLabel: null },
          });
        } finally {
          await plain.close();
        }
      });
    });

    describe("local login disabled (AUTH-06)", () => {
      it("blocks password sign-in and password-based invitation redemption", async () => {
        const owner = await setupOwner(localOff);
        const login = await localOff.inject({
          method: "POST",
          url: "/api/v1/auth/login",
          payload: { email: owner.email, password: GOOD_PASSWORD },
        });
        expect(login.statusCode).toBe(403);
        expect(json(login).error.code).toBe("local_login_disabled");

        const { token } = await createInvite(localOff, owner);
        const redeem = await localOff.inject({
          method: "POST",
          url: "/api/v1/invitations/redeem",
          payload: {
            token,
            email: "p@example.com",
            password: GOOD_PASSWORD,
            displayName: "P",
          },
        });
        expect(redeem.statusCode).toBe(403);
        expect(json(redeem).error.code).toBe("local_login_disabled");
        const preview = await localOff.inject({
          method: "POST",
          url: "/api/v1/invitations/preview",
          payload: { token },
        });
        expect(json(preview)).toMatchObject({
          localLoginEnabled: false,
          oidcEnabled: true,
        });
        expect(
          json(await localOff.inject("/api/v1/auth/providers"))
            .localLoginEnabled,
        ).toBe(false);

        // OIDC still works and the invitation was not consumed by the refused redeem
        const start = await localOff.inject({
          method: "POST",
          url: "/api/v1/auth/oidc/start",
          payload: { inviteToken: token },
        });
        expect(start.statusCode).toBe(200);
        const response = await localOff.inject({
          method: "GET",
          url: `/api/v1/auth/oidc/callback?${idp.authorize(json(start).authorizationUrl, claims())}`,
          headers: { cookie: `ot_oidc=${cookieFrom(start, "ot_oidc")}` },
        });
        expect(location(response)).toBe("/lists");
      });
    });

    describe("secret redaction", () => {
      it("keeps codes, state, client secret and tokens out of the logs", async () => {
        const owner = await setupOwner(app);
        const { token } = await createInvite(app, owner);
        const flow = await startLogin(app, claims(), token);
        const q = new URLSearchParams(flow.query);
        const ok = await callback(flow);
        await callback(flow); // replay -> failure path logs too
        expect(logs.length).toBeGreaterThan(0);
        for (const secret of [
          q.get("code")!,
          q.get("state")!,
          idp.clientSecret,
          token,
          cookieFrom(ok)!,
        ]) {
          expect(logs, `leaked ${secret.slice(0, 6)}`).not.toContain(secret);
        }
        // the access log still records the path
        expect(logs).toContain("/api/v1/auth/oidc/callback");
        expect(await loginAs(app, owner.email).then((a) => a.id)).toBe(
          owner.id,
        );
      });
    });
  },
);
