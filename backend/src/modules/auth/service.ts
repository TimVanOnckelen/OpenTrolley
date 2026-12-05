import type {
  Membership,
  Prisma,
  PrismaClient,
  Role,
  Session,
  SessionKind,
  User,
} from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";

import type { Config } from "../../config.js";
import { removePushRegistrations } from "../notifications/registrations.js";
import { errors } from "../../errors.js";
import { seedCategories } from "../categories/service.js";
import { hashPassword, validatePassword, verifyPassword } from "./password.js";
import { csrfTokenFor, generateToken, hashToken, safeEqual } from "./tokens.js";

export const SESSION_COOKIE = "ot_session";
export const SECURE_SESSION_COOKIE = "__Host-ot_session";
export const CSRF_HEADER = "x-csrf-token";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const LAST_USED_THROTTLE_MS = 60_000;

declare module "fastify" {
  interface FastifyInstance {
    config: Config;
    sessionSecret: string;
  }
}

export type AuthContext = {
  user: User;
  session: Session;
  via: "cookie" | "bearer";
  membership: Membership | null;
};

export type ClientMeta = {
  userAgent?: string | undefined;
  ipAddress?: string | undefined;
  deviceName?: string | undefined;
};

export type IssuedSession =
  | { kind: "web"; session: Session; token: string; csrfToken: string }
  | {
      kind: "mobile";
      session: Session;
      accessToken: string;
      refreshToken: string;
    };

export function sessionCookieName(config: Config): string {
  return config.cookieSecure ? SECURE_SESSION_COOKIE : SESSION_COOKIE;
}

function readCookie(
  request: FastifyRequest,
  config: Config,
): string | undefined {
  const value = (request.cookies as Record<string, string | undefined>)[
    sessionCookieName(config)
  ];
  return value && value.length > 0 ? value : undefined;
}

function bearerToken(request: FastifyRequest): string | undefined {
  const header = request.headers.authorization;
  if (!header) return undefined;
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match?.[1];
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function issueSession(
  app: FastifyInstance,
  db: PrismaClient | Prisma.TransactionClient,
  userId: string,
  client: "web" | "mobile",
  meta: ClientMeta,
): Promise<IssuedSession> {
  const now = Date.now();
  const base = {
    userId,
    userAgent: meta.userAgent?.slice(0, 255),
    ipAddress: meta.ipAddress,
    deviceName: meta.deviceName?.slice(0, 100),
  };
  if (client === "web") {
    const token = generateToken("ots");
    const session = await db.session.create({
      data: {
        ...base,
        kind: "web",
        tokenHash: hashToken(token),
        expiresAt: new Date(now + app.config.webSessionTtlMs),
      },
    });
    return {
      kind: "web",
      session,
      token,
      csrfToken: csrfTokenFor(app.sessionSecret, session.id),
    };
  }
  const accessToken = generateToken("ots");
  const refreshToken = generateToken("otr");
  const session = await db.session.create({
    data: {
      ...base,
      kind: "mobile",
      tokenHash: hashToken(accessToken),
      expiresAt: new Date(now + app.config.accessTokenTtlMs),
      refreshTokenHash: hashToken(refreshToken),
      refreshExpiresAt: new Date(now + app.config.refreshTokenTtlMs),
    },
  });
  return { kind: "mobile", session, accessToken, refreshToken };
}

export async function loginWithPassword(
  app: FastifyInstance,
  input: { email: string; password: string; client: "web" | "mobile" },
  meta: ClientMeta,
): Promise<{
  user: User;
  issued: IssuedSession;
  membership: Membership | null;
}> {
  const user = await app.prisma.user.findUnique({
    where: { email: normalizeEmail(input.email) },
    include: { memberships: true },
  });
  const valid = await verifyPassword(user?.passwordHash, input.password);
  if (!user || !valid || user.disabledAt) {
    throw errors.unauthorized(
      "Invalid email or password.",
      "invalid_credentials",
    );
  }
  const issued = await issueSession(
    app,
    app.prisma,
    user.id,
    input.client,
    meta,
  );
  return { user, issued, membership: user.memberships[0] ?? null };
}

export async function refreshMobileSession(
  app: FastifyInstance,
  refreshToken: string,
  meta: ClientMeta,
): Promise<{ user: User; issued: Extract<IssuedSession, { kind: "mobile" }> }> {
  const invalid = () =>
    errors.unauthorized(
      "Refresh token is invalid or expired.",
      "invalid_refresh_token",
    );
  const hash = hashToken(refreshToken);
  const now = new Date();

  const reused = await app.prisma.session.findUnique({
    where: { previousRefreshTokenHash: hash },
  });
  if (reused) {
    // A rotated-out refresh token was presented again: assume theft and kill the session.
    await app.prisma.session.updateMany({
      where: { id: reused.id, revokedAt: null },
      data: { revokedAt: now, revokedReason: "refresh_token_reuse" },
    });
    await removePushRegistrations(app.prisma, { sessionId: reused.id });
    app.events.emit("access.changed", {
      userId: reused.userId,
      sessionId: reused.id,
    });
    app.log.warn(
      { sessionId: reused.id, userId: reused.userId },
      "refresh token reuse detected; session revoked",
    );
    throw invalid();
  }

  const session = await app.prisma.session.findUnique({
    where: { refreshTokenHash: hash },
    include: { user: true },
  });
  if (
    !session ||
    session.kind !== "mobile" ||
    session.revokedAt ||
    !session.refreshExpiresAt ||
    session.refreshExpiresAt <= now ||
    session.user.disabledAt
  ) {
    throw invalid();
  }

  const accessToken = generateToken("ots");
  const newRefreshToken = generateToken("otr");
  // Compare-and-swap on the old refresh hash so concurrent refreshes cannot both win.
  const updated = await app.prisma.session.updateMany({
    where: { id: session.id, refreshTokenHash: hash, revokedAt: null },
    data: {
      tokenHash: hashToken(accessToken),
      expiresAt: new Date(now.getTime() + app.config.accessTokenTtlMs),
      refreshTokenHash: hashToken(newRefreshToken),
      previousRefreshTokenHash: hash,
      refreshExpiresAt: new Date(now.getTime() + app.config.refreshTokenTtlMs),
      lastUsedAt: now,
      ipAddress: meta.ipAddress ?? session.ipAddress,
      userAgent: meta.userAgent?.slice(0, 255) ?? session.userAgent,
    },
  });
  if (updated.count !== 1) throw invalid();
  const fresh = await app.prisma.session.findUniqueOrThrow({
    where: { id: session.id },
  });
  return {
    user: session.user,
    issued: {
      kind: "mobile",
      session: fresh,
      accessToken,
      refreshToken: newRefreshToken,
    },
  };
}

/** Resolves and validates the caller's session. Throws 401/403 AppErrors. */
export async function authenticate(
  request: FastifyRequest,
): Promise<AuthContext> {
  const app = request.server;
  const bearer = bearerToken(request);
  const cookie = bearer ? undefined : readCookie(request, app.config);
  const token = bearer ?? cookie;
  if (!token) throw errors.unauthorized();
  const context = await authenticateToken(
    app,
    token,
    bearer ? "bearer" : "cookie",
  );

  if (
    context.via === "cookie" &&
    !SAFE_METHODS.has(request.method.toUpperCase())
  ) {
    const header = request.headers[CSRF_HEADER];
    const supplied = Array.isArray(header) ? header[0] : header;
    const expected = csrfTokenFor(app.sessionSecret, context.session.id);
    if (!supplied || !safeEqual(supplied, expected)) {
      throw errors.forbidden("Missing or invalid CSRF token.", "csrf_invalid");
    }
  }
  return context;
}

/** Validates a raw session token (cookie value or bearer access token). */
export async function authenticateToken(
  app: FastifyInstance,
  token: string,
  via: "cookie" | "bearer",
): Promise<AuthContext> {
  const session = await app.prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { memberships: true } } },
  });
  const now = Date.now();
  const expectedKind: SessionKind = via === "bearer" ? "mobile" : "web";
  if (
    !session ||
    session.kind !== expectedKind ||
    session.revokedAt ||
    session.expiresAt.getTime() <= now ||
    (session.kind === "web" &&
      session.lastUsedAt.getTime() + app.config.webSessionIdleMs <= now) ||
    session.user.disabledAt
  ) {
    throw errors.unauthorized(
      "Session is invalid or has expired.",
      "invalid_session",
    );
  }

  if (now - session.lastUsedAt.getTime() > LAST_USED_THROTTLE_MS) {
    // Best effort; failure to bump lastUsedAt must not fail the request.
    app.prisma.session
      .update({
        where: { id: session.id },
        data: { lastUsedAt: new Date(now) },
      })
      .catch((error: unknown) =>
        app.log.warn({ err: error }, "failed to update session lastUsedAt"),
      );
  }

  const { user: userWithMemberships, ...sessionOnly } = session;
  const { memberships, ...user } = userWithMemberships;
  return {
    user,
    session: sessionOnly,
    via,
    membership: memberships[0] ?? null,
  };
}

export function sessionTokenFromCookies(
  cookies: Record<string, string | undefined>,
  config: Config,
): string | undefined {
  const value = cookies[sessionCookieName(config)];
  return value && value.length > 0 ? value : undefined;
}

export async function revokeSession(
  app: FastifyInstance,
  where: { id: string; userId?: string },
  reason: string,
): Promise<boolean> {
  const result = await app.prisma.session.updateMany({
    where: { ...where, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason },
  });
  if (result.count > 0) {
    await removePushRegistrations(app.prisma, { sessionId: where.id });
    app.events.emit("access.changed", {
      userId: where.userId ?? "",
      sessionId: where.id,
    });
  }
  return result.count > 0;
}

export type SetupInput = {
  email: string;
  password: string;
  displayName: string;
  householdName: string;
  client: "web" | "mobile";
};

export async function isSetupComplete(prisma: PrismaClient): Promise<boolean> {
  return (await prisma.serverState.findUnique({ where: { id: 1 } })) !== null;
}

/**
 * Claims a fresh server. The primary-key insert of the singleton `server_state`
 * row is the atomic claim: concurrent transactions serialize on it and exactly
 * one commits; the rest fail with a unique violation and get 409.
 */
export async function performSetup(
  app: FastifyInstance,
  input: SetupInput,
  meta: ClientMeta,
): Promise<{
  user: User;
  membership: Membership;
  household: { id: string; name: string };
  issued: IssuedSession;
}> {
  const email = normalizeEmail(input.email);
  const issues = validatePassword(input.password, {
    email,
    displayName: input.displayName,
  });
  if (issues.length > 0) {
    throw errors.validation("Password does not meet the policy.", {
      password: issues,
    });
  }
  const alreadyDone = () =>
    errors.conflict(
      "setup_already_completed",
      "This server has already been set up.",
    );
  if (await isSetupComplete(app.prisma)) throw alreadyDone();

  const passwordHash = await hashPassword(input.password);
  try {
    return await app.prisma.$transaction(async (tx) => {
      await tx.serverState.create({ data: { id: 1 } });
      const household = await tx.household.create({
        data: { name: input.householdName },
      });
      await seedCategories(tx, household.id);
      const user = await tx.user.create({
        data: { email, displayName: input.displayName, passwordHash },
      });
      const membership = await tx.membership.create({
        data: {
          householdId: household.id,
          userId: user.id,
          role: "owner" satisfies Role,
        },
      });
      const issued = await issueSession(app, tx, user.id, input.client, meta);
      return {
        user,
        membership,
        household: { id: household.id, name: household.name },
        issued,
      };
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") throw alreadyDone();
    throw error;
  }
}
