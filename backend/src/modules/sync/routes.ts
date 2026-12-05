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
  const limit = { rateLimit: { max: 600, timeWindow: "1 minute" } };

  app.post(
    "/api/v1/sync/push",
    { preHandler: requireAction("sync.push"), config: limit },
    async (request) => {
      const envelope = validatePushEnvelope(request.body);
      if (!envelope.ok)
        throw errors.validation("Request validation failed.", envelope.issues);
      return pushMutations(app.prisma, actorOf(request), envelope.value);
    },
  );

  app.get(
    "/api/v1/sync/pull",
    { preHandler: requireAction("sync.read"), config: limit },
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
      return pullChanges(
        app.prisma,
        actorOf(request).householdId,
        cursor,
        query.limit,
      );
    },
  );

  app.get(
    "/api/v1/sync/snapshot",
    { preHandler: requireAction("sync.read"), config: limit },
    async (request) => snapshot(app.prisma, actorOf(request).householdId),
  );
}
