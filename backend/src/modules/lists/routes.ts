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
  type Locale,
  categoryDto,
  effectiveCategoryOrder,
  ensureCategories,
  resetListCategoryOrder,
  setListCategoryOrder,
} from "../categories/service.js";
import {
  createList,
  findLists,
  listCounts,
  listDto,
  moveList,
  renameList,
  requireList,
  transitionList,
} from "./service.js";

const nameSchema = z.string().trim().min(1).max(100);

const listQuery = z.object({
  status: z.enum(["active", "archived", "deleted", "all"]).default("active"),
});
const createBody = z
  .object({ id: uuidSchema.optional(), name: nameSchema })
  .and(placementSchema);
const renameBody = z.object({
  name: nameSchema,
  expectedVersion: z.number().int().positive().optional(),
});
const orderParams = z.object({ id: uuidSchema, categoryId: uuidSchema });
const localeQuery = z.object({
  locale: z.enum(["en", "nl"]).default("en"),
});

export async function listRoutes(app: FastifyInstance): Promise<void> {
  const viewer = { preHandler: requireAction("list.read") };
  const editor = { preHandler: requireAction("list.write") };

  app.get("/api/v1/lists", viewer, async (request) => {
    const actor = actorOf(request);
    const { status } = parseInput(listQuery, request.query);
    const lists = await findLists(app.prisma, actor.householdId, status);
    const counts = await listCounts(
      app.prisma,
      actor.householdId,
      lists.map((l) => l.id),
    );
    return { lists: lists.map((l) => listDto(l, counts.get(l.id))) };
  });

  app.post("/api/v1/lists", editor, async (request, reply) => {
    const actor = actorOf(request);
    const { id, name, ...placement } = parseInput(createBody, request.body);
    const list = await createList(app.prisma, actor, {
      id,
      name,
      placement,
    });
    return reply.code(201).send(listDto(list));
  });

  app.get("/api/v1/lists/:id", viewer, async (request) => {
    const actor = actorOf(request);
    const { id } = parseInput(idParams, request.params);
    const list = await requireList(app.prisma, actor.householdId, id, {
      includeDeleted: true,
    });
    const counts = await listCounts(app.prisma, actor.householdId, [id]);
    return listDto(list, counts.get(id));
  });

  app.patch("/api/v1/lists/:id", editor, async (request) => {
    const { id } = parseInput(idParams, request.params);
    const body = parseInput(renameBody, request.body);
    return listDto(await renameList(app.prisma, actorOf(request), id, body));
  });

  app.post("/api/v1/lists/:id/move", editor, async (request) => {
    const { id } = parseInput(idParams, request.params);
    const placement = parseInput(placementSchema, request.body);
    return listDto(await moveList(app.prisma, actorOf(request), id, placement));
  });

  for (const [path, transition] of [
    ["archive", "archive"],
    ["unarchive", "unarchive"],
    ["restore", "restore"],
  ] as const) {
    app.post(`/api/v1/lists/:id/${path}`, editor, async (request) => {
      const { id } = parseInput(idParams, request.params);
      return listDto(
        await transitionList(app.prisma, actorOf(request), id, transition),
      );
    });
  }

  app.delete("/api/v1/lists/:id", editor, async (request) => {
    const { id } = parseInput(idParams, request.params);
    return listDto(
      await transitionList(app.prisma, actorOf(request), id, "delete"),
    );
  });

  // --- per-list category order (ORG-03) ---------------------------------

  app.get("/api/v1/lists/:id/category-order", viewer, async (request) => {
    const actor = actorOf(request);
    const { id } = parseInput(idParams, request.params);
    const { locale } = parseInput(localeQuery, request.query);
    await requireList(app.prisma, actor.householdId, id);
    await ensureCategories(app.prisma, actor.householdId);
    const order = await effectiveCategoryOrder(
      app.prisma,
      actor.householdId,
      id,
    );
    const categories = new Map(
      (
        await app.prisma.category.findMany({
          where: { householdId: actor.householdId, deletedAt: null },
        })
      ).map((c) => [c.id, c]),
    );
    return {
      categories: order.map((entry) => ({
        ...entry,
        category: categoryDto(
          categories.get(entry.categoryId)!,
          locale as Locale,
        ),
      })),
    };
  });

  app.put(
    "/api/v1/lists/:id/category-order/:categoryId",
    editor,
    async (request) => {
      const actor = actorOf(request);
      const { id, categoryId } = parseInput(orderParams, request.params);
      const placement = parseInput(placementSchema, request.body);
      await setListCategoryOrder(app.prisma, actor, id, categoryId, placement);
      const order = await effectiveCategoryOrder(
        app.prisma,
        actor.householdId,
        id,
      );
      return { categories: order };
    },
  );

  app.delete(
    "/api/v1/lists/:id/category-order/:categoryId",
    editor,
    async (request, reply) => {
      const { id, categoryId } = parseInput(orderParams, request.params);
      await resetListCategoryOrder(
        app.prisma,
        actorOf(request),
        id,
        categoryId,
      );
      return reply.code(204).send();
    },
  );

  app.delete(
    "/api/v1/lists/:id/category-order",
    editor,
    async (request, reply) => {
      const { id } = parseInput(idParams, request.params);
      await resetListCategoryOrder(app.prisma, actorOf(request), id);
      return reply.code(204).send();
    },
  );
}

/** Request schemas, shared with the sync push so validation is identical to REST. */
export const listSchemas = { create: createBody, rename: renameBody };
