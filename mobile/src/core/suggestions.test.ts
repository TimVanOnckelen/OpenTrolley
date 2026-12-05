import type { Suggestion } from "@opentrolley/api-client";
import { describe, expect, it } from "vitest";

import {
  localSuggestions,
  mergeSuggestions,
  textForSuggestion,
} from "./suggestions";

const sug = (over: Partial<Suggestion> & { name: string }): Suggestion => ({
  key: over.name,
  catalogId: null,
  iconKey: null,
  categoryId: null,
  unit: null,
  isFavorite: false,
  recentCount: 0,
  matchedAlias: false,
  activeItemId: null,
  score: 1,
  ...over,
});

describe("local suggestions", () => {
  it("finds catalog items in both languages", () => {
    const en = localSuggestions("milk", "en");
    expect(en.length).toBeGreaterThan(0);
    expect(en[0]?.name.toLowerCase()).toContain("milk");
    const nl = localSuggestions("melk", "nl");
    expect(nl[0]?.name.toLowerCase()).toContain("melk");
    expect(localSuggestions("", "en")).toEqual([]);
  });
  it("ignores a typed quantity when matching", () => {
    expect(
      localSuggestions("2 kg apples", "en")[0]?.name.toLowerCase(),
    ).toContain("apple");
  });
});

describe("mergeSuggestions", () => {
  it("keeps server entries first and fills gaps with local ones", () => {
    const server = [
      sug({
        name: "Milk",
        catalogId: "milk",
        isFavorite: true,
        activeItemId: "i1",
      }),
    ];
    const local = [
      sug({ name: "Milk", catalogId: "milk" }),
      sug({ name: "Milk chocolate", catalogId: "milk-chocolate" }),
    ];
    const merged = mergeSuggestions(server, local);
    expect(merged.map((s) => s.name)).toEqual(["Milk", "Milk chocolate"]);
    expect(merged[0]?.isFavorite).toBe(true);
  });
  it("dedupes custom items by normalized name and respects the limit", () => {
    const merged = mergeSuggestions(
      [sug({ name: "Café" }), sug({ name: "Tea" })],
      [sug({ name: "cafe" }), sug({ name: "Rice" })],
      3,
    );
    expect(merged.map((s) => s.name)).toEqual(["Café", "Tea", "Rice"]);
  });
});

describe("textForSuggestion", () => {
  it("keeps a typed quantity and unit", () => {
    expect(textForSuggestion("2 kg app", sug({ name: "Apples" }))).toBe(
      "2 kg Apples",
    );
    expect(textForSuggestion("3 app", sug({ name: "Apples" }))).toBe(
      "3 Apples",
    );
  });
  it("uses just the name without a quantity", () => {
    expect(textForSuggestion("app", sug({ name: "Apples" }))).toBe("Apples");
  });
});
