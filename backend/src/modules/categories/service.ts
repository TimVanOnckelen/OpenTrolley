import { catalog } from "@opentrolley/catalog";
import { compareRanked, generateNKeysBetween } from "@opentrolley/sync";
import type { Category, ListCategoryOrder } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";

import { AppError, errors } from "../../errors.js";
import {
  type Actor,
  type Db,
  type Placement,
  type Tx,
  checkVersion,
  idExists,
  mutate,
  nextSeq,
  recordActivity,
  resolveRank,
  seqString,
  stampedMeta,
} from "../common/core.js";

export type Locale = "en" | "nl";

const catalogCategories = new Map(catalog.categories.map((c) => [c.key, c]));
export const OTHER_KEY = "other";

export function categoryDto(category: Category, locale: Locale = "en") {
  const defaults = category.catalogKey
    ? (catalogCategories.get(category.catalogKey)?.label ?? null)
    : null;
  return {
    id: category.id,
    catalogKey: category.catalogKey,
    label: category.label,
    defaultLabel: defaults ? { en: defaults.en, nl: defaults.nl } : null,
    name: category.label ?? defaults?.[locale] ?? "",
    iconKey: category.iconKey,
    hidden: category.hidden,
    rank: category.rank,
    version: category.version,
    serverSeq: seqString(category.serverSeq),
  };
}

/**
 * Seeds household categories from the catalog (setup, and lazily for
 * households that predate a catalog category). Idempotent.
 */
export async function seedCategories(
  tx: Tx,
  householdId: string,
): Promise<void> {
  const existing = await tx.category.findMany({
    where: { householdId },
    select: { catalogKey: true, rank: true },
  });
  const have = new Set(existing.map((c) => c.catalogKey));
  const missing = [...catalog.categories]
    .sort((a, b) => a.order - b.order)
    .filter((c) => !have.has(c.key));
  if (missing.length === 0) return;
  const lastRank = existing
    .map((c) => c.rank)
    .sort((a, b) => (a < b ? 1 : -1))[0];
  const ranks = generateNKeysBetween(lastRank ?? null, null, missing.length);
  for (const [index, cat] of missing.entries()) {
    await tx.category.create({
      data: {
        householdId,
        catalogKey: cat.key,
        iconKey: cat.iconKey,
        rank: ranks[index]!,
        serverSeq: await nextSeq(tx, householdId),
      },
    });
  }
}

/** Ensures seeding happened; cheap count check on the hot path. */
export async function ensureCategories(
  prisma: PrismaClient,
  householdId: string,
): Promise<void> {
  const count = await prisma.category.count({
    where: { householdId, catalogKey: { not: null } },
  });
  if (count >= catalog.categories.length) return;
  await mutate(prisma, householdId, (tx) => seedCategories(tx, householdId));
}

export async function loadCategories(
  db: Db,
  householdId: string,
): Promise<Category[]> {
  const rows = await db.category.findMany({
    where: { householdId, deletedAt: null },
  });
  return rows.sort(compareRanked);
}

/** Maps stored item category ids to what clients should display. */
export type CategoryResolver = {
  other: Category;
  byId: Map<string, Category>;
  byKey: Map<string, Category>;
  effectiveId(categoryId: string | null): string;
};

export async function categoryResolver(
  prisma: PrismaClient,
  householdId: string,
): Promise<CategoryResolver> {
  await ensureCategories(prisma, householdId);
  const all = await loadCategories(prisma, householdId);
  const byId = new Map(all.map((c) => [c.id, c]));
  const byKey = new Map(
    all.filter((c) => c.catalogKey).map((c) => [c.catalogKey!, c]),
  );
  const other = byKey.get(OTHER_KEY)!;
  return {
    other,
    byId,
    byKey,
    // Hidden or deleted categories fall back to "other": items are never orphaned.
    effectiveId(categoryId) {
      const c = categoryId ? byId.get(categoryId) : undefined;
      return c && !c.hidden ? c.id : other.id;
    },
  };
}

/** Resolves a client-supplied categoryId, rejecting foreign/deleted ids. */
export async function requireCategoryId(
  db: Db,
  householdId: string,
  categoryId: string,
): Promise<void> {
  const found = await db.category.findFirst({
    where: { id: categoryId, householdId, deletedAt: null },
    select: { id: true },
  });
  if (!found) {
    throw new AppError(
      400,
      "invalid_reference",
      "The category does not exist.",
      { field: "categoryId" },
    );
  }
}

async function getCategory(db: Db, householdId: string, id: string) {
  const category = await db.category.findFirst({
    where: { id, householdId, deletedAt: null },
  });
  if (!category) throw errors.notFound("Category not found.");
  return category;
}

export async function createCategory(
  prisma: PrismaClient,
  actor: Actor,
  input: {
    id?: string | undefined;
    label: string;
    iconKey: string;
    hidden?: boolean | undefined;
    placement: Placement;
  },
): Promise<Category> {
  await ensureCategories(prisma, actor.householdId);
  return mutate(prisma, actor.householdId, async (tx) => {
    if (input.id && (await tx.category.findUnique({ where: { id: input.id } })))
      throw idExists();
    const siblings = await loadCategories(tx, actor.householdId);
    const rank = resolveRank(siblings, input.placement);
    const category = await tx.category.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        householdId: actor.householdId,
        label: input.label,
        iconKey: input.iconKey,
        hidden: input.hidden ?? false,
        rank,
        serverSeq: await nextSeq(tx, actor.householdId),
      },
    });
    await recordActivity(tx, actor, {
      action: "category.created",
      targetType: "category",
      targetId: category.id,
      summary: { label: input.label },
    });
    return category;
  });
}

export async function updateCategory(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
  input: {
    label?: string | null | undefined;
    iconKey?: string | undefined;
    hidden?: boolean | undefined;
    expectedVersion?: number | undefined;
  },
): Promise<Category> {
  return mutate(prisma, actor.householdId, async (tx) => {
    const category = await getCategory(tx, actor.householdId, id);
    checkVersion(input.expectedVersion, category.version);
    if (input.hidden && category.catalogKey === OTHER_KEY) {
      throw errors.conflict(
        "category_protected",
        'The "other" category is the fallback and cannot be hidden.',
      );
    }
    if (input.label === null && !category.catalogKey) {
      throw errors.validation("A custom category needs a label.", [
        { field: "label", code: "required", message: "Label is required." },
      ]);
    }
    const data: Record<string, unknown> = {};
    const fields: string[] = [];
    for (const key of ["label", "iconKey", "hidden"] as const) {
      if (input[key] !== undefined && input[key] !== category[key]) {
        data[key] = input[key];
        fields.push(key);
      }
    }
    if (fields.length === 0) return category;
    const updated = await tx.category.update({
      where: { id },
      data: {
        ...data,
        version: { increment: 1 },
        serverSeq: await nextSeq(tx, actor.householdId),
      },
    });
    await recordActivity(tx, actor, {
      action: "category.updated",
      targetType: "category",
      targetId: id,
      summary: { label: updated.label ?? updated.catalogKey, fields },
    });
    return updated;
  });
}

export async function moveCategory(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
  placement: Placement,
): Promise<Category> {
  return mutate(prisma, actor.householdId, async (tx) => {
    const category = await getCategory(tx, actor.householdId, id);
    const siblings = (await loadCategories(tx, actor.householdId)).filter(
      (c) => c.id !== id,
    );
    const rank = resolveRank(siblings, placement);
    const updated = await tx.category.update({
      where: { id },
      data: {
        rank,
        version: { increment: 1 },
        serverSeq: await nextSeq(tx, actor.householdId),
      },
    });
    await recordActivity(tx, actor, {
      action: "category.moved",
      targetType: "category",
      targetId: category.id,
      summary: { label: category.label ?? category.catalogKey },
    });
    return updated;
  });
}

/**
 * Deletes a custom category (tombstone). Items that used it move to "other"
 * and list overrides are dropped, so nothing is orphaned.
 */
export async function deleteCategory(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
): Promise<{ category: Category; reassignedItems: number }> {
  await ensureCategories(prisma, actor.householdId);
  return mutate(prisma, actor.householdId, async (tx) => {
    const category = await getCategory(tx, actor.householdId, id);
    if (category.catalogKey) {
      throw errors.conflict(
        "category_protected",
        "Built-in categories cannot be deleted; hide them instead.",
      );
    }
    const other = await tx.category.findFirstOrThrow({
      where: { householdId: actor.householdId, catalogKey: OTHER_KEY },
    });
    const items = await tx.shoppingItem.findMany({
      where: { householdId: actor.householdId, categoryId: id },
      select: { id: true, version: true, fieldMeta: true },
    });
    for (const item of items) {
      await tx.shoppingItem.update({
        where: { id: item.id },
        data: {
          categoryId: other.id,
          fieldMeta: stampedMeta(
            item.fieldMeta,
            ["category"],
            item.version + 1,
          ),
          version: { increment: 1 },
          serverSeq: await nextSeq(tx, actor.householdId),
        },
      });
    }
    const overrides = await tx.listCategoryOrder.findMany({
      where: { categoryId: id, deletedAt: null },
    });
    for (const override of overrides) {
      await tx.listCategoryOrder.update({
        where: {
          listId_categoryId: {
            listId: override.listId,
            categoryId: override.categoryId,
          },
        },
        data: {
          deletedAt: new Date(),
          version: { increment: 1 },
          serverSeq: await nextSeq(tx, actor.householdId),
        },
      });
    }
    const deleted = await tx.category.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        version: { increment: 1 },
        serverSeq: await nextSeq(tx, actor.householdId),
      },
    });
    await recordActivity(tx, actor, {
      action: "category.deleted",
      targetType: "category",
      targetId: id,
      summary: { label: category.label, reassignedItems: items.length },
    });
    return { category: deleted, reassignedItems: items.length };
  });
}

// --- per-list category order --------------------------------------------

export type ListOrderEntry = {
  categoryId: string;
  rank: string;
  defaultRank: string;
  overridden: boolean;
  hidden: boolean;
};

export async function effectiveCategoryOrder(
  db: Db,
  householdId: string,
  listId: string,
): Promise<ListOrderEntry[]> {
  const [categories, overrides] = await Promise.all([
    loadCategories(db, householdId),
    db.listCategoryOrder.findMany({ where: { listId, deletedAt: null } }),
  ]);
  const byCategory = new Map<string, ListCategoryOrder>(
    overrides.map((o) => [o.categoryId, o]),
  );
  return categories
    .map((c) => {
      const override = byCategory.get(c.id);
      return {
        categoryId: c.id,
        rank: override?.rank ?? c.rank,
        defaultRank: c.rank,
        overridden: Boolean(override),
        hidden: c.hidden,
      };
    })
    .sort((a, b) =>
      compareRanked(
        { id: a.categoryId, rank: a.rank },
        { id: b.categoryId, rank: b.rank },
      ),
    );
}

export async function setListCategoryOrder(
  prisma: PrismaClient,
  actor: Actor,
  listId: string,
  categoryId: string,
  placement: Placement,
): Promise<void> {
  await ensureCategories(prisma, actor.householdId);
  await mutate(prisma, actor.householdId, async (tx) => {
    const list = await tx.shoppingList.findFirst({
      where: { id: listId, householdId: actor.householdId, deletedAt: null },
    });
    if (!list) throw errors.notFound("List not found.");
    await getCategory(tx, actor.householdId, categoryId);
    const order = await effectiveCategoryOrder(tx, actor.householdId, listId);
    const siblings = order
      .filter((o) => o.categoryId !== categoryId)
      .map((o) => ({ id: o.categoryId, rank: o.rank }));
    const rank = resolveRank(siblings, placement);
    const seq = await nextSeq(tx, actor.householdId);
    await tx.listCategoryOrder.upsert({
      where: { listId_categoryId: { listId, categoryId } },
      create: {
        listId,
        categoryId,
        householdId: actor.householdId,
        rank,
        serverSeq: seq,
      },
      update: {
        rank,
        deletedAt: null,
        version: { increment: 1 },
        serverSeq: seq,
      },
    });
    await recordActivity(tx, actor, {
      action: "list.category_order_changed",
      targetType: "list",
      targetId: listId,
      listId,
      summary: { name: list.name, categoryId },
    });
  });
}

/** Resets one override (or all of a list's overrides) to the household default. */
export async function resetListCategoryOrder(
  prisma: PrismaClient,
  actor: Actor,
  listId: string,
  categoryId?: string,
): Promise<number> {
  return mutate(prisma, actor.householdId, async (tx) => {
    const list = await tx.shoppingList.findFirst({
      where: { id: listId, householdId: actor.householdId, deletedAt: null },
    });
    if (!list) throw errors.notFound("List not found.");
    const overrides = await tx.listCategoryOrder.findMany({
      where: { listId, deletedAt: null, ...(categoryId ? { categoryId } : {}) },
    });
    for (const o of overrides) {
      await tx.listCategoryOrder.update({
        where: { listId_categoryId: { listId, categoryId: o.categoryId } },
        data: {
          deletedAt: new Date(),
          version: { increment: 1 },
          serverSeq: await nextSeq(tx, actor.householdId),
        },
      });
    }
    if (overrides.length > 0) {
      await recordActivity(tx, actor, {
        action: "list.category_order_reset",
        targetType: "list",
        targetId: listId,
        listId,
        summary: { name: list.name, count: overrides.length },
      });
    }
    return overrides.length;
  });
}
