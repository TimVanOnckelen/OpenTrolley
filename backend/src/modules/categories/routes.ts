import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { parseInput } from "../../http.js";
import { requireAction } from "../auth/guards.js";
import {
  actorOf,
  idParams,
  placementSchema,
  uuidSchema,
} from "../common/core.js";
import {
  categoryDto,
  createCategory,
  deleteCategory,
  ensureCategories,
  loadCategories,
  moveCategory,
  updateCategory,
} from "./service.js";

const labelSchema = z.string().trim().min(1).max(60);
const iconSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const localeQuery = z.object({ locale: z.enum(["en", "nl"]).default("en") });
const createBody = z
  .object({
    id: uuidSchema.optional(),
    label: labelSchema,
    iconKey: iconSchema.default("category-other"),
    hidden: z.boolean().optional(),
  })
  .and(placementSchema);
const patchBody = z.object({
  label: labelSchema.nullable().optional(),
  iconKey: iconSchema.optional(),
  hidden: z.boolean().optional(),
  expectedVersion: z.number().int().positive().optional(),
});

export async function categoryRoutes(app: FastifyInstance): Promise<void> {
  const viewer = { preHandler: requireAction("category.read") };
  const admin = { preHandler: requireAction("category.manage") };

  app.get("/api/v1/categories", viewer, async (request) => {
    const actor = actorOf(request);
    const { locale } = parseInput(localeQuery, request.query);
    await ensureCategories(app.prisma, actor.householdId);
    const categories = await loadCategories(app.prisma, actor.householdId);
    return { categories: categories.map((c) => categoryDto(c, locale)) };
  });

  app.post("/api/v1/categories", admin, async (request, reply) => {
    const { id, label, iconKey, hidden, ...placement } = parseInput(
      createBody,
      request.body,
    );
    const category = await createCategory(app.prisma, actorOf(request), {
      id,
      label,
      iconKey,
      hidden,
      placement,
    });
    return reply.code(201).send(categoryDto(category));
  });

  app.patch("/api/v1/categories/:id", admin, async (request) => {
    const { id } = parseInput(idParams, request.params);
    const body = parseInput(patchBody, request.body);
    return categoryDto(
      await updateCategory(app.prisma, actorOf(request), id, body),
    );
  });

  app.post("/api/v1/categories/:id/move", admin, async (request) => {
    const { id } = parseInput(idParams, request.params);
    const placement = parseInput(placementSchema, request.body);
    return categoryDto(
      await moveCategory(app.prisma, actorOf(request), id, placement),
    );
  });

  app.delete("/api/v1/categories/:id", admin, async (request) => {
    const { id } = parseInput(idParams, request.params);
    const result = await deleteCategory(app.prisma, actorOf(request), id);
    return {
      category: categoryDto(result.category),
      reassignedItems: result.reassignedItems,
    };
  });
}
