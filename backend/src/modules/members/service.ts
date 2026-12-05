import type { Membership, Prisma, Role, User } from "@prisma/client";
import type { FastifyInstance } from "fastify";

import { errors } from "../../errors.js";
import { removePushRegistrations } from "../notifications/registrations.js";
import { canGrantRole, canManageMember } from "../auth/policy.js";
import type { AuthContext } from "../auth/service.js";

type MemberRow = Membership & {
  user: User & { _count: { externalIdentities: number } };
};

export function memberDto(row: MemberRow) {
  return {
    userId: row.userId,
    email: row.user.email,
    displayName: row.user.displayName,
    role: row.role,
    status: row.user.disabledAt ? ("disabled" as const) : ("active" as const),
    disabledAt: row.user.disabledAt?.toISOString() ?? null,
    joinedAt: row.createdAt.toISOString(),
    hasPassword: row.user.passwordHash !== null,
    oidcLinked: row.user._count.externalIdentities > 0,
  };
}

const memberInclude = {
  user: { include: { _count: { select: { externalIdentities: true } } } },
} satisfies Prisma.MembershipInclude;

export async function listMembers(app: FastifyInstance, householdId: string) {
  const rows = await app.prisma.membership.findMany({
    where: { householdId },
    include: memberInclude,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return rows.map(memberDto);
}

/** Loads a member of the actor's household (404 for any other household). */
export async function loadMember(
  app: FastifyInstance,
  auth: AuthContext,
  userId: string,
): Promise<MemberRow> {
  const row = await app.prisma.membership.findFirst({
    where: { userId, householdId: auth.membership!.householdId },
    include: memberInclude,
  });
  if (!row) throw errors.notFound("Member not found.", "member_not_found");
  return row;
}

/** Throws unless the actor may administer `target` (never self, never owners). */
export function assertCanManage(
  auth: AuthContext,
  target: { userId: string; role: Role },
): void {
  if (target.role === "owner") {
    throw errors.forbidden(
      "Owners cannot be changed here; transfer ownership first.",
      "owner_protected",
    );
  }
  if (target.userId === auth.user.id) {
    throw errors.forbidden(
      "You cannot do this to your own account.",
      "self_action_forbidden",
    );
  }
  if (!canManageMember(auth.membership!.role, target.role)) {
    throw errors.forbidden(
      "Your role does not allow managing this member.",
      "insufficient_role",
    );
  }
}

export async function changeRole(
  app: FastifyInstance,
  auth: AuthContext,
  userId: string,
  role: Role,
): Promise<void> {
  const target = await loadMember(app, auth, userId);
  assertCanManage(auth, target);
  if (!canGrantRole(auth.membership!.role, role)) {
    throw errors.forbidden("You cannot grant this role.", "role_not_grantable");
  }
  // Compare-and-swap on the role we authorised against.
  await app.prisma.$transaction(async (tx) => {
    const result = await tx.membership.updateMany({
      where: { id: target.id, role: target.role },
      data: { role },
    });
    if (result.count !== 1) {
      throw errors.conflict(
        "member_changed",
        "The member was changed concurrently; reload and retry.",
      );
    }
    // Pending recovery links were issued under the old role.
    await tx.recoveryGrant.updateMany({
      where: { userId, usedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
  app.events.emit("access.changed", { userId });
}

const REVOKED_REASON_DISABLED = "account_disabled";

export async function setMemberDisabled(
  app: FastifyInstance,
  auth: AuthContext,
  userId: string,
  disabled: boolean,
): Promise<void> {
  const target = await loadMember(app, auth, userId);
  assertCanManage(auth, target);
  const now = new Date();
  await app.prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { disabledAt: disabled ? now : null },
    });
    if (disabled) {
      // AUTH-10: disabling revokes sessions but keeps authorship history.
      await removePushRegistrations(tx, { userId });
      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now, revokedReason: REVOKED_REASON_DISABLED },
      });
      await tx.recoveryGrant.updateMany({
        where: { userId, usedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
    }
  });
  app.events.emit("access.changed", { userId });
}

/**
 * Ends a user's membership. The user row is kept (so activity attribution keeps
 * its display name) but is disabled, loses credentials and releases its email.
 */
export async function removeMembership(
  app: FastifyInstance,
  membership: Pick<Membership, "id" | "userId">,
): Promise<void> {
  const now = new Date();
  await app.prisma.$transaction(async (tx) => {
    await tx.session.updateMany({
      where: { userId: membership.userId, revokedAt: null },
      data: { revokedAt: now, revokedReason: "membership_removed" },
    });
    await removePushRegistrations(tx, { userId: membership.userId });
    await tx.recoveryGrant.updateMany({
      where: { userId: membership.userId, usedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.externalIdentity.deleteMany({
      where: { userId: membership.userId },
    });
    await tx.membership.delete({ where: { id: membership.id } });
    await tx.user.update({
      where: { id: membership.userId },
      data: {
        disabledAt: now,
        passwordHash: null,
        email: `removed+${membership.userId}@removed.invalid`,
      },
    });
  });
  app.events.emit("access.changed", { userId: membership.userId });
}

export async function removeMember(
  app: FastifyInstance,
  auth: AuthContext,
  userId: string,
): Promise<void> {
  const target = await loadMember(app, auth, userId);
  assertCanManage(auth, target);
  await removeMembership(app, target);
}

export async function leaveHousehold(
  app: FastifyInstance,
  auth: AuthContext,
): Promise<void> {
  const membership = auth.membership!;
  if (membership.role === "owner") {
    throw errors.conflict(
      "final_owner",
      "The owner cannot leave. Transfer ownership to another member first.",
    );
  }
  await removeMembership(app, membership);
}

export async function transferOwnership(
  app: FastifyInstance,
  auth: AuthContext,
  targetUserId: string,
  demoteTo: Role,
): Promise<void> {
  const householdId = auth.membership!.householdId;
  if (targetUserId === auth.user.id) {
    throw errors.validation("Choose a different member to become owner.");
  }
  const target = await loadMember(app, auth, targetUserId);
  if (target.user.disabledAt) {
    throw errors.conflict(
      "member_disabled",
      "Ownership can only be transferred to an active member.",
    );
  }
  await app.prisma.$transaction(async (tx) => {
    // The owner demotion is a compare-and-swap, so of several concurrent
    // transfers exactly one wins and the household never ends up ownerless
    // or with two owners.
    const demoted = await tx.membership.updateMany({
      where: { householdId, userId: auth.user.id, role: "owner" },
      data: { role: demoteTo },
    });
    if (demoted.count !== 1) {
      throw errors.conflict(
        "ownership_changed",
        "Ownership has changed; reload and retry.",
      );
    }
    const promoted = await tx.membership.updateMany({
      where: {
        id: target.id,
        householdId,
        role: { not: "owner" },
        user: { disabledAt: null },
      },
      data: { role: "owner" },
    });
    if (promoted.count !== 1) {
      throw errors.conflict(
        "member_changed",
        "The member was changed concurrently; reload and retry.",
      );
    }
    await tx.recoveryGrant.updateMany({
      where: { userId: targetUserId, usedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
  app.events.emit("access.changed", { userId: targetUserId });
  app.events.emit("access.changed", { userId: auth.user.id });
}
