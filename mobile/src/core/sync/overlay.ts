import type { Category, Item, ShoppingList } from "@opentrolley/api-client";
import { items as catalogItems, normalizeText } from "@opentrolley/catalog";
import {
  compareRanked,
  generateKeyBetween,
  rankAtIndex,
  type Mutation,
} from "@opentrolley/sync";

/**
 * Optimistic local view: canonical replica rows plus the still-unsynced outbox mutations,
 * replayed in order. Because the replica only ever holds server state, a rejected or resynced
 * mutation needs no undo: it simply stops being replayed.
 */
export interface OverlayContext {
  categories: readonly Category[];
  /** The signed-in user, recorded as `checkedBy` / `createdBy` for local edits. */
  actor: { id: string; name: string } | null;
}

export interface OverlayState {
  lists: Map<string, ShoppingList>;
  items: Map<string, Item>;
}

const catalogById = new Map(catalogItems.map((i) => [i.id, i]));

export type Placement = { beforeId?: string; afterId?: string; rank?: string };

export const sameUnit = (a: string | null, b: string | null): boolean =>
  (a ?? "piece") === (b ?? "piece");

/** Same rule as the server (`areEquivalent`): shared catalog id, else normalized name. */
export function areEquivalent(
  a: { catalogId: string | null; name: string },
  b: { catalogId: string | null; name: string },
): boolean {
  if (a.catalogId && b.catalogId) return a.catalogId === b.catalogId;
  return normalizeText(a.name) === normalizeText(b.name);
}

export function openItems(items: Iterable<Item>, listId: string): Item[] {
  return [...items]
    .filter((i) => i.listId === listId && !i.deletedAt && !i.checked)
    .sort(compareRanked);
}

export function findEquivalent(
  items: Iterable<Item>,
  listId: string,
  draft: { catalogId: string | null; name: string },
): Item | undefined {
  return openItems(items, listId).find((i) => areEquivalent(i, draft));
}

/** Rank that appends after the last sibling. */
export function appendRank(siblings: readonly { rank: string }[]): string {
  return generateKeyBetween(siblings[siblings.length - 1]?.rank ?? null, null);
}

/** Rank for placing `movingId` next to the target among `siblings` (sorted). */
export function placementRank(
  siblings: readonly { id: string; rank: string }[],
  movingId: string,
  p: Placement,
): string | undefined {
  if (p.rank) return p.rank;
  const rest = siblings.filter((s) => s.id !== movingId);
  const targetId = p.beforeId ?? p.afterId;
  const idx = rest.findIndex((s) => s.id === targetId);
  if (idx < 0) return undefined;
  try {
    return rankAtIndex(rest, p.beforeId ? idx : idx + 1);
  } catch {
    return undefined;
  }
}

function effectiveCategory(
  categoryId: string | null,
  categories: readonly Category[],
): string {
  const c = categoryId ? categories.find((x) => x.id === categoryId) : null;
  if (c && !c.hidden) return c.id;
  return categories.find((x) => x.catalogKey === "other")?.id ?? "";
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const placementOf = (payload: Record<string, unknown>): Placement => ({
  ...(typeof payload.rank === "string" ? { rank: payload.rank } : {}),
  ...(typeof payload.beforeId === "string"
    ? { beforeId: payload.beforeId }
    : {}),
  ...(typeof payload.afterId === "string" ? { afterId: payload.afterId } : {}),
});

function applyItem(
  s: OverlayState,
  m: Mutation,
  ctx: OverlayContext,
  at: string,
): void {
  const p = m.payload;
  const existing = s.items.get(m.entityId);
  switch (m.op) {
    case "create": {
      if (existing) return;
      const listId = str(p.listId);
      const name = str(p.name);
      if (!listId || name === null) return;
      const catalogId = str(p.catalogId);
      if (p.onDuplicate === "merge") {
        const twin = findEquivalent(s.items.values(), listId, {
          catalogId,
          name,
        });
        if (twin && sameUnit(twin.unit, str(p.unit))) {
          const total =
            Number(twin.quantity ?? 1) + Number(str(p.quantity) ?? 1);
          const note = str(p.note);
          s.items.set(twin.id, {
            ...twin,
            quantity: String(Math.round(total * 1e6) / 1e6),
            unit: twin.unit ?? str(p.unit),
            note:
              note && note !== twin.note
                ? twin.note
                  ? `${twin.note} / ${note}`
                  : note
                : twin.note,
            updatedAt: at,
          });
          return;
        }
      }
      const known = catalogId ? catalogById.get(catalogId) : undefined;
      const categoryId =
        str(p.categoryId) ??
        (known
          ? (ctx.categories.find((c) => c.catalogKey === known.categoryKey)
              ?.id ?? null)
          : null);
      const siblings = openItems(s.items.values(), listId);
      const rank =
        placementRank(siblings, m.entityId, placementOf(p)) ??
        appendRank(siblings);
      s.items.set(m.entityId, {
        id: m.entityId,
        listId,
        name,
        catalogId,
        originalText: str(p.originalText),
        iconKey: str(p.iconKey) ?? known?.iconKey ?? null,
        quantity: str(p.quantity),
        unit: str(p.unit),
        note: str(p.note),
        categoryId,
        effectiveCategoryId: effectiveCategory(categoryId, ctx.categories),
        checked: false,
        checkedAt: null,
        checkedBy: null,
        rank,
        createdBy: ctx.actor,
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        version: 0,
        serverSeq: "0",
      });
      return;
    }
    case "update": {
      if (!existing) return;
      const next: Item = { ...existing, updatedAt: at };
      for (const key of [
        "name",
        "catalogId",
        "iconKey",
        "quantity",
        "unit",
        "note",
        "categoryId",
      ] as const) {
        if (key in p)
          (next as unknown as Record<string, unknown>)[key] = p[key];
      }
      if ("categoryId" in p)
        next.effectiveCategoryId = effectiveCategory(
          next.categoryId,
          ctx.categories,
        );
      s.items.set(existing.id, next);
      return;
    }
    case "move": {
      if (!existing) return;
      const rank = placementRank(
        openItems(s.items.values(), existing.listId),
        existing.id,
        placementOf(p),
      );
      if (rank) s.items.set(existing.id, { ...existing, rank, updatedAt: at });
      return;
    }
    case "check":
      if (existing)
        s.items.set(existing.id, {
          ...existing,
          checked: true,
          checkedAt: at,
          checkedBy: ctx.actor,
          updatedAt: at,
        });
      return;
    case "uncheck":
      if (existing)
        s.items.set(existing.id, {
          ...existing,
          checked: false,
          checkedAt: null,
          checkedBy: null,
          updatedAt: at,
        });
      return;
    case "delete":
      if (existing)
        s.items.set(existing.id, { ...existing, deletedAt: at, updatedAt: at });
      return;
    case "restore":
      if (existing)
        s.items.set(existing.id, {
          ...existing,
          deletedAt: null,
          updatedAt: at,
        });
      return;
  }
}

function applyList(
  s: OverlayState,
  m: Mutation,
  ctx: OverlayContext,
  at: string,
): void {
  const p = m.payload;
  const existing = s.lists.get(m.entityId);
  const patch = (fields: Partial<ShoppingList>) => {
    if (existing)
      s.lists.set(existing.id, { ...existing, ...fields, updatedAt: at });
  };
  switch (m.op) {
    case "create": {
      if (existing) return;
      const name = str(p.name);
      if (name === null) return;
      const siblings = [...s.lists.values()]
        .filter((l) => !l.deletedAt)
        .sort(compareRanked);
      s.lists.set(m.entityId, {
        id: m.entityId,
        name,
        rank:
          placementRank(siblings, m.entityId, placementOf(p)) ??
          appendRank(siblings),
        archivedAt: null,
        deletedAt: null,
        createdBy: ctx.actor?.id ?? null,
        createdAt: at,
        updatedAt: at,
        version: 0,
        serverSeq: "0",
      });
      return;
    }
    case "rename": {
      const name = str(p.name);
      if (name !== null) patch({ name });
      return;
    }
    case "move": {
      const rank = placementRank(
        [...s.lists.values()].filter((l) => !l.deletedAt).sort(compareRanked),
        m.entityId,
        placementOf(p),
      );
      if (rank) patch({ rank });
      return;
    }
    case "archive":
      patch({ archivedAt: at });
      return;
    case "unarchive":
      patch({ archivedAt: null });
      return;
    case "delete":
      patch({ deletedAt: at });
      return;
    case "restore":
      patch({ deletedAt: null });
      return;
  }
}

/** Replays `pending` (oldest first) over the canonical rows. Inputs are not modified. */
export function overlay(
  lists: readonly ShoppingList[],
  items: readonly Item[],
  pending: readonly Mutation[],
  ctx: OverlayContext,
): OverlayState {
  const state: OverlayState = {
    lists: new Map(lists.map((l) => [l.id, l])),
    items: new Map(items.map((i) => [i.id, i])),
  };
  for (const m of pending) {
    const at = new Date(m.clientTime).toISOString();
    if (m.entity === "item") applyItem(state, m, ctx, at);
    else applyList(state, m, ctx, at);
  }
  return state;
}

/** Visible lists (not deleted), sorted, with item counts derived from the visible items. */
export function visibleLists(state: OverlayState): ShoppingList[] {
  const counts = new Map<string, { itemCount: number; checkedCount: number }>();
  for (const i of state.items.values()) {
    if (i.deletedAt) continue;
    const c = counts.get(i.listId) ?? { itemCount: 0, checkedCount: 0 };
    c.itemCount++;
    if (i.checked) c.checkedCount++;
    counts.set(i.listId, c);
  }
  return [...state.lists.values()]
    .filter((l) => !l.deletedAt)
    .sort(compareRanked)
    .map((l) => ({
      ...l,
      itemCount: counts.get(l.id)?.itemCount ?? 0,
      checkedCount: counts.get(l.id)?.checkedCount ?? 0,
    }));
}

export function visibleItems(state: OverlayState, listId: string): Item[] {
  return [...state.items.values()]
    .filter((i) => i.listId === listId && !i.deletedAt)
    .sort(compareRanked);
}
