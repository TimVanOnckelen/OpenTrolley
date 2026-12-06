import type { Membership, Session, User } from "@prisma/client";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { errors } from "../../errors.js";
import { parseInput } from "../../http.js";
import { requireAction, requireAuth } from "./guards.js";
import { canManageMember } from "./policy.js";
import {
  type ClientMeta,
  type IssuedSession,
  isSetupComplete,
  loginWithPassword,
  performSetup,
  refreshMobileSession,
  revokeSession,
  sessionCookieName,
} from "./service.js";
import { removePushRegistrations } from "../notifications/registrations.js";
import { csrfTokenFor } from "./tokens.js";

const clientSchema = z.enum(["web", "mobile"]).default("web");
const emailSchema = z.string().trim().min(3).max(254).email();

const setupBody = z.object({
  email: emailSchema,
  password: z.string().min(1).max(1024),
  displayName: z.string().trim().min(1).max(100),
  householdName: z.string().trim().min(1).max(100),
  client: clientSchema,
  deviceName: z.string().trim().max(100).optional(),
});

const loginBody = z.object({
  email: emailSchema,
  password: z.string().min(1).max(1024),
  client: clientSchema,
  deviceName: z.string().trim().max(100).optional(),
});

const refreshBody = z.object({
  refreshToken: z.string().min(1).max(512),
});

const idParams = z.object({ id: z.string().uuid() });
const userIdParams = z.object({ userId: z.string().uuid() });

export function userDto(user: User, membership: Membership | null) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    householdId: membership?.householdId ?? null,
    role: membership?.role ?? null,
  };
}

function sessionDto(session: Session) {
  return {
    id: session.id,
    kind: session.kind,
    expiresAt: session.expiresAt.toISOString(),
  };
}

export function authResponse(
  app: FastifyInstance,
  reply: FastifyReply,
  user: User,
  membership: Membership | null,
  issued: IssuedSession,
) {
  if (issued.kind === "web") {
    reply.setCookie(sessionCookieName(app.config), issued.token, {
      httpOnly: true,
      secure: app.config.cookieSecure,
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(app.config.webSessionTtlMs / 1000),
    });
    return {
      user: userDto(user, membership),
      session: sessionDto(issued.session),
      csrfToken: issued.csrfToken,
    };
  }
  return {
    user: userDto(user, membership),
    session: sessionDto(issued.session),
    tokens: {
      tokenType: "Bearer" as const,
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      accessTokenExpiresAt: issued.session.expiresAt.toISOString(),
      refreshTokenExpiresAt:
        issued.session.refreshExpiresAt?.toISOString() ?? null,
    },
  };
}

export function clientMeta(
  request: FastifyRequest,
  deviceName?: string,
): ClientMeta {
  return {
    userAgent: request.headers["user-agent"],
    ipAddress: request.ip,
    deviceName,
  };
}

/** Per-IP rate limit route config shared by every credential/token endpoint. */
export function rateLimitFor(app: FastifyInstance, keySuffix: string) {
  return {
    rateLimit: {
      max: app.config.loginRateLimit.max,
      timeWindow: app.config.loginRateLimit.windowMs,
      keyGenerator: (request: FastifyRequest) => `${keySuffix}:${request.ip}`,
    },
  };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const limit = (keySuffix: string) => rateLimitFor(app, keySuffix);

  app.get("/api/v1/auth/providers", async () => ({
    localLoginEnabled: app.config.localLoginEnabled,
    oidc: app.config.oidc
      ? { enabled: true, buttonLabel: app.config.oidc.buttonLabel }
      : { enabled: false, buttonLabel: null },
  }));

  app.get("/api/v1/setup/status", async () => ({
    setupRequired: !(await isSetupComplete(app.prisma)),
  }));

  app.post(
    "/api/v1/setup",
    { config: limit("setup") },
    async (request, reply) => {
      const body = parseInput(setupBody, request.body);
      const result = await performSetup(
        app,
        body,
        clientMeta(request, body.deviceName),
      );
      reply.code(201);
      return authResponse(
        app,
        reply,
        result.user,
        result.membership,
        result.issued,
      );
    },
  );

  app.post(
    "/api/v1/auth/login",
    { config: limit("login") },
    async (request, reply) => {
      const body = parseInput(loginBody, request.body);
      if (!app.config.localLoginEnabled) {
        throw errors.forbidden(
          "Password sign-in is disabled on this server.",
          "local_login_disabled",
        );
      }
      const { user, issued, membership } = await loginWithPassword(
        app,
        body,
        clientMeta(request, body.deviceName),
      );
      return authResponse(app, reply, user, membership, issued);
    },
  );

  app.post(
    "/api/v1/auth/refresh",
    { config: limit("refresh") },
    async (request, reply) => {
      const body = parseInput(refreshBody, request.body);
      const { user, issued } = await refreshMobileSession(
        app,
        body.refreshToken,
        clientMeta(request),
      );
      const membership = await app.prisma.membership.findFirst({
        where: { userId: user.id },
      });
      return authResponse(app, reply, user, membership, issued);
    },
  );

  app.post(
    "/api/v1/auth/logout",
    { preHandler: requireAuth },
    async (request, reply) => {
      const auth = request.auth!;
      await revokeSession(app, { id: auth.session.id }, "logout");
      if (auth.via === "cookie") {
        reply.clearCookie(sessionCookieName(app.config), {
          path: "/",
          httpOnly: true,
          secure: app.config.cookieSecure,
          sameSite: "lax",
        });
      }
      return reply.code(204).send();
    },
  );

  // "Sign out everywhere": every session of the caller, current one included.
  app.post(
    "/api/v1/auth/logout-all",
    { preHandler: requireAuth },
    async (request, reply) => {
      const auth = request.auth!;
      const result = await app.prisma.session.updateMany({
        where: { userId: auth.user.id, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: "logout_all" },
      });
      await removePushRegistrations(app.prisma, { userId: auth.user.id });
      app.events.emit("access.changed", { userId: auth.user.id });
      if (auth.via === "cookie") {
        reply.clearCookie(sessionCookieName(app.config), {
          path: "/",
          httpOnly: true,
          secure: app.config.cookieSecure,
          sameSite: "lax",
        });
      }
      return { revoked: result.count };
    },
  );

  app.get(
    "/api/v1/auth/session",
    { preHandler: requireAuth },
    async (request) => {
      const auth = request.auth!;
      return {
        user: userDto(auth.user, auth.membership),
        session: sessionDto(auth.session),
        ...(auth.via === "cookie"
          ? { csrfToken: csrfTokenFor(app.sessionSecret, auth.session.id) }
          : {}),
      };
    },
  );

  app.get(
    "/api/v1/auth/sessions",
    { preHandler: requireAuth },
    async (request) => {
      const auth = request.auth!;
      const now = new Date();
      const sessions = await app.prisma.session.findMany({
        where: {
          userId: auth.user.id,
          revokedAt: null,
          OR: [
            { kind: "web", expiresAt: { gt: now } },
            { kind: "mobile", refreshExpiresAt: { gt: now } },
          ],
        },
        orderBy: [{ lastUsedAt: "desc" }, { id: "asc" }],
        take: 200,
      });
      return {
        sessions: sessions.map((session) => ({
          id: session.id,
          kind: session.kind,
          deviceName: session.deviceName,
          userAgent: session.userAgent,
          ipAddress: session.ipAddress,
          createdAt: session.createdAt.toISOString(),
          lastUsedAt: session.lastUsedAt.toISOString(),
          expiresAt: (
            session.refreshExpiresAt ?? session.expiresAt
          ).toISOString(),
          current: session.id === auth.session.id,
        })),
      };
    },
  );

  app.delete(
    "/api/v1/auth/sessions/:id",
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = parseInput(idParams, request.params);
      const auth = request.auth!;
      const revoked = await revokeSession(
        app,
        { id, userId: auth.user.id },
        "user_revoked",
      );
      if (!revoked)
        throw errors.notFound("Session not found.", "session_not_found");
      return reply.code(204).send();
    },
  );

  // Owners/admins can revoke every session of another household member
  // (disabled or compromised accounts). Admins cannot act on admins/owners.
  app.delete(
    "/api/v1/users/:userId/sessions",
    { preHandler: requireAction("member.manage") },
    async (request) => {
      const { userId } = parseInput(userIdParams, request.params);
      const auth = request.auth!;
      const target = await app.prisma.membership.findFirst({
        where: { userId, householdId: auth.membership!.householdId },
      });
      if (!target) throw errors.notFound("User not found.", "user_not_found");
      if (
        userId !== auth.user.id &&
        !canManageMember(auth.membership!.role, target.role)
      ) {
        throw errors.forbidden(
          "You cannot manage sessions of this member.",
          "insufficient_role",
        );
      }
      const result = await app.prisma.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: "admin_revoked" },
      });
      await removePushRegistrations(app.prisma, { userId });
      app.events.emit("access.changed", { userId });
      return { revoked: result.count };
    },
  );
}
