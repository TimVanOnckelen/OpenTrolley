import type {
  Invitation,
  Membership,
  Prisma,
  PrismaClient,
  Role,
  User,
} from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";

import { errors } from "../../errors.js";
import { canGrantRole } from "../auth/policy.js";
import { hashPassword, validatePassword } from "../auth/password.js";
import {
  type ClientMeta,
  type IssuedSession,
  issueSession,
  normalizeEmail,
} from "../auth/service.js";
import { generateToken, hashToken } from "../auth/tokens.js";

export type InvitationStatus = "active" | "expired" | "revoked" | "exhausted";

export function invitationStatus(
  invitation: Pick<
    Invitation,
    "revokedAt" | "expiresAt" | "useCount" | "maxUses"
  >,
  now = new Date(),
): InvitationStatus {
  if (invitation.revokedAt) return "revoked";
  if (invitation.expiresAt <= now) return "expired";
  if (invitation.useCount >= invitation.maxUses) return "exhausted";
  return "active";
}

export function invitationDto(invitation: Invitation) {
  return {
    id: invitation.id,
    role: invitation.role,
    label: invitation.label,
    maxUses: invitation.maxUses,
    useCount: invitation.useCount,
    expiresAt: invitation.expiresAt.toISOString(),
    revokedAt: invitation.revokedAt?.toISOString() ?? null,
    createdAt: invitation.createdAt.toISOString(),
    createdById: invitation.createdById,
    status: invitationStatus(invitation),
  };
}

export function publicBaseUrl(request: FastifyRequest): string {
  const configured = request.server.config.publicUrl;
  return (configured ?? `${request.protocol}://${request.host}`).replace(
    /\/+$/,
    "",
  );
}

/** Shareable link plus the string to encode in a QR code (an app deep link). */
export function invitationLinks(baseUrl: string, token: string) {
  return {
    url: `${baseUrl}/invite/${token}`,
    qrPayload: `opentrolley://invite?server=${encodeURIComponent(baseUrl)}&token=${encodeURIComponent(token)}`,
  };
}

const invalid = () =>
  errors.notFound(
    "This invitation is invalid, expired, revoked or already used.",
    "invitation_invalid",
  );

export async function createInvitation(
  app: FastifyInstance,
  actor: { userId: string; householdId: string; role: Role },
  input: {
    role: Role;
    maxUses: number;
    expiresInHours: number;
    label?: string | undefined;
  },
): Promise<{ invitation: Invitation; token: string }> {
  if (!canGrantRole(actor.role, input.role)) {
    throw errors.forbidden(
      "You cannot invite members with this role.",
      "role_not_grantable",
    );
  }
  const token = generateToken("oti");
  const invitation = await app.prisma.invitation.create({
    data: {
      householdId: actor.householdId,
      createdById: actor.userId,
      tokenHash: hashToken(token),
      role: input.role,
      label: input.label ?? null,
      maxUses: input.maxUses,
      expiresAt: new Date(Date.now() + input.expiresInHours * 3_600_000),
    },
  });
  return { invitation, token };
}

export async function listInvitations(
  prisma: PrismaClient,
  householdId: string,
): Promise<Invitation[]> {
  return prisma.invitation.findMany({
    where: { householdId },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: 200,
  });
}

export async function revokeInvitation(
  prisma: PrismaClient,
  householdId: string,
  id: string,
): Promise<void> {
  const existing = await prisma.invitation.findFirst({
    where: { id, householdId },
  });
  if (!existing)
    throw errors.notFound("Invitation not found.", "invitation_not_found");
  await prisma.invitation.updateMany({
    where: { id, householdId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** Read-only check used by the invite page before the user fills in a form. */
export async function previewInvitation(
  prisma: PrismaClient,
  token: string,
): Promise<{ role: Role; householdName: string }> {
  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { household: true },
  });
  if (!invitation || invitationStatus(invitation) !== "active") {
    throw invalid();
  }
  return { role: invitation.role, householdName: invitation.household.name };
}

/** Consumes one use atomically; throws when expired, revoked or exhausted. */
export async function consumeInvitation(
  tx: Prisma.TransactionClient,
  tokenHash: string,
): Promise<{ id: string; householdId: string; role: Role }> {
  const rows = await tx.$queryRaw<
    { id: string; householdId: string; role: Role }[]
  >`UPDATE "invitations" SET "useCount" = "useCount" + 1
    WHERE "tokenHash" = ${tokenHash}
      AND "revokedAt" IS NULL
      AND "expiresAt" > now()
      AND "useCount" < "maxUses"
      -- The issuer must still be an active member allowed to grant the role, so
      -- demoting or removing an admin also kills the invitations they issued.
      AND EXISTS (
        SELECT 1 FROM "memberships" m
        JOIN "users" u ON u."id" = m."userId"
        WHERE m."userId" = "invitations"."createdById"
          AND m."householdId" = "invitations"."householdId"
          AND u."disabledAt" IS NULL
          AND (m."role"::text = 'owner'
            OR (m."role"::text = 'admin'
              AND "invitations"."role"::text IN ('editor', 'viewer')))
      )
    RETURNING "id", "householdId", "role"::text AS "role"`;
  const row = rows[0];
  if (!row) throw invalid();
  return row;
}

/** Creates the user + membership for a consumed invitation. */
export async function provisionMember(
  tx: Prisma.TransactionClient,
  invite: { householdId: string; role: Role },
  input: { email: string; displayName: string; passwordHash: string | null },
): Promise<{ user: User; membership: Membership }> {
  try {
    const user = await tx.user.create({
      data: {
        email: input.email,
        displayName: input.displayName,
        passwordHash: input.passwordHash,
      },
    });
    const membership = await tx.membership.create({
      data: {
        householdId: invite.householdId,
        userId: user.id,
        role: invite.role,
      },
    });
    return { user, membership };
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      throw errors.conflict(
        "email_taken",
        "An account with this email already exists. Sign in instead, or ask an administrator for help.",
      );
    }
    throw error;
  }
}

export async function redeemInvitationLocal(
  app: FastifyInstance,
  input: {
    token: string;
    email: string;
    password: string;
    displayName: string;
    client: "web" | "mobile";
  },
  meta: ClientMeta,
): Promise<{ user: User; membership: Membership; issued: IssuedSession }> {
  if (!app.config.localLoginEnabled) {
    throw errors.forbidden(
      "Password accounts are disabled on this server; use single sign-on.",
      "local_login_disabled",
    );
  }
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
  // Cheap pre-check so an obviously dead token never costs an Argon2 hash.
  await previewInvitation(app.prisma, input.token);
  const passwordHash = await hashPassword(input.password);
  const result = await app.prisma.$transaction(async (tx) => {
    const invite = await consumeInvitation(tx, hashToken(input.token));
    const { user, membership } = await provisionMember(tx, invite, {
      email,
      displayName: input.displayName,
      passwordHash,
    });
    const issued = await issueSession(app, tx, user.id, input.client, meta);
    return { user, membership, issued };
  });
  app.events.emit("member.joined", {
    householdId: result.membership.householdId,
    userId: result.user.id,
  });
  return result;
}
