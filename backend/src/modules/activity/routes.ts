import type { Prisma } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { errors } from "../../errors.js";
import { parseInput } from "../../http.js";
import { requireAction } from "../auth/guards.js";
import { actorOf, seqString, uuidSchema } from "../common/core.js";

const query = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z
    .string()
    .regex(/^\d{1,18}$/)
    .optional(),
  listId: uuidSchema.optional(),
  targetType: z.enum(["list", "item", "category"]).optional(),
});

export async function activityRoutes(app: FastifyInstance): Promise<void> {
  // Every household member may read activity (SPEC 5.3). Summaries are written
  // without notes, so there is nothing to redact per role.
  app.get(
    "/api/v1/activity",
    { preHandler: requireAction("activity.read") },
    async (request) => {
      const actor = actorOf(request);
      const { limit, cursor, listId, targetType } = parseInput(
        query,
        request.query,
      );
      if (cursor === "0") throw errors.validation("Invalid cursor.");
      const where: Prisma.ActivityEventWhereInput = {
        householdId: actor.householdId,
        ...(cursor ? { serverSeq: { lt: BigInt(cursor) } } : {}),
        ...(listId ? { listId } : {}),
        ...(targetType ? { targetType } : {}),
      };
      const rows = await app.prisma.activityEvent.findMany({
        where,
        orderBy: { serverSeq: "desc" },
        take: limit + 1,
      });
      const page = rows.slice(0, limit);
      return {
        events: page.map((e) => ({
          id: e.id,
          serverSeq: seqString(e.serverSeq),
          createdAt: e.createdAt.toISOString(),
          action: e.action,
          targetType: e.targetType,
          targetId: e.targetId,
          listId: e.listId,
          actor: { id: e.actorId, name: e.actorName },
          summary: e.summary,
        })),
        nextCursor:
          rows.length > limit
            ? seqString(page[page.length - 1]!.serverSeq)
            : null,
      };
    },
  );
}
