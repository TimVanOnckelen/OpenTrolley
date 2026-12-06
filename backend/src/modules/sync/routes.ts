import {
  MAX_PULL_LIMIT,
  DEFAULT_PULL_LIMIT,
  parseCursor,
  validatePushEnvelope,
} from "@opentrolley/sync";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { errors } from "../../errors.js";
import { parseInput } from "../../http.js";
import { requireAction } from "../auth/guards.js";
import { actorOf } from "../common/core.js";
import { pullChanges, pushMutations, snapshot } from "./service.js";
import { perUserLimit } from "../auth/limits.js";

const pullQuery = z.object({
  cursor: z.string().max(20).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PULL_LIMIT)
    .default(DEFAULT_PULL_LIMIT),
});

export async function syncRoutes(app: FastifyInstance): Promise<void> {
  const limit = perUserLimit(app, "sync", 600);

  app.post(
    "/api/v1/sync/push",
    { preHandler: [requireAction("sync.push"), limit] },
    async (request) => {
      const envelope = validatePushEnvelope(request.body);
      if (!envelope.ok)
        throw errors.validation("Request validation failed.", envelope.issues);
      const response = await pushMutations(
        app.prisma,
        actorOf(request),
        envelope.value,
      );
      for (const result of response.results) {
        app.metrics.syncPushMutations.inc({
          result: ["accepted", "conflict_resolved", "rejected"].includes(
            result.status,
          )
            ? result.status
            : "other",
        });
      }
      return response;
    },
  );

  app.get(
    "/api/v1/sync/pull",
    { preHandler: [requireAction("sync.read"), limit] },
    async (request) => {
      const query = parseInput(pullQuery, request.query);
      const cursor = parseCursor(query.cursor);
      if (cursor === null)
        throw errors.validation("The cursor is not valid.", [
          {
            field: "cursor",
            code: "invalid_cursor",
            message: "Invalid cursor.",
          },
        ]);
      try {
        const response = await pullChanges(
          app.prisma,
          actorOf(request).householdId,
          cursor,
          query.limit,
        );
        app.metrics.syncPull.inc({ result: "ok" });
        return response;
      } catch (error) {
        if ((error as { code?: string }).code === "resync_required") {
          app.metrics.syncPull.inc({ result: "resync_required" });
        }
        throw error;
      }
    },
  );

  app.get(
    "/api/v1/sync/snapshot",
    { preHandler: [requireAction("sync.read"), limit] },
    async (request) => snapshot(app.prisma, actorOf(request).householdId),
  );
}
