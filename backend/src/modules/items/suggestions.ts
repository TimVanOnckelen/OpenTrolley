import {
  type CatalogItem,
  createSearchIndex,
  normalizeText,
  searchCatalog,
} from "@opentrolley/catalog";
import { compareRank } from "@opentrolley/sync";
import type { PrismaClient } from "@prisma/client";

import type { CategoryResolver } from "../categories/service.js";
import {
  areEquivalent,
  catalogItems,
  catalogSearchIndex,
  recentKey,
} from "./service.js";

export type Suggestion = {
  key: string;
  name: string;
  catalogId: string | null;
  iconKey: string | null;
  categoryId: string | null;
  unit: string | null;
  isFavorite: boolean;
  recentCount: number;
  matchedAlias: boolean;
  /** Id of an equivalent active item on `listId`, when one was given. */
  activeItemId: string | null;
  score: number;
};

const FAVORITE_BOOST = 20;
const DAY_MS = 86_400_000;

type Candidate = {
  key: string;
  name: string;
  catalogId: string | null;
  iconKey: string | null;
  categoryId: string | null;
  unit: string | null;
  isFavorite: boolean;
  recentCount: number;
  lastUsedAt: number;
  matchedAlias: boolean;
  base: number;
};

/**
 * Ranking (documented in docs and tested):
 *   score = match score (catalog / alias / typo-tolerant, 0..110)
 *         + 20 if the caller favorited it
 *         + min(12, 3 * log2(1 + household use count))
 *         + up to 3 for use in the last 30 days.
 * Ties break by name, then key, so the order is deterministic. With an empty
 * query only favorites and recents are returned (favorites first).
 */
export async function suggest(
  prisma: PrismaClient,
  input: {
    householdId: string;
    userId: string;
    query: string;
    locale: "en" | "nl";
    limit: number;
    listId?: string | undefined;
  },
  resolver: CategoryResolver,
): Promise<Suggestion[]> {
  const [favorites, recents] = await Promise.all([
    prisma.favorite.findMany({
      where: { householdId: input.householdId, userId: input.userId },
    }),
    prisma.recentItem.findMany({
      where: { householdId: input.householdId },
      orderBy: [{ useCount: "desc" }, { lastUsedAt: "desc" }],
      take: 500,
    }),
  ]);

  const candidates = new Map<string, Candidate>();
  const query = normalizeText(input.query);
  const now = Date.now();

  const learned = new Map<string, Candidate>();
  const touch = (
    key: string,
    seed: Pick<
      Candidate,
      "name" | "catalogId" | "iconKey" | "categoryId" | "unit"
    >,
  ): Candidate => {
    let c = learned.get(key);
    if (!c) {
      c = {
        key,
        ...seed,
        isFavorite: false,
        recentCount: 0,
        lastUsedAt: 0,
        matchedAlias: false,
        base: 0,
      };
      learned.set(key, c);
    }
    return c;
  };
  for (const r of recents) {
    const c = touch(r.key, r);
    c.recentCount = r.useCount;
    c.lastUsedAt = r.lastUsedAt.getTime();
  }
  for (const f of favorites) {
    const c = touch(f.key, f);
    c.isFavorite = true;
    c.name = f.name;
    c.unit = f.unit ?? c.unit;
  }

  const fromCatalog = (item: CatalogItem, score: number, alias: boolean) => {
    const key = `c:${item.id}`;
    const seen = learned.get(key);
    candidates.set(key, {
      key,
      name: item.name[input.locale],
      catalogId: item.id,
      iconKey: seen?.iconKey ?? item.iconKey,
      categoryId:
        seen?.categoryId ?? resolver.byKey.get(item.categoryKey)?.id ?? null,
      unit: seen?.unit ?? item.defaultUnitKey ?? null,
      isFavorite: seen?.isFavorite ?? false,
      recentCount: seen?.recentCount ?? 0,
      lastUsedAt: seen?.lastUsedAt ?? 0,
      matchedAlias: alias,
      base: score,
    });
  };

  if (!query) {
    for (const c of learned.values()) {
      const item = c.catalogId ? catalogItems.get(c.catalogId) : undefined;
      if (item) fromCatalog(item, 50, false);
      else candidates.set(c.key, { ...c, base: 50 });
    }
  } else {
    for (const hit of searchCatalog(catalogSearchIndex, query, {
      lang: input.locale,
      limit: 30,
    })) {
      fromCatalog(hit.item, hit.score, hit.matchedAlias);
    }
    // Custom favorites/recents get the same typo-tolerant matching.
    const pool = [...learned.values()].filter((c) => !c.catalogId);
    const pseudo: CatalogItem[] = pool.map((c) => ({
      id: c.key,
      name: { en: c.name, nl: c.name },
      aliases: { en: [], nl: [] },
      categoryKey: "other",
      iconKey: c.iconKey ?? "",
    }));
    const index = createSearchIndex({ items: pseudo });
    for (const hit of searchCatalog(index, query, { limit: 30 })) {
      const c = learned.get(hit.item.id)!;
      candidates.set(c.key, { ...c, base: hit.score });
    }
  }

  let activeItems: { id: string; catalogId: string | null; name: string }[] =
    [];
  if (input.listId) {
    activeItems = await prisma.shoppingItem.findMany({
      where: {
        householdId: input.householdId,
        listId: input.listId,
        deletedAt: null,
        checkedAt: null,
      },
      select: { id: true, catalogId: true, name: true },
      orderBy: { id: "asc" },
    });
  }

  const scored = [...candidates.values()].map((c) => {
    const usage = Math.min(12, 3 * Math.log2(1 + c.recentCount));
    const recency =
      c.lastUsedAt > 0
        ? 3 * Math.max(0, 1 - (now - c.lastUsedAt) / (30 * DAY_MS))
        : 0;
    const score =
      Math.round(
        (c.base + (c.isFavorite ? FAVORITE_BOOST : 0) + usage + recency) * 10,
      ) / 10;
    const suggestion: Suggestion = {
      key: c.key,
      name: c.name,
      catalogId: c.catalogId,
      iconKey: c.iconKey,
      categoryId: c.categoryId,
      unit: c.unit,
      isFavorite: c.isFavorite,
      recentCount: c.recentCount,
      matchedAlias: c.matchedAlias,
      activeItemId: null,
      score,
    };
    return suggestion;
  });
  const top = scored
    .sort(
      (a, b) =>
        b.score - a.score ||
        compareRank(a.name.toLowerCase(), b.name.toLowerCase()) ||
        compareRank(a.key, b.key),
    )
    .slice(0, input.limit);
  // Equivalence is matched against the (possibly 1,000) active items, so do it
  // only for the suggestions that are returned, not for all ~500 candidates.
  if (activeItems.length > 0) {
    for (const suggestion of top) {
      const active = activeItems.find((item) =>
        areEquivalent(item, {
          catalogId: suggestion.catalogId,
          name: suggestion.name,
        }),
      );
      suggestion.activeItemId = active?.id ?? null;
    }
  }
  return top;
}

export { recentKey };
