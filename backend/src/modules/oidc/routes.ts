import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { errors } from "../../errors.js";
import { parseInput } from "../../http.js";
import { requireAuth } from "../auth/guards.js";
import { authResponse, clientMeta, rateLimitFor } from "../auth/routes.js";
import {
  type IssuedSession,
  authenticate,
  issueSession,
  normalizeEmail,
} from "../auth/service.js";
import { hashToken, safeEqual } from "../auth/tokens.js";
import {
  consumeInvitation,
  previewInvitation,
  provisionMember,
} from "../invitations/service.js";
import { OidcClient } from "./client.js";

const STATE_TTL_MS = 10 * 60_000;
const startBody = z.object({
  inviteToken: z.string().min(8).max(256).optional(),
});
const idParams = z.object({ id: z.string().uuid() });
const callbackQuery = z.object({
  state: z.string().min(1).max(512).optional(),
  code: z.string().min(1).max(4096).optional(),
  error: z.string().max(200).optional(),
});

declare module "fastify" {
  interface FastifyInstance {
    oidc: OidcClient | undefined;
  }
}

function stateCookieName(secure: boolean): string {
  return secure ? "__Host-ot_oidc" : "ot_oidc";
}

/** Redirects the browser back into the web app with a stable error code. */
function fail(reply: FastifyReply, path: string, code: string) {
  return reply.redirect(`${path}?error=${encodeURIComponent(code)}`, 302);
}

export async function oidcRoutes(app: FastifyInstance): Promise<void> {
  const config = app.config.oidc;
  app.decorate("oidc", config ? new OidcClient(config) : undefined);

  const requireOidc = (): OidcClient => {
    if (!app.oidc) {
      throw errors.notFound(
        "Single sign-on is not configured.",
        "oidc_not_configured",
      );
    }
    return app.oidc;
  };

  const cookieOptions = {
    httpOnly: true,
    secure: app.config.cookieSecure,
    sameSite: "lax" as const,
    path: "/",
  };

  async function begin(
    reply: FastifyReply,
    data: {
      purpose: "login" | "link";
      inviteTokenHash?: string;
      userId?: string;
    },
  ): Promise<{ authorizationUrl: string }> {
    const client = requireOidc();
    const started = await client
      .startAuthorization()
      .catch((error: unknown) => {
        app.log.error({ err: error }, "oidc discovery failed");
        throw errors.unavailable(
          "The identity provider is unavailable.",
          "oidc_provider_unavailable",
        );
      });
    await app.prisma.oidcLoginState.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    await app.prisma.oidcLoginState.create({
      data: {
        stateHash: hashToken(started.state),
        nonce: started.nonce,
        codeVerifier: started.codeVerifier,
        purpose: data.purpose,
        inviteTokenHash: data.inviteTokenHash ?? null,
        userId: data.userId ?? null,
        expiresAt: new Date(Date.now() + STATE_TTL_MS),
      },
    });
    // Binds the flow to this browser (login-CSRF protection).
    reply.setCookie(stateCookieName(app.config.cookieSecure), started.state, {
      ...cookieOptions,
      maxAge: STATE_TTL_MS / 1000,
    });
    return { authorizationUrl: started.url };
  }

  app.post(
    "/api/v1/auth/oidc/start",
    { config: rateLimitFor(app, "oidc-start") },
    async (request, reply) => {
      requireOidc();
      const body = parseInput(startBody, request.body);
      let inviteTokenHash: string | undefined;
      if (body.inviteToken) {
        await previewInvitation(app.prisma, body.inviteToken);
        inviteTokenHash = hashToken(body.inviteToken);
      }
      return begin(reply, {
        purpose: "login",
        ...(inviteTokenHash ? { inviteTokenHash } : {}),
      });
    },
  );

  app.post(
    "/api/v1/auth/oidc/link/start",
    {
      preHandler: requireAuth,
      config: rateLimitFor(app, "oidc-link-start"),
    },
    async (request, reply) => {
      requireOidc();
      return begin(reply, { purpose: "link", userId: request.auth!.user.id });
    },
  );

  app.get(
    "/api/v1/auth/oidc/callback",
    { config: rateLimitFor(app, "oidc-callback") },
    async (request, reply) => {
      const client = requireOidc();
      const cookieName = stateCookieName(app.config.cookieSecure);
      const query = callbackQuery.safeParse(request.query);
      const cookieState = (
        request.cookies as Record<string, string | undefined>
      )[cookieName];
      reply.clearCookie(cookieName, cookieOptions);
      if (!query.success || !query.data.state || !cookieState) {
        return fail(reply, "/login", "oidc_state_invalid");
      }
      const { state, error } = query.data;
      if (!safeEqual(state, cookieState)) {
        return fail(reply, "/login", "oidc_state_invalid");
      }
      // Single use: only one concurrent callback can delete the row.
      const stateHash = hashToken(state);
      const row = await app.prisma.oidcLoginState.findUnique({
        where: { stateHash },
      });
      const consumed = row
        ? await app.prisma.oidcLoginState.deleteMany({ where: { id: row.id } })
        : { count: 0 };
      if (!row || consumed.count !== 1 || row.expiresAt <= new Date()) {
        return fail(reply, "/login", "oidc_state_invalid");
      }
      const errorPath = row.purpose === "link" ? "/settings" : "/login";
      if (error || !query.data.code) {
        app.log.warn({ providerError: error }, "oidc provider returned error");
        return fail(reply, errorPath, "oidc_provider_error");
      }

      const callbackUrl = new URL(config!.redirectUri);
      callbackUrl.search = request.url.includes("?")
        ? request.url.slice(request.url.indexOf("?"))
        : "";
      let claims;
      try {
        claims = await client.completeAuthorization(callbackUrl, {
          state,
          nonce: row.nonce,
          codeVerifier: row.codeVerifier,
        });
      } catch (err) {
        app.log.warn(
          { errName: (err as Error).name, errMessage: (err as Error).message },
          "oidc code exchange failed",
        );
        return fail(reply, errorPath, "oidc_exchange_failed");
      }

      if (row.purpose === "link") {
        return completeLink(request, reply, row.userId, claims);
      }
      return completeLogin(
        request,
        reply,
        claims,
        row.inviteTokenHash ?? undefined,
      );
    },
  );

  async function completeLink(
    request: FastifyRequest,
    reply: FastifyReply,
    userId: string | null,
    claims: { issuer: string; subject: string; email: string | undefined },
  ) {
    // The browser performing the callback must still be the authenticated user
    // who asked to link (AUTH-05: explicit, authenticated confirmation).
    const auth = await authenticate(request).catch(() => undefined);
    if (!auth || !userId || auth.user.id !== userId) {
      return fail(reply, "/settings", "oidc_link_session_mismatch");
    }
    const existing = await app.prisma.externalIdentity.findUnique({
      where: {
        issuer_subject: { issuer: claims.issuer, subject: claims.subject },
      },
    });
    if (existing && existing.userId !== userId) {
      return fail(reply, "/settings", "oidc_identity_in_use");
    }
    if (!existing) {
      await app.prisma.externalIdentity.create({
        data: {
          userId,
          issuer: claims.issuer,
          subject: claims.subject,
          email: claims.email ?? null,
        },
      });
    }
    return reply.redirect("/settings?oidc=linked", 302);
  }

  async function completeLogin(
    request: FastifyRequest,
    reply: FastifyReply,
    claims: {
      issuer: string;
      subject: string;
      email: string | undefined;
      emailVerified: boolean | undefined;
      name: string | undefined;
    },
    inviteTokenHash: string | undefined,
  ) {
    const identity = await app.prisma.externalIdentity.findUnique({
      where: {
        issuer_subject: { issuer: claims.issuer, subject: claims.subject },
      },
      include: { user: { include: { memberships: true } } },
    });

    let issued: IssuedSession;
    let user;
    let membership;
    if (identity) {
      if (identity.user.disabledAt || identity.user.memberships.length === 0) {
        return fail(reply, "/login", "account_disabled");
      }
      user = identity.user;
      membership = identity.user.memberships[0]!;
      issued = await issueSession(
        app,
        app.prisma,
        user.id,
        "web",
        clientMeta(request),
      );
    } else {
      // New identity: never matched to an existing account by email (AUTH-05)
      // and never provisioned without a valid invitation (AUTH-04).
      if (!inviteTokenHash) {
        return fail(reply, "/login", "oidc_invite_required");
      }
      if (!claims.email) return fail(reply, "/login", "oidc_email_missing");
      if (claims.emailVerified === false) {
        return fail(reply, "/login", "oidc_email_unverified");
      }
      const email = normalizeEmail(claims.email);
      const displayName = (claims.name ?? email.split("@")[0] ?? email)
        .trim()
        .slice(0, 100);
      try {
        const result = await app.prisma.$transaction(async (tx) => {
          const invite = await consumeInvitation(tx, inviteTokenHash);
          const created = await provisionMember(tx, invite, {
            email,
            displayName: displayName || email,
            passwordHash: null,
          });
          await tx.externalIdentity.create({
            data: {
              userId: created.user.id,
              issuer: claims.issuer,
              subject: claims.subject,
              email,
            },
          });
          const session = await issueSession(
            app,
            tx,
            created.user.id,
            "web",
            clientMeta(request),
          );
          return { ...created, session };
        });
        user = result.user;
        membership = result.membership;
        issued = result.session;
        app.events.emit("member.joined", {
          householdId: membership.householdId,
          userId: user.id,
        });
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === "email_taken") {
          return fail(reply, "/login", "oidc_email_in_use");
        }
        if (code === "invitation_invalid") {
          return fail(reply, "/login", "invitation_invalid");
        }
        if (code === "P2002") {
          return fail(reply, "/login", "oidc_identity_in_use");
        }
        throw err;
      }
    }
    authResponse(app, reply, user, membership, issued); // sets the session cookie
    return reply.redirect("/lists", 302);
  }

  app.get(
    "/api/v1/auth/oidc/identities",
    { preHandler: requireAuth },
    async (request) => {
      const identities = await app.prisma.externalIdentity.findMany({
        where: { userId: request.auth!.user.id },
        orderBy: { createdAt: "asc" },
      });
      return {
        identities: identities.map((identity) => ({
          id: identity.id,
          issuer: identity.issuer,
          email: identity.email,
          createdAt: identity.createdAt.toISOString(),
        })),
      };
    },
  );

  app.delete(
    "/api/v1/auth/oidc/identities/:id",
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = parseInput(idParams, request.params);
      const { user } = request.auth!;
      const identities = await app.prisma.externalIdentity.findMany({
        where: { userId: user.id },
      });
      if (!identities.some((identity) => identity.id === id)) {
        throw errors.notFound(
          "Linked identity not found.",
          "identity_not_found",
        );
      }
      const hasPassword =
        user.passwordHash !== null && app.config.localLoginEnabled;
      if (!hasPassword && identities.length <= 1) {
        throw errors.conflict(
          "last_sign_in_method",
          "This is your only way to sign in; set a password first.",
        );
      }
      await app.prisma.externalIdentity.deleteMany({
        where: { id, userId: user.id },
      });
      return reply.code(204).send();
    },
  );
}
