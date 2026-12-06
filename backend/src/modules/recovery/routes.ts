import { removePushRegistrations } from "../notifications/registrations.js";
import type { RecoveryGrant } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { errors } from "../../errors.js";
import { parseInput } from "../../http.js";
import { requireAction } from "../auth/guards.js";
import { hashPassword, validatePassword } from "../auth/password.js";
import { rateLimitFor } from "../auth/routes.js";
import { canManageMember } from "../auth/policy.js";
import { generateToken, hashToken } from "../auth/tokens.js";
import { publicBaseUrl } from "../invitations/service.js";
import { assertCanManage, loadMember } from "../members/service.js";
import { perUserLimit } from "../auth/limits.js";

const userParams = z.object({ userId: z.string().uuid() });
const idParams = z.object({ id: z.string().uuid() });
const createBody = z.object({
  expiresInHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 7)
    .default(24),
});
const redeemBody = z.object({
  token: z.string().min(8).max(256),
  password: z.string().min(1).max(1024),
});

type GrantStatus = "active" | "used" | "revoked" | "expired";

function grantStatus(grant: RecoveryGrant, now = new Date()): GrantStatus {
  if (grant.usedAt) return "used";
  if (grant.revokedAt) return "revoked";
  if (grant.expiresAt <= now) return "expired";
  return "active";
}

function grantDto(grant: RecoveryGrant & { user: { displayName: string } }) {
  return {
    id: grant.id,
    userId: grant.userId,
    displayName: grant.user.displayName,
    expiresAt: grant.expiresAt.toISOString(),
    createdAt: grant.createdAt.toISOString(),
    usedAt: grant.usedAt?.toISOString() ?? null,
    revokedAt: grant.revokedAt?.toISOString() ?? null,
    createdById: grant.createdById,
    status: grantStatus(grant),
  };
}

const invalid = () =>
  errors.notFound(
    "This recovery link is invalid, expired, revoked or already used.",
    "recovery_invalid",
  );

export async function recoveryRoutes(app: FastifyInstance): Promise<void> {
  const guard = requireAction("recovery.manage");

  app.post(
    "/api/v1/members/:userId/recovery-links",
    { preHandler: [guard, perUserLimit(app, "recovery-create", 30)] },
    async (request, reply) => {
      const { userId } = parseInput(userParams, request.params);
      const { expiresInHours } = parseInput(createBody, request.body);
      const auth = request.auth!;
      const target = await loadMember(app, auth, userId);
      assertCanManage(auth, target);
      if (target.user.disabledAt) {
        throw errors.conflict(
          "member_disabled",
          "Enable the account before issuing a recovery link.",
        );
      }
      const token = generateToken("otx");
      const now = new Date();
      const grant = await app.prisma.$transaction(async (tx) => {
        // A new link supersedes any earlier unused one for the same member.
        await tx.recoveryGrant.updateMany({
          where: { userId, usedAt: null, revokedAt: null },
          data: { revokedAt: now },
        });
        return tx.recoveryGrant.create({
          data: {
            householdId: auth.membership!.householdId,
            userId,
            createdById: auth.user.id,
            tokenHash: hashToken(token),
            expiresAt: new Date(now.getTime() + expiresInHours * 3_600_000),
          },
          include: { user: { select: { displayName: true } } },
        });
      });
      reply.code(201);
      return {
        recoveryLink: grantDto(grant),
        token,
        url: `${publicBaseUrl(request)}/recover/${token}`,
      };
    },
  );

  app.get("/api/v1/recovery-links", { preHandler: guard }, async (request) => {
    const grants = await app.prisma.recoveryGrant.findMany({
      where: { householdId: request.auth!.membership!.householdId },
      include: { user: { select: { displayName: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 200,
    });
    return { recoveryLinks: grants.map(grantDto) };
  });

  app.delete(
    "/api/v1/recovery-links/:id",
    { preHandler: guard },
    async (request, reply) => {
      const { id } = parseInput(idParams, request.params);
      const householdId = request.auth!.membership!.householdId;
      const grant = await app.prisma.recoveryGrant.findFirst({
        where: { id, householdId },
      });
      if (!grant) {
        throw errors.notFound(
          "Recovery link not found.",
          "recovery_link_not_found",
        );
      }
      await app.prisma.recoveryGrant.updateMany({
        where: { id, householdId, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return reply.code(204).send();
    },
  );

  // Public, token-authenticated. Single use: the claim below is atomic.
  app.post(
    "/api/v1/recovery/redeem",
    { config: rateLimitFor(app, "recovery-redeem") },
    async (request, reply) => {
      const body = parseInput(redeemBody, request.body);
      const tokenHash = hashToken(body.token);
      const grant = await app.prisma.recoveryGrant.findUnique({
        where: { tokenHash },
        include: { user: { include: { memberships: true } } },
      });
      if (
        !grant ||
        grantStatus(grant) !== "active" ||
        grant.user.disabledAt ||
        grant.user.memberships.length === 0
      ) {
        throw invalid();
      }
      // The issuer must still be allowed to manage this member: a link issued
      // for an editor must not reset an account that was promoted since.
      const issuer = grant.createdById
        ? await app.prisma.membership.findFirst({
            where: {
              userId: grant.createdById,
              householdId: grant.householdId,
              user: { disabledAt: null },
            },
          })
        : null;
      if (
        !issuer ||
        !canManageMember(issuer.role, grant.user.memberships[0]!.role)
      ) {
        throw invalid();
      }
      // Validate before claiming so a rejected weak password does not burn the link.
      const issues = validatePassword(body.password, {
        email: grant.user.email,
        displayName: grant.user.displayName,
      });
      if (issues.length > 0) {
        throw errors.validation("Password does not meet the policy.", {
          password: issues,
        });
      }
      const passwordHash = await hashPassword(body.password);
      const now = new Date();
      await app.prisma.$transaction(async (tx) => {
        const claimed = await tx.recoveryGrant.updateMany({
          where: {
            tokenHash,
            usedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { usedAt: now },
        });
        if (claimed.count !== 1) throw invalid();
        await tx.user.update({
          where: { id: grant.userId },
          data: { passwordHash },
        });
        await tx.session.updateMany({
          where: { userId: grant.userId, revokedAt: null },
          data: { revokedAt: now, revokedReason: "account_recovered" },
        });
        await removePushRegistrations(tx, { userId: grant.userId });
      });
      app.events.emit("access.changed", { userId: grant.userId });
      return reply.code(204).send();
    },
  );
}
