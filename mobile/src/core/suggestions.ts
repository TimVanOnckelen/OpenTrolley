import type { Suggestion } from "@opentrolley/api-client";
import {
  createSearchIndex,
  items as catalogItems,
  normalizeText,
  parseQuickAdd,
  searchCatalog,
} from "@opentrolley/catalog";

import type { Locale } from "./i18n";

export const catalogIndex = createSearchIndex({ items: catalogItems });

/** Instant on-device catalog suggestions (same index the server uses), without list context. */
export function localSuggestions(
  query: string,
  locale: Locale,
  limit = 8,
): Suggestion[] {
  const { name } = parseQuickAdd(query);
  const q = name || query;
  return searchCatalog(catalogIndex, q, { lang: locale, limit }).map((r) => ({
    key: `catalog:${r.item.id}`,
    name: r.item.name[locale],
    catalogId: r.item.id,
    iconKey: r.item.iconKey,
    categoryId: null,
    unit: r.item.defaultUnitKey ?? null,
    isFavorite: false,
    recentCount: 0,
    matchedAlias: r.matchedAlias,
    activeItemId: null,
    score: r.score,
  }));
}

/**
 * Merge authoritative server suggestions (favorites, recents, on-list flags, categories)
 * with local catalog hits: server entries win, local ones only fill gaps, deduped by
 * catalog id and normalized name.
 */
export function mergeSuggestions(
  server: readonly Suggestion[],
  local: readonly Suggestion[],
  limit = 8,
): Suggestion[] {
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const s of [...server, ...local]) {
    const keys = [
      s.catalogId ? `c:${s.catalogId}` : null,
      `n:${normalizeText(s.name)}`,
    ].filter((k): k is string => k !== null);
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

/** Text sent to quick add: keeps a typed quantity/unit when a suggestion is picked. */
export function textForSuggestion(
  typed: string,
  suggestion: Suggestion,
): string {
  const parsed = parseQuickAdd(typed);
  if (parsed.quantityDecimal !== null) {
    return [parsed.quantityDecimal, parsed.unit, suggestion.name]
      .filter(Boolean)
      .join(" ");
  }
  return suggestion.name;
}
