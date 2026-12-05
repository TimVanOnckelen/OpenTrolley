import { describe, expect, it } from "vitest";

import { catalog } from "./bundle.js";
import {
  createSearchIndex,
  matchCatalogItem,
  searchCatalog,
} from "./search.js";
import { editDistance, normalizeText } from "./text.js";

const index = createSearchIndex(catalog);
const top = (q: string, lang?: "en" | "nl") =>
  searchCatalog(index, q, { lang })[0]?.item.id;

describe("normalizeText", () => {
  it("lowercases and strips diacritics and punctuation", () => {
    expect(normalizeText("  Crème  Fraîche! ")).toBe("creme fraiche");
    expect(normalizeText("Maïs")).toBe("mais");
    expect(normalizeText("avocado's")).toBe("avocado s");
  });
});

describe("editDistance", () => {
  it("handles substitutions, transpositions and bounds", () => {
    expect(editDistance("appel", "appel")).toBe(0);
    expect(editDistance("appel", "apple")).toBe(1);
    expect(editDistance("melk", "mlek")).toBe(1);
    expect(editDistance("kaas", "kas")).toBe(1);
    expect(editDistance("abcdef", "uvwxyz", 2)).toBeGreaterThan(2);
  });
});

describe("searchCatalog", () => {
  it("finds exact names and aliases in both languages", () => {
    expect(top("appel")).toBe("apple");
    expect(top("apples")).toBe("apple");
    expect(top("melk")).toBe("milk");
    expect(top("havermelk")).toBe("plant-milk");
    expect(top("stokbrood")).toBe("baguette");
    expect(top("toilet paper")).toBe("toilet-paper");
  });

  it("supports prefixes while typing", () => {
    expect(top("aardb")).toBe("strawberries");
    expect(top("bana")).toBe("banana");
  });

  it("tolerates typos and diacritic differences", () => {
    expect(top("appl")).toBe("apple");
    expect(top("bannan")).toBe("banana");
    expect(top("mlek")).toBe("milk");
    expect(top("komkomer")).toBe("cucumber");
    expect(top("yoghrut")).toBe("yogurt");
    expect(top("creme fraiche")).toBe("cream");
    expect(top("mais")).toBe("canned-corn");
  });

  it("matches multi-word queries", () => {
    expect(top("olijf olie")).toBe("olive-oil");
    expect(top("peanut butter")).toBe("peanut-butter");
    expect(top("rode wijn")).toBe("red-wine");
  });

  it("ranks exact above fuzzy and respects limit", () => {
    const results = searchCatalog(index, "milk", { limit: 3 });
    expect(results).toHaveLength(3);
    expect(results[0]?.item.id).toBe("milk");
    expect(results[0]?.score).toBeGreaterThan(results[1]?.score ?? 0);
  });

  it("returns nothing for empty or unrelated queries", () => {
    expect(searchCatalog(index, "   ")).toEqual([]);
    expect(searchCatalog(index, "qzxqzxqzx")).toEqual([]);
  });

  it("is deterministic", () => {
    expect(searchCatalog(index, "kaas")).toEqual(searchCatalog(index, "kaas"));
  });
});

describe("matchCatalogItem", () => {
  it("returns an item only for confident matches", () => {
    expect(matchCatalogItem(index, "eieren")?.id).toBe("eggs");
    expect(matchCatalogItem(index, "zzzzzz")).toBeNull();
  });
});
