import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { Prisma } from "@prisma/client";

import { parseInput } from "../../http.js";
import { requireAction } from "../auth/guards.js";
import { categoryResolver } from "../categories/service.js";
import {
  actorOf,
  idParams,
  placementSchema,
  uuidSchema,
} from "../common/core.js";
import { requireList } from "../lists/service.js";
import {
  addFavorite,
  catalogUnitKeys,
  clearCompleted,
  createItem,
  findItems,
  getItem,
  itemDto,
  moveItem,
  quickAdd,
  transitionItem,
  updateItem,
} from "./service.js";
import { suggest } from "./suggestions.js";
import { perUserLimit } from "../auth/limits.js";

const MAX = new Prisma.Decimal(100000);

const quantitySchema = z
  .string()
  .trim()
  .transform((value) => value.replace(",", "."))
  .refine((value) => {
    if (!/^\d{1,6}(\.\d{1,6})?$/.test(value)) return false;
    const d = new Prisma.Decimal(value);
    return d.greaterThan(0) && d.lessThanOrEqualTo(MAX);
  }, "Quantity must be a decimal greater than 0 and at most 100000.");
const unitSchema = z
  .string()
  .refine((u) => catalogUnitKeys.has(u), "Unknown unit key.");
const kebab = z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/);
const nameSchema = z.string().trim().min(1).max(200);
const noteSchema = z.string().trim().max(1000);
const localeSchema = z.enum(["en", "nl"]).default("en");
const duplicateSchema = z.enum(["ask", "merge", "duplicate"]).default("ask");

const listParams = z.object({ listId: uuidSchema });
const itemsQuery = z.object({
  status: z.enum(["active", "checked", "deleted", "all"]).default("all"),
});
const createBody = z
  .object({
    id: uuidSchema.optional(),
    name: nameSchema,
    catalogId: kebab.nullish(),
    originalText: z.string().max(300).nullish(),
    iconKey: kebab.nullish(),
    quantity: quantitySchema.nullish(),
    unit: unitSchema.nullish(),
    note: noteSchema.nullish(),
    categoryId: uuidSchema.nullish(),
    onDuplicate: duplicateSchema,
  })
  .and(placementSchema);
const patchBody = z.object({
  name: nameSchema.optional(),
  catalogId: kebab.nullable().optional(),
  iconKey: kebab.nullable().optional(),
  quantity: quantitySchema.nullable().optional(),
  unit: unitSchema.nullable().optional(),
  note: noteSchema.nullable().optional(),
  categoryId: uuidSchema.nullable().optional(),
  expectedVersion: z.number().int().positive().optional(),
});
const quickAddBody = z.object({
  text: z.string().trim().min(1).max(300),
  locale: localeSchema,
  onDuplicate: duplicateSchema,
  categoryId: uuidSchema.optional(),
});
const suggestionQuery = z.object({
  q: z.string().max(100).default(""),
  locale: localeSchema,
  listId: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(25).default(10),
});
const favoriteBody = z.object({
  catalogId: kebab.optional(),
  name: nameSchema,
  unit: unitSchema.optional(),
  categoryId: uuidSchema.optional(),
  iconKey: kebab.optional(),
});

export async function itemRoutes(app: FastifyInstance): Promise<void> {
  const viewer = { preHandler: requireAction("list.read") };
  const suggestionsGuard = {
    preHandler: [
      requireAction("list.read"),
      perUserLimit(app, "suggestions", 240),
    ],
  };
  const favorite = { preHandler: requireAction("favorite.write") };
  const editor = { preHandler: requireAction("item.write") };
  const admin = { preHandler: requireAction("recents.clear") };

  app.get("/api/v1/lists/:listId/items", viewer, async (request) => {
    const actor = actorOf(request);
    const { listId } = parseInput(listParams, request.params);
    const { status } = parseInput(itemsQuery, request.query);
    await requireList(app.prisma, actor.householdId, listId);
    const resolver = await categoryResolver(app.prisma, actor.householdId);
    const items = await findItems(
      app.prisma,
      actor.householdId,
      listId,
      status,
    );
    return { items: items.map((i) => itemDto(i, resolver)) };
  });

  app.post("/api/v1/lists/:listId/items", editor, async (request, reply) => {
    const actor = actorOf(request);
    const { listId } = parseInput(listParams, request.params);
    const {
      id,
      name,
      catalogId,
      originalText,
      iconKey,
      quantity,
      unit,
      note,
      categoryId,
      onDuplicate,
      ...placement
    } = parseInput(createBody, request.body);
    const resolver = await categoryResolver(app.prisma, actor.householdId);
    const result = await createItem(
      app.prisma,
      actor,
      listId,
      {
        id,
        name,
        catalogId,
        originalText,
        iconKey,
        quantity,
        unit,
        note,
        categoryId,
        onDuplicate,
        placement,
      },
      resolver,
    );
    return reply
      .code(result.merged ? 200 : 201)
      .send({ item: itemDto(result.item, resolver), merged: result.merged });
  });

  app.post(
    "/api/v1/lists/:listId/quick-add",
    editor,
    async (request, reply) => {
      const actor = actorOf(request);
      const { listId } = parseInput(listParams, request.params);
      const body = parseInput(quickAddBody, request.body);
      const resolver = await categoryResolver(app.prisma, actor.householdId);
      const result = await quickAdd(app.prisma, actor, listId, body, resolver);
      return reply.code(result.merged ? 200 : 201).send({
        item: itemDto(result.item, resolver),
        merged: result.merged,
        parsed: result.parsed,
        catalogId: result.catalogId,
      });
    },
  );

  app.post(
    "/api/v1/lists/:listId/items/clear-completed",
    editor,
    async (request) => {
      const { listId } = parseInput(listParams, request.params);
      const ids = await clearCompleted(app.prisma, actorOf(request), listId);
      return { cleared: ids.length, itemIds: ids };
    },
  );

  const single = async (
    request: { params: unknown },
    actorRequest: Parameters<typeof actorOf>[0],
  ) => {
    const actor = actorOf(actorRequest);
    const { id } = parseInput(idParams, request.params);
    return { actor, id };
  };

  app.get("/api/v1/items/:id", viewer, async (request) => {
    const { actor, id } = await single(request, request);
    const resolver = await categoryResolver(app.prisma, actor.householdId);
    return itemDto(await getItem(app.prisma, actor.householdId, id), resolver);
  });

  app.patch("/api/v1/items/:id", editor, async (request) => {
    const { actor, id } = await single(request, request);
    const body = parseInput(patchBody, request.body);
    const resolver = await categoryResolver(app.prisma, actor.householdId);
    return itemDto(await updateItem(app.prisma, actor, id, body), resolver);
  });

  app.post("/api/v1/items/:id/move", editor, async (request) => {
    const { actor, id } = await single(request, request);
    const placement = parseInput(placementSchema, request.body);
    const resolver = await categoryResolver(app.prisma, actor.householdId);
    return itemDto(await moveItem(app.prisma, actor, id, placement), resolver);
  });

  for (const [path, transition] of [
    ["check", "check"],
    ["uncheck", "uncheck"],
    ["restore", "restore"],
  ] as const) {
    app.post(`/api/v1/items/:id/${path}`, editor, async (request) => {
      const { actor, id } = await single(request, request);
      const resolver = await categoryResolver(app.prisma, actor.householdId);
      return itemDto(
        await transitionItem(app.prisma, actor, id, transition),
        resolver,
      );
    });
  }

  app.delete("/api/v1/items/:id", editor, async (request) => {
    const { actor, id } = await single(request, request);
    const resolver = await categoryResolver(app.prisma, actor.householdId);
    return itemDto(
      await transitionItem(app.prisma, actor, id, "delete"),
      resolver,
    );
  });

  // --- suggestions, favorites, recents --------------------------------------

  app.get("/api/v1/suggestions", suggestionsGuard, async (request) => {
    const actor = actorOf(request);
    const query = parseInput(suggestionQuery, request.query);
    if (query.listId)
      await requireList(app.prisma, actor.householdId, query.listId);
    const resolver = await categoryResolver(app.prisma, actor.householdId);
    const suggestions = await suggest(
      app.prisma,
      {
        householdId: actor.householdId,
        userId: actor.userId,
        query: query.q,
        locale: query.locale,
        limit: query.limit,
        listId: query.listId,
      },
      resolver,
    );
    return { suggestions };
  });

  const favoriteDto = (f: Awaited<ReturnType<typeof addFavorite>>) => ({
    id: f.id,
    catalogId: f.catalogId,
    name: f.name,
    unit: f.unit,
    categoryId: f.categoryId,
    iconKey: f.iconKey,
    createdAt: f.createdAt.toISOString(),
  });

  app.get("/api/v1/favorites", viewer, async (request) => {
    const actor = actorOf(request);
    const favorites = await app.prisma.favorite.findMany({
      where: { householdId: actor.householdId, userId: actor.userId },
    });
    favorites.sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1,
    );
    return { favorites: favorites.map(favoriteDto) };
  });

  // Favorites are personal, so every role (viewers included) manages their own.
  app.post("/api/v1/favorites", favorite, async (request, reply) => {
    const body = parseInput(favoriteBody, request.body);
    const favorite = await addFavorite(app.prisma, actorOf(request), body);
    return reply.code(201).send(favoriteDto(favorite));
  });

  app.delete("/api/v1/favorites/:id", favorite, async (request, reply) => {
    const actor = actorOf(request);
    const { id } = parseInput(idParams, request.params);
    await app.prisma.favorite.deleteMany({
      where: { id, householdId: actor.householdId, userId: actor.userId },
    });
    return reply.code(204).send();
  });

  app.delete("/api/v1/recents", admin, async (request) => {
    const actor = actorOf(request);
    const { count } = await app.prisma.recentItem.deleteMany({
      where: { householdId: actor.householdId },
    });
    return { cleared: count };
  });
}

/** Request schemas, shared with the sync push so validation is identical to REST. */
export const itemSchemas = { create: createBody, patch: patchBody };
