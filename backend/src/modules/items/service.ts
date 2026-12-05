import {
  catalog,
  createSearchIndex,
  matchCatalogItem,
  normalizeText,
  parseQuickAdd,
} from "@opentrolley/catalog";
import { compareRank, compareRanked, itemGroupOf } from "@opentrolley/sync";
import { Prisma } from "@prisma/client";
import type { PrismaClient, ShoppingItem } from "@prisma/client";

import { AppError, errors } from "../../errors.js";
import {
  type Actor,
  type Db,
  type Placement,
  type Tx,
  checkVersion,
  idExists,
  invalidReference,
  mutate,
  nextSeq,
  recordActivity,
  resolveRank,
  seqString,
  stampedMeta,
} from "../common/core.js";
import {
  type CategoryResolver,
  requireCategoryId,
} from "../categories/service.js";
import { requireList } from "../lists/service.js";

export const catalogItems = new Map(catalog.items.map((i) => [i.id, i]));
export const catalogUnitKeys = new Set(catalog.units.map((u) => u.key));
export const catalogSearchIndex = createSearchIndex(catalog);

export const MAX_QUANTITY = new Prisma.Decimal(100000);

export const MAX_ITEMS_PER_LIST = 5000;
export const MAX_FAVORITES = 500;

export type DuplicateMode = "ask" | "merge" | "duplicate";

// --- DTO -------------------------------------------------------------------

export function formatQuantity(q: Prisma.Decimal | null): string | null {
  return q === null ? null : q.toString();
}

export function itemDto(item: ShoppingItem, resolver: CategoryResolver) {
  return {
    id: item.id,
    listId: item.listId,
    name: item.name,
    catalogId: item.catalogId,
    originalText: item.originalText,
    iconKey: item.iconKey,
    quantity: formatQuantity(item.quantity),
    unit: item.unit,
    note: item.note,
    categoryId: item.categoryId,
    effectiveCategoryId: resolver.effectiveId(item.categoryId),
    checked: item.checkedAt !== null,
    checkedAt: item.checkedAt?.toISOString() ?? null,
    checkedBy: item.checkedBy
      ? { id: item.checkedBy, name: item.checkedByName ?? "" }
      : null,
    rank: item.rank,
    createdBy: item.createdBy
      ? { id: item.createdBy, name: item.createdByName ?? "" }
      : null,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
    deletedAt: item.deletedAt?.toISOString() ?? null,
    version: item.version,
    serverSeq: seqString(item.serverSeq),
  };
}

export type ItemStatus = "active" | "checked" | "deleted" | "all";

/** Unchecked by (rank, id); completed by most recent completion, then id. */
export function sortItems(items: ShoppingItem[]): ShoppingItem[] {
  const open = items.filter((i) => !i.checkedAt).sort(compareRanked);
  const done = items
    .filter((i) => i.checkedAt)
    .sort(
      (a, b) =>
        b.checkedAt!.getTime() - a.checkedAt!.getTime() ||
        compareRank(a.id, b.id),
    );
  return [...open, ...done];
}

export async function findItems(
  db: Db,
  householdId: string,
  listId: string,
  status: ItemStatus,
): Promise<ShoppingItem[]> {
  const items = await db.shoppingItem.findMany({
    where: {
      householdId,
      listId,
      deletedAt: status === "deleted" ? { not: null } : null,
      ...(status === "active" ? { checkedAt: null } : {}),
      ...(status === "checked" ? { checkedAt: { not: null } } : {}),
    },
  });
  if (status === "deleted") {
    return items.sort((a, b) =>
      a.serverSeq < b.serverSeq ? 1 : a.serverSeq > b.serverSeq ? -1 : 0,
    );
  }
  return sortItems(items);
}

async function requireItem(
  db: Db,
  householdId: string,
  id: string,
  options: { includeDeleted?: boolean } = {},
): Promise<ShoppingItem> {
  const item = await db.shoppingItem.findFirst({
    where: {
      id,
      householdId,
      ...(options.includeDeleted ? {} : { deletedAt: null }),
    },
  });
  if (!item) throw errors.notFound("Item not found.", "item_not_found");
  return item;
}

export async function getItem(
  db: Db,
  householdId: string,
  id: string,
): Promise<ShoppingItem> {
  return requireItem(db, householdId, id, { includeDeleted: true });
}

// --- equivalence ------------------------------------------------------------

export function areEquivalent(
  a: { catalogId: string | null; name: string },
  b: { catalogId: string | null; name: string },
): boolean {
  // Two catalog-linked items are the same only if they share the catalog id
  // (localized names differ); otherwise compare the normalized display name.
  if (a.catalogId && b.catalogId) return a.catalogId === b.catalogId;
  return normalizeText(a.name) === normalizeText(b.name);
}

const sameUnit = (a: string | null, b: string | null): boolean =>
  (a ?? "piece") === (b ?? "piece");

const effectiveQuantity = (q: Prisma.Decimal | null): Prisma.Decimal =>
  q ?? new Prisma.Decimal(1);

// --- learned recents ---------------------------------------------------------

export function recentKey(item: {
  catalogId: string | null;
  name: string;
}): string {
  return item.catalogId
    ? `c:${item.catalogId}`
    : `n:${normalizeText(item.name)}`;
}

async function learn(
  tx: Tx,
  householdId: string,
  item: {
    catalogId: string | null;
    name: string;
    unit: string | null;
    categoryId: string | null;
    iconKey: string | null;
  },
): Promise<void> {
  // Deliberately takes no note: free text never enters aggregates (QUICK-08).
  const key = recentKey(item);
  if (key === "n:") return;
  const fields = {
    catalogId: item.catalogId,
    name: item.name,
    unit: item.unit,
    categoryId: item.categoryId,
    iconKey: item.iconKey,
    lastUsedAt: new Date(),
  };
  await tx.recentItem.upsert({
    where: { householdId_key: { householdId, key } },
    create: { householdId, key, ...fields },
    update: { ...fields, useCount: { increment: 1 } },
  });
}

// --- create ------------------------------------------------------------------

export type CreateItemInput = {
  id?: string | undefined;
  name: string;
  catalogId?: string | null | undefined;
  originalText?: string | null | undefined;
  iconKey?: string | null | undefined;
  quantity?: string | null | undefined;
  unit?: string | null | undefined;
  note?: string | null | undefined;
  categoryId?: string | null | undefined;
  placement: Placement;
  onDuplicate: DuplicateMode;
};

export type CreateItemResult = { item: ShoppingItem; merged: boolean };

function duplicateConflict(
  code: string,
  message: string,
  existing: ShoppingItem,
  options: string[],
  resolver: CategoryResolver,
): AppError {
  return new AppError(409, code, message, {
    existingItem: itemDto(existing, resolver),
    options,
  });
}

export async function createItem(
  prisma: PrismaClient,
  actor: Actor,
  listId: string,
  input: CreateItemInput,
  resolver: CategoryResolver,
): Promise<CreateItemResult> {
  return mutate(prisma, actor.householdId, async (tx) => {
    await requireList(tx, actor.householdId, listId);
    if (
      input.id &&
      (await tx.shoppingItem.findUnique({ where: { id: input.id } }))
    )
      throw idExists();

    const known = input.catalogId
      ? catalogItems.get(input.catalogId)
      : undefined;
    let categoryId = input.categoryId ?? null;
    if (categoryId) await requireCategoryId(tx, actor.householdId, categoryId);
    else if (known)
      categoryId = resolver.byKey.get(known.categoryKey)?.id ?? null;
    const iconKey = input.iconKey ?? known?.iconKey ?? null;
    const quantity =
      input.quantity != null ? new Prisma.Decimal(input.quantity) : null;
    const unit = input.unit ?? null;
    const draft = { catalogId: input.catalogId ?? null, name: input.name };

    const open = await tx.shoppingItem.findMany({
      where: {
        householdId: actor.householdId,
        listId,
        deletedAt: null,
        checkedAt: null,
      },
    });
    const existing = open
      .sort(compareRanked)
      .find((candidate) => areEquivalent(candidate, draft));

    if (existing && input.onDuplicate !== "duplicate") {
      if (!sameUnit(existing.unit, unit)) {
        throw duplicateConflict(
          "equivalent_item_unit_mismatch",
          "An equivalent item exists with a different unit; quantities cannot be combined.",
          existing,
          ["duplicate"],
          resolver,
        );
      }
      if (input.onDuplicate === "ask") {
        throw duplicateConflict(
          "equivalent_item_exists",
          "An equivalent active item already exists.",
          existing,
          ["merge", "duplicate"],
          resolver,
        );
      }
      const total = effectiveQuantity(existing.quantity).plus(
        effectiveQuantity(quantity),
      );
      if (total.greaterThan(MAX_QUANTITY)) {
        throw errors.validation("The combined quantity is too large.", [
          {
            field: "quantity",
            code: "too_big",
            message: "Quantity too large.",
          },
        ]);
      }
      let note = existing.note;
      if (input.note && input.note !== existing.note) {
        note = existing.note ? `${existing.note} / ${input.note}` : input.note;
        if (note.length > 1000) {
          throw errors.validation("The combined note is too long.", [
            { field: "note", code: "too_big", message: "Note too long." },
          ]);
        }
      }
      const merged = await tx.shoppingItem.update({
        where: { id: existing.id },
        data: {
          quantity: total,
          unit: existing.unit ?? unit,
          note,
          fieldMeta: stampedMeta(
            existing.fieldMeta,
            note === existing.note ? ["quantity"] : ["quantity", "note"],
            existing.version + 1,
          ),
          version: { increment: 1 },
          serverSeq: await nextSeq(tx, actor.householdId),
        },
      });
      await learn(tx, actor.householdId, merged);
      await recordActivity(tx, actor, {
        action: "item.merged",
        targetType: "item",
        targetId: merged.id,
        listId,
        summary: {
          name: merged.name,
          quantity: formatQuantity(merged.quantity),
          unit: merged.unit,
          added: formatQuantity(effectiveQuantity(quantity)),
        },
      });
      return { item: merged, merged: true };
    }

    if (open.length >= MAX_ITEMS_PER_LIST) {
      throw errors.conflict("limit_reached", "This list has too many items.");
    }
    const siblings = open.filter((i) => i.id !== input.id);
    const rank = resolveRank(siblings, input.placement);
    const item = await tx.shoppingItem.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        householdId: actor.householdId,
        listId,
        name: input.name,
        catalogId: input.catalogId ?? null,
        originalText: input.originalText ?? null,
        iconKey,
        quantity,
        unit,
        note: input.note ?? null,
        categoryId,
        rank,
        createdBy: actor.userId,
        createdByName: actor.name,
        serverSeq: await nextSeq(tx, actor.householdId),
      },
    });
    await learn(tx, actor.householdId, item);
    await recordActivity(tx, actor, {
      action: "item.created",
      targetType: "item",
      targetId: item.id,
      listId,
      summary: {
        name: item.name,
        quantity: formatQuantity(item.quantity),
        unit: item.unit,
      },
    });
    return { item, merged: false };
  });
}

// --- update / lifecycle --------------------------------------------------------

export type UpdateItemInput = {
  name?: string | undefined;
  catalogId?: string | null | undefined;
  iconKey?: string | null | undefined;
  quantity?: string | null | undefined;
  unit?: string | null | undefined;
  note?: string | null | undefined;
  categoryId?: string | null | undefined;
  expectedVersion?: number | undefined;
};

export async function updateItem(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
  input: UpdateItemInput,
): Promise<ShoppingItem> {
  return mutate(prisma, actor.householdId, async (tx) => {
    const item = await requireItem(tx, actor.householdId, id);
    checkVersion(input.expectedVersion, item.version);
    if (input.categoryId)
      await requireCategoryId(tx, actor.householdId, input.categoryId);

    const data: Prisma.ShoppingItemUncheckedUpdateInput = {};
    const fields: string[] = [];
    const set = <K extends keyof UpdateItemInput>(
      key: Exclude<K, "expectedVersion" | "quantity">,
    ) => {
      const value = input[key];
      if (value !== undefined && value !== item[key as keyof ShoppingItem]) {
        (data as Record<string, unknown>)[key] = value;
        fields.push(key);
      }
    };
    set("name");
    set("catalogId");
    set("iconKey");
    set("unit");
    set("note");
    set("categoryId");
    if (input.quantity !== undefined) {
      const next =
        input.quantity === null ? null : new Prisma.Decimal(input.quantity);
      const same =
        next === null ? item.quantity === null : item.quantity?.equals(next);
      if (!same) {
        data.quantity = next;
        fields.push("quantity");
      }
    }
    if (fields.length === 0) return item;

    const groups = [
      ...new Set(fields.map((f) => itemGroupOf(f)).filter((g) => !!g)),
    ] as string[];
    const updated = await tx.shoppingItem.update({
      where: { id },
      data: {
        ...data,
        fieldMeta: stampedMeta(item.fieldMeta, groups, item.version + 1),
        version: { increment: 1 },
        serverSeq: await nextSeq(tx, actor.householdId),
      },
    });
    await recordActivity(tx, actor, {
      action: "item.updated",
      targetType: "item",
      targetId: id,
      listId: item.listId,
      summary: {
        name: updated.name,
        fields,
        ...(fields.includes("name")
          ? { from: item.name, to: updated.name }
          : {}),
        ...(fields.includes("quantity") || fields.includes("unit")
          ? { quantity: formatQuantity(updated.quantity), unit: updated.unit }
          : {}),
      },
    });
    return updated;
  });
}

export async function moveItem(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
  placement: Placement,
): Promise<ShoppingItem> {
  return mutate(prisma, actor.householdId, async (tx) => {
    const item = await requireItem(tx, actor.householdId, id);
    const siblings = await tx.shoppingItem.findMany({
      where: {
        householdId: actor.householdId,
        listId: item.listId,
        deletedAt: null,
        checkedAt: null,
        id: { not: id },
      },
    });
    const rank = resolveRank(siblings, placement);
    const updated = await tx.shoppingItem.update({
      where: { id },
      data: {
        rank,
        fieldMeta: stampedMeta(item.fieldMeta, ["rank"], item.version + 1),
        version: { increment: 1 },
        serverSeq: await nextSeq(tx, actor.householdId),
      },
    });
    await recordActivity(tx, actor, {
      action: "item.moved",
      targetType: "item",
      targetId: id,
      listId: item.listId,
      summary: { name: item.name },
    });
    return updated;
  });
}

type Lifecycle = "check" | "uncheck" | "delete" | "restore";

/** Idempotent state changes: repeating one leaves the item untouched. */
export async function transitionItem(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
  transition: Lifecycle,
): Promise<ShoppingItem> {
  return mutate(prisma, actor.householdId, async (tx) => {
    const item = await requireItem(tx, actor.householdId, id, {
      includeDeleted: transition === "delete" || transition === "restore",
    });
    let data: Prisma.ShoppingItemUncheckedUpdateInput;
    let action: string;
    if (transition === "check") {
      if (item.checkedAt) return item;
      data = {
        checkedAt: new Date(),
        checkedBy: actor.userId,
        checkedByName: actor.name,
      };
      action = "item.checked";
    } else if (transition === "uncheck") {
      if (!item.checkedAt) return item;
      data = { checkedAt: null, checkedBy: null, checkedByName: null };
      action = "item.unchecked";
    } else if (transition === "delete") {
      if (item.deletedAt) return item;
      data = { deletedAt: new Date() };
      action = "item.deleted";
    } else {
      if (!item.deletedAt) return item;
      await requireList(tx, actor.householdId, item.listId).catch(() => {
        throw errors.conflict(
          "list_deleted",
          "The item's list is deleted; restore the list first.",
        );
      });
      data = { deletedAt: null };
      action = "item.restored";
    }
    const updated = await tx.shoppingItem.update({
      where: { id },
      data: {
        ...data,
        fieldMeta: stampedMeta(
          item.fieldMeta,
          [
            transition === "check" || transition === "uncheck"
              ? "check"
              : "deleted",
          ],
          item.version + 1,
        ),
        version: { increment: 1 },
        serverSeq: await nextSeq(tx, actor.householdId),
      },
    });
    await recordActivity(tx, actor, {
      action,
      targetType: "item",
      targetId: id,
      listId: item.listId,
      summary: { name: item.name },
    });
    return updated;
  });
}

/** Tombstones every completed item in a list (ITEM-07). */
export async function clearCompleted(
  prisma: PrismaClient,
  actor: Actor,
  listId: string,
): Promise<string[]> {
  return mutate(prisma, actor.householdId, async (tx) => {
    const list = await requireList(tx, actor.householdId, listId);
    const done = await tx.shoppingItem.findMany({
      where: {
        householdId: actor.householdId,
        listId,
        deletedAt: null,
        checkedAt: { not: null },
      },
      orderBy: { id: "asc" },
    });
    if (done.length === 0) return [];
    const now = new Date();
    for (const item of done) {
      await tx.shoppingItem.update({
        where: { id: item.id },
        data: {
          deletedAt: now,
          fieldMeta: stampedMeta(item.fieldMeta, ["deleted"], item.version + 1),
          version: { increment: 1 },
          serverSeq: await nextSeq(tx, actor.householdId),
        },
      });
    }
    await recordActivity(tx, actor, {
      action: "items.cleared",
      targetType: "list",
      targetId: listId,
      listId,
      summary: { name: list.name, count: done.length },
    });
    return done.map((i) => i.id);
  });
}

// --- quick add ---------------------------------------------------------------

export type QuickAddResult = CreateItemResult & {
  parsed: { quantity: string | null; unit: string | null; name: string };
  catalogId: string | null;
};

export async function quickAdd(
  prisma: PrismaClient,
  actor: Actor,
  listId: string,
  input: {
    text: string;
    locale: "en" | "nl";
    onDuplicate: DuplicateMode;
    categoryId?: string | undefined;
  },
  resolver: CategoryResolver,
): Promise<QuickAddResult> {
  const parsed = parseQuickAdd(input.text);
  if (!parsed.name) {
    throw errors.validation("The text has no item name.", [
      { field: "text", code: "no_name", message: "Add an item name." },
    ]);
  }
  const match = matchCatalogItem(catalogSearchIndex, parsed.name, {
    lang: input.locale,
  });
  const result = await createItem(
    prisma,
    actor,
    listId,
    {
      name: match ? match.name[input.locale] : parsed.name.slice(0, 200),
      catalogId: match?.id ?? null,
      originalText: input.text,
      quantity: parsed.quantityDecimal,
      unit: parsed.unit,
      categoryId: input.categoryId,
      placement: {},
      onDuplicate: input.onDuplicate,
    },
    resolver,
  );
  return {
    ...result,
    parsed: {
      quantity: parsed.quantityDecimal,
      unit: parsed.unit,
      name: parsed.name,
    },
    catalogId: match?.id ?? null,
  };
}

// --- favorites -----------------------------------------------------------------

export async function addFavorite(
  prisma: PrismaClient,
  actor: Actor,
  input: {
    catalogId?: string | undefined;
    name: string;
    unit?: string | undefined;
    categoryId?: string | undefined;
    iconKey?: string | undefined;
  },
) {
  if (input.categoryId)
    await requireCategoryId(prisma, actor.householdId, input.categoryId);
  const known = input.catalogId ? catalogItems.get(input.catalogId) : undefined;
  const key = recentKey({
    catalogId: input.catalogId ?? null,
    name: input.name,
  });
  if (key === "n:") throw invalidReference("name", "The name is empty.");
  const fields = {
    catalogId: input.catalogId ?? null,
    name: input.name,
    unit: input.unit ?? null,
    categoryId: input.categoryId ?? null,
    iconKey: input.iconKey ?? known?.iconKey ?? null,
  };
  if (
    (await prisma.favorite.count({ where: { userId: actor.userId } })) >=
      MAX_FAVORITES &&
    !(await prisma.favorite.findUnique({
      where: { userId_key: { userId: actor.userId, key } },
      select: { id: true },
    }))
  ) {
    throw errors.conflict("limit_reached", "Too many favorites.");
  }
  return prisma.favorite.upsert({
    where: { userId_key: { userId: actor.userId, key } },
    create: {
      householdId: actor.householdId,
      userId: actor.userId,
      key,
      ...fields,
    },
    update: fields,
  });
}
