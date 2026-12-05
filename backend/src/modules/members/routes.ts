import { removePushRegistrations } from "../notifications/registrations.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { errors } from "../../errors.js";
import { parseInput } from "../../http.js";
import { requireAction, requireAuth } from "../auth/guards.js";
import {
  hashPassword,
  validatePassword,
  verifyPassword,
} from "../auth/password.js";
import { rateLimitFor } from "../auth/routes.js";
import {
  changeRole,
  leaveHousehold,
  listMembers,
  removeMember,
  setMemberDisabled,
  transferOwnership,
} from "./service.js";

const userParams = z.object({ userId: z.string().uuid() });
const roleBody = z.object({ role: z.enum(["admin", "editor", "viewer"]) });
const transferBody = z.object({
  userId: z.string().uuid(),
  demoteTo: z.enum(["admin", "editor", "viewer"]).default("admin"),
});
const passwordBody = z.object({
  currentPassword: z.string().max(1024).optional(),
  newPassword: z.string().min(1).max(1024),
});

export async function memberRoutes(app: FastifyInstance): Promise<void> {
  const manage = requireAction("member.manage");

  app.get("/api/v1/members", { preHandler: manage }, async (request) => ({
    members: await listMembers(app, request.auth!.membership!.householdId),
  }));

  app.patch(
    "/api/v1/members/:userId",
    { preHandler: manage },
    async (request, reply) => {
      const { userId } = parseInput(userParams, request.params);
      const { role } = parseInput(roleBody, request.body);
      await changeRole(app, request.auth!, userId, role);
      return reply.code(204).send();
    },
  );

  for (const [segment, disabled] of [
    ["disable", true],
    ["enable", false],
  ] as const) {
    app.post(
      `/api/v1/members/:userId/${segment}`,
      { preHandler: manage },
      async (request, reply) => {
        const { userId } = parseInput(userParams, request.params);
        await setMemberDisabled(app, request.auth!, userId, disabled);
        return reply.code(204).send();
      },
    );
  }

  app.delete(
    "/api/v1/members/:userId",
    { preHandler: manage },
    async (request, reply) => {
      const { userId } = parseInput(userParams, request.params);
      await removeMember(app, request.auth!, userId);
      return reply.code(204).send();
    },
  );

  app.post(
    "/api/v1/members/transfer-ownership",
    { preHandler: requireAction("ownership.transfer") },
    async (request, reply) => {
      const body = parseInput(transferBody, request.body);
      await transferOwnership(app, request.auth!, body.userId, body.demoteTo);
      return reply.code(204).send();
    },
  );

  app.post(
    "/api/v1/members/me/leave",
    { preHandler: requireAction("household.read") },
    async (request, reply) => {
      await leaveHousehold(app, request.auth!);
      return reply.code(204).send();
    },
  );

  // Self-service password change: revokes every other session of the caller.
  app.post(
    "/api/v1/auth/password",
    {
      preHandler: requireAuth,
      config: rateLimitFor(app, "password-change"),
    },
    async (request, reply) => {
      const body = parseInput(passwordBody, request.body);
      const { user, session } = request.auth!;
      if (user.passwordHash) {
        const ok =
          body.currentPassword !== undefined &&
          (await verifyPassword(user.passwordHash, body.currentPassword));
        if (!ok) {
          throw errors.forbidden(
            "The current password is incorrect.",
            "invalid_current_password",
          );
        }
      }
      const issues = validatePassword(body.newPassword, {
        email: user.email,
        displayName: user.displayName,
      });
      if (issues.length > 0) {
        throw errors.validation("Password does not meet the policy.", {
          password: issues,
        });
      }
      const passwordHash = await hashPassword(body.newPassword);
      await app.prisma.$transaction([
        app.prisma.user.update({
          where: { id: user.id },
          data: { passwordHash },
        }),
        app.prisma.session.updateMany({
          where: { userId: user.id, revokedAt: null, id: { not: session.id } },
          data: { revokedAt: new Date(), revokedReason: "password_changed" },
        }),
      ]);
      await removePushRegistrations(app.prisma, {
        userId: user.id,
        exceptSessionId: session.id,
      });
      app.events.emit("access.changed", { userId: user.id });
      return reply.code(204).send();
    },
  );
}
