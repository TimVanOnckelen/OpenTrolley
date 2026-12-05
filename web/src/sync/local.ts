/**
 * Offline-capable helpers built on the bundled catalog (no network): quick-add
 * parsing, duplicate detection and suggestions (SYNC-01, catalog offline).
 */
import type { Category, Item, Suggestion } from "@opentrolley/api-client";
import {
  catalog,
  createSearchIndex,
  matchCatalogItem,
  normalizeText,
  parseQuickAdd,
  searchCatalog,
  type CatalogItem,
} from "@opentrolley/catalog";

import type { Locale } from "../i18n/index.js";

let index: ReturnType<typeof createSearchIndex> | undefined;
const searchIndex = () => (index ??= createSearchIndex(catalog));
const catalogById = new Map(catalog.items.map((i) => [i.id, i]));

export function categoryIdForCatalogItem(
  item: CatalogItem | undefined,
  categories: readonly Category[],
): string | null {
  if (!item) return null;
  return categories.find((c) => c.catalogKey === item.categoryKey)?.id ?? null;
}

export interface LocalQuickAdd {
  name: string;
  catalogId: string | null;
  iconKey: string | null;
  originalText: string;
  quantity: string | null;
  unit: string | null;
  categoryId: string | null;
}

/** Same interpretation as the server's quick add (parse, catalog match). */
export function interpretQuickAdd(
  text: string,
  locale: Locale,
  categories: readonly Category[],
  categoryId?: string | null,
): LocalQuickAdd | null {
  const parsed = parseQuickAdd(text);
  if (!parsed.name) return null;
  const match = matchCatalogItem(searchIndex(), parsed.name, { lang: locale });
  return {
    name: match ? match.name[locale] : parsed.name.slice(0, 200),
    catalogId: match?.id ?? null,
    iconKey: match?.iconKey ?? null,
    originalText: text.slice(0, 300),
    quantity: parsed.quantityDecimal,
    unit: parsed.unit,
    categoryId:
      categoryId ?? categoryIdForCatalogItem(match ?? undefined, categories),
  };
}

export function areEquivalent(
  a: { catalogId: string | null; name: string },
  b: { catalogId: string | null; name: string },
): boolean {
  if (a.catalogId && b.catalogId) return a.catalogId === b.catalogId;
  return normalizeText(a.name) === normalizeText(b.name);
}

export const sameUnit = (a: string | null, b: string | null): boolean =>
  (a ?? "piece") === (b ?? "piece");

/** Catalog search mapped to the suggestion shape; works without the server. */
export function localSuggestions(input: {
  q: string;
  locale: Locale;
  limit: number;
  items: readonly Item[];
  categories: readonly Category[];
  /** Last favorites/recents answer received while online. */
  cached: readonly Suggestion[];
}): Suggestion[] {
  const active = input.items.filter((i) => !i.deletedAt && !i.checked);
  const activeFor = (catalogId: string | null, name: string) =>
    active.find((i) => areEquivalent(i, { catalogId, name }))?.id ?? null;
  if (!input.q.trim()) {
    return input.cached.map((s) => ({
      ...s,
      activeItemId: activeFor(s.catalogId ?? null, s.name),
    }));
  }
  const favorites = new Set(
    input.cached.filter((s) => s.isFavorite).map((s) => s.key),
  );
  return searchCatalog(searchIndex(), input.q, {
    lang: input.locale,
    limit: input.limit,
  }).map((hit) => {
    const item = catalogById.get(hit.item.id) ?? hit.item;
    const key = `c:${item.id}`;
    const name = item.name[input.locale];
    return {
      key,
      name,
      catalogId: item.id,
      iconKey: item.iconKey,
      categoryId: categoryIdForCatalogItem(item, input.categories),
      unit: item.defaultUnitKey ?? null,
      isFavorite: favorites.has(key),
      recentCount: 0,
      matchedAlias: hit.matchedAlias,
      activeItemId: activeFor(item.id, name),
      score: hit.score,
    } as Suggestion;
  });
}
