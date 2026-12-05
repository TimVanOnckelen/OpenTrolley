import type {
  Category,
  Item,
  ListCategoryOrder,
} from "@opentrolley/api-client";
import { icons, units as catalogUnits } from "@opentrolley/catalog";
import { compareRanked, rankAtIndex } from "@opentrolley/sync";

import type { Locale } from "../i18n/index.js";

export const isActive = (i: Item) => !i.checked && !i.deletedAt;

export function activeItems(items: readonly Item[]): Item[] {
  return items.filter(isActive).sort(compareRanked);
}

/** Completed items, most recently completed first. */
export function completedItems(items: readonly Item[]): Item[] {
  return items
    .filter((i) => i.checked && !i.deletedAt)
    .sort(
      (a, b) =>
        (b.checkedAt ?? "").localeCompare(a.checkedAt ?? "") ||
        a.id.localeCompare(b.id),
    );
}

export interface ItemGroup {
  id: string;
  name: string;
  iconKey: string | null;
  items: Item[];
}

/** Group active items by effective category in the list's category order; empty groups are omitted. */
export function groupByCategory(
  items: readonly Item[],
  order: ListCategoryOrder | undefined,
  categories: readonly Category[] | undefined,
  fallbackName: string,
): ItemGroup[] {
  const byId = new Map<string, ItemGroup>();
  const sequence: string[] = [];
  const entries = [...(order?.categories ?? [])].sort((a, b) =>
    compareRanked(
      { rank: a.rank, id: a.categoryId },
      { rank: b.rank, id: b.categoryId },
    ),
  );
  for (const entry of entries) {
    const cat =
      entry.category ?? categories?.find((c) => c.id === entry.categoryId);
    byId.set(entry.categoryId, {
      id: entry.categoryId,
      name: cat?.name ?? fallbackName,
      iconKey: cat?.iconKey ?? null,
      items: [],
    });
    sequence.push(entry.categoryId);
  }
  for (const item of items) {
    let group = byId.get(item.effectiveCategoryId);
    if (!group) {
      const cat = categories?.find((c) => c.id === item.effectiveCategoryId);
      group = {
        id: item.effectiveCategoryId,
        name: cat?.name ?? fallbackName,
        iconKey: cat?.iconKey ?? null,
        items: [],
      };
      byId.set(group.id, group);
      sequence.push(group.id);
    }
    group.items.push(item);
  }
  return sequence.map((id) => byId.get(id)!).filter((g) => g.items.length > 0);
}

/** Optimistic rank for placing an item before/after `targetId` among active siblings. */
export function optimisticRank(
  active: readonly Item[],
  movingId: string,
  placement: { beforeId?: string; afterId?: string },
): string | undefined {
  const rest = active.filter((i) => i.id !== movingId);
  const targetId = placement.beforeId ?? placement.afterId;
  const idx = rest.findIndex((i) => i.id === targetId);
  if (idx < 0) return undefined;
  try {
    return rankAtIndex(rest, placement.beforeId ? idx : idx + 1);
  } catch {
    return undefined; // unexpected rank shape: skip the optimistic move, the refetch corrects it
  }
}

/** Quantities are decimal strings on the wire; null means "1". */
export function adjustQuantity(
  quantity: string | null,
  delta: number,
): string | null {
  const current = quantity === null ? 1 : Number(quantity);
  const next = Math.round((current + delta) * 1e6) / 1e6;
  if (!(next > 0) || next > 100000) return quantity;
  return String(next);
}

/** Parse user input (comma or dot). `undefined` = invalid, `null` = cleared. */
export function parseQuantityInput(value: string): string | null | undefined {
  const trimmed = value.trim().replace(",", ".");
  if (trimmed === "") return null;
  if (!/^[0-9]{1,6}(\.[0-9]{1,6})?$/.test(trimmed)) return undefined;
  const n = Number(trimmed);
  if (!(n > 0) || n > 100000) return undefined;
  return String(n);
}

export function unitLabel(
  key: string | null,
  quantity: string | null,
  locale: Locale,
): string {
  if (!key) return "";
  const unit = catalogUnits.find((u) => u.key === key);
  if (!unit) return key;
  return Number(quantity ?? 1) === 1
    ? unit.singular[locale]
    : unit.plural[locale];
}

export const catalogUnitOptions = catalogUnits;

export function iconSvg(key: string | null | undefined): string | undefined {
  // Only own keys of the bundled, validated catalog: never prototype members.
  return key && Object.hasOwn(icons, key)
    ? (icons as Record<string, string>)[key]
    : undefined;
}

export const itemIconKeys: string[] = Object.keys(icons)
  .filter((k) => !k.startsWith("category-"))
  .sort();
