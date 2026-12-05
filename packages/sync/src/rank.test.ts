import { describe, expect, it } from "vitest";

import {
  compareRanked,
  generateKeyBetween,
  generateNKeysBetween,
  isValidRank,
  rankAtIndex,
} from "./rank.js";

describe("generateKeyBetween", () => {
  it("matches the reference fractional-indexing vectors", () => {
    const cases: [string | null, string | null, string][] = [
      [null, null, "a0"],
      [null, "a0", "Zz"],
      [null, "Zz", "Zy"],
      ["a0", null, "a1"],
      ["a1", null, "a2"],
      ["a0", "a1", "a0V"],
      ["a1", "a2", "a1V"],
      ["a0V", "a1", "a0l"],
      ["Zz", "a0", "ZzV"],
      ["Zz", "a1", "a0"],
      [null, "Y00", "Xzzz"],
      ["bzz", null, "c000"],
      ["a0", "a0V", "a0G"],
      ["a0", "a0G", "a08"],
      ["b125", "b129", "b127"],
      ["a0", "a1V", "a1"],
      ["Zz", "a01", "a0"],
      [null, "a0V", "a0"],
      [null, "b999", "b99"],
    ];
    for (const [a, b, expected] of cases) {
      expect(generateKeyBetween(a, b)).toBe(expected);
    }
  });

  it("rejects invalid or misordered bounds", () => {
    expect(() => generateKeyBetween("a1", "a0")).toThrow();
    expect(() => generateKeyBetween("a0", "a0")).toThrow();
    expect(() => generateKeyBetween("a00", null)).toThrow();
    expect(() => generateKeyBetween("0", null)).toThrow();
  });

  it("always produces valid ranks strictly between bounds", () => {
    let seed = 42;
    const rand = (n: number) => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed % n;
    };
    const keys: string[] = [];
    for (let i = 0; i < 2000; i++) {
      const pos = rand(keys.length + 1);
      const a = pos > 0 ? (keys[pos - 1] ?? null) : null;
      const b = pos < keys.length ? (keys[pos] ?? null) : null;
      const key = generateKeyBetween(a, b);
      expect(isValidRank(key)).toBe(true);
      if (a !== null) expect(key > a).toBe(true);
      if (b !== null) expect(key < b).toBe(true);
      keys.splice(pos, 0, key);
    }
    expect([...keys].sort()).toEqual(keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("does not grow unboundedly for appends and prepends", () => {
    let last: string | null = null;
    for (let i = 0; i < 500; i++) last = generateKeyBetween(last, null);
    expect(last!.length).toBeLessThan(8);
    let first: string | null = null;
    for (let i = 0; i < 500; i++) first = generateKeyBetween(null, first);
    expect(first!.length).toBeLessThan(8);
  });
});

describe("generateNKeysBetween", () => {
  it("returns ascending distinct keys within bounds", () => {
    for (const [a, b] of [
      [null, null],
      ["a0", null],
      [null, "a0"],
      ["a0", "a1"],
    ] as const) {
      const keys = generateNKeysBetween(a, b, 25);
      expect(keys).toHaveLength(25);
      expect([...keys].sort()).toEqual(keys);
      expect(new Set(keys).size).toBe(25);
      if (a) expect(keys[0]! > a).toBe(true);
      if (b) expect(keys[24]! < b).toBe(true);
    }
    expect(generateNKeysBetween("a0", "a1", 0)).toEqual([]);
  });
});

describe("ordering helpers", () => {
  it("sorts ties deterministically by id", () => {
    const items = [
      { id: "c", rank: "a0" },
      { id: "a", rank: "a1" },
      { id: "b", rank: "a0" },
    ];
    expect(items.sort(compareRanked).map((i) => i.id)).toEqual(["b", "c", "a"]);
    expect([...items].reverse().sort(compareRanked)).toEqual(items);
  });

  it("rankAtIndex inserts without touching siblings, even across ties", () => {
    const siblings = [
      { id: "a", rank: "a0" },
      { id: "b", rank: "a0" },
      { id: "c", rank: "a1" },
    ];
    expect(rankAtIndex(siblings, 0) < "a0").toBe(true);
    const mid = rankAtIndex(siblings, 2);
    expect(mid > "a0" && mid < "a1").toBe(true);
    expect(rankAtIndex(siblings, 3) > "a1").toBe(true);
    expect(rankAtIndex([], 0)).toBe("a0");
  });
});
