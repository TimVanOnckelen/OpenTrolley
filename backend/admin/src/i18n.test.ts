import { describe, expect, it } from "vitest";

import { dictionaries } from "./i18n.js";

const placeholders = (s: string) =>
  [...s.matchAll(/\{(\w+)(?:,\s*plural)?/g)]
    .map((m) => m[1])
    .sort()
    .join();

describe("admin localization completeness", () => {
  it("has the same keys in English and Dutch, none empty", () => {
    expect(Object.keys(dictionaries.nl).sort()).toEqual(
      Object.keys(dictionaries.en).sort(),
    );
    for (const dict of Object.values(dictionaries)) {
      for (const [k, v] of Object.entries(dict)) {
        expect(v.trim(), k).not.toBe("");
      }
    }
  });

  it("keeps placeholders consistent", () => {
    for (const k of Object.keys(
      dictionaries.en,
    ) as (keyof typeof dictionaries.en)[]) {
      expect(placeholders(dictionaries.nl[k]), k).toBe(
        placeholders(dictionaries.en[k]),
      );
    }
  });

  it("does not leave Dutch strings identical to English except for names", () => {
    const same = (
      Object.keys(dictionaries.en) as (keyof typeof dictionaries.en)[]
    ).filter(
      (k) =>
        dictionaries.nl[k] === dictionaries.en[k] &&
        /[a-z]{4,} [a-z]{3,} [a-z]{3,}/i.test(dictionaries.en[k]),
    );
    expect(same).toEqual([]);
  });
});
