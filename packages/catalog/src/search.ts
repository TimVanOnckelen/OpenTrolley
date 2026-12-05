import type { CatalogData, CatalogItem, CatalogLanguage } from "./types.js";
import { editDistance, normalizeText } from "./text.js";

interface Entry {
  item: CatalogItem;
  text: string;
  words: string[];
  lang: CatalogLanguage;
  isName: boolean;
  original: string;
}

export interface SearchIndex {
  entries: Entry[];
}

export interface SearchResult {
  item: CatalogItem;
  /** Higher is better; roughly 0..110. */
  score: number;
  matchedText: string;
  matchedLang: CatalogLanguage;
  matchedAlias: boolean;
}

export interface SearchOptions {
  /** Preferred language: its matches rank slightly higher. Both are always searched. */
  lang?: CatalogLanguage;
  limit?: number;
}

export function createSearchIndex(
  catalog: Pick<CatalogData, "items">,
): SearchIndex {
  const entries: Entry[] = [];
  for (const item of catalog.items) {
    for (const lang of ["en", "nl"] as const) {
      const texts: [string, boolean][] = [
        [item.name[lang], true],
        ...item.aliases[lang].map((a): [string, boolean] => [a, false]),
      ];
      for (const [original, isName] of texts) {
        const text = normalizeText(original);
        if (!text) continue;
        entries.push({
          item,
          text,
          words: text.split(" "),
          lang,
          isName,
          original,
        });
      }
    }
  }
  return { entries };
}

function maxTypos(len: number): number {
  if (len <= 3) return 0;
  if (len <= 7) return 1;
  return 2;
}

/** Score one query token against one entry word (0 = no match). */
function scoreToken(token: string, word: string): number {
  if (token === word) return 100;
  if (word.startsWith(token))
    return 85 - Math.min(10, word.length - token.length);
  const allowed = maxTypos(token.length);
  if (allowed > 0) {
    // typo against the whole word (handles plurals / missing letters)
    const d = editDistance(token, word, allowed);
    if (d <= allowed) return 70 - d * 12;
    // typo against a same-length prefix (typing in progress with a mistake)
    if (word.length > token.length) {
      const dp = editDistance(token, word.slice(0, token.length), allowed);
      if (dp <= allowed) return 62 - dp * 12;
    }
  }
  if (token.length >= 3 && word.includes(token)) return 45;
  return 0;
}

function scoreEntry(tokens: string[], entry: Entry): number {
  let total = 0;
  const used = new Set<number>();
  for (const token of tokens) {
    let best = 0;
    let bestIdx = -1;
    entry.words.forEach((word, idx) => {
      if (used.has(idx)) return;
      const s = scoreToken(token, word);
      if (s > best) {
        best = s;
        bestIdx = idx;
      }
    });
    if (best === 0) return 0;
    used.add(bestIdx);
    total += best;
  }
  let score = total / tokens.length;
  // Penalise entries with many unmatched words so "melk" prefers "Melk" over "Melk chocolade".
  score -= Math.min(15, (entry.words.length - tokens.length) * 3);
  if (entry.isName) score += 5;
  return score;
}

/** Typo-tolerant search over names and aliases in all languages. */
export function searchCatalog(
  index: SearchIndex,
  query: string,
  options: SearchOptions = {},
): SearchResult[] {
  const normalized = normalizeText(query);
  if (!normalized) return [];
  const tokens = normalized.split(" ");
  const limit = options.limit ?? 10;
  const best = new Map<string, SearchResult>();
  for (const entry of index.entries) {
    let score = scoreEntry(tokens, entry);
    if (score <= 0) continue;
    if (options.lang && entry.lang === options.lang) score += 3;
    const prev = best.get(entry.item.id);
    if (!prev || score > prev.score) {
      best.set(entry.item.id, {
        item: entry.item,
        score,
        matchedText: entry.original,
        matchedLang: entry.lang,
        matchedAlias: !entry.isName,
      });
    }
  }
  return [...best.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.matchedText.length - b.matchedText.length ||
        a.item.id.localeCompare(b.item.id),
    )
    .slice(0, limit);
}

/**
 * Resolve free text (e.g. a parsed item name) to a catalog item only when the
 * match is confident; otherwise null so the caller creates a custom item.
 */
export function matchCatalogItem(
  index: SearchIndex,
  text: string,
  options: SearchOptions & { minScore?: number } = {},
): CatalogItem | null {
  const [top] = searchCatalog(index, text, { ...options, limit: 1 });
  return top && top.score >= (options.minScore ?? 65) ? top.item : null;
}
