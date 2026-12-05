import type {
  Category,
  Item,
  ListCategoryOrder,
} from "@opentrolley/api-client";
import { generateKeyBetween } from "@opentrolley/sync";
import { describe, expect, it } from "vitest";

import {
  activeItems,
  adjustQuantity,
  canEditRole,
  completedItems,
  formatQuantity,
  groupByCategory,
  iconSvg,
  optimisticRank,
  parseQuantityInput,
  stepPlacement,
  unitLabel,
} from "./items";

const r1 = generateKeyBetween(null, null);
const r2 = generateKeyBetween(r1, null);
const r3 = generateKeyBetween(r2, null);

function item(over: Partial<Item> & { id: string }): Item {
  return {
    listId: "l",
    name: over.id,
    catalogId: null,
    originalText: null,
    iconKey: null,
    quantity: null,
    unit: null,
    note: null,
    categoryId: null,
    effectiveCategoryId: "c1",
    checked: false,
    checkedAt: null,
    checkedBy: null,
    rank: r1,
    createdBy: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    deletedAt: null,
    version: 1,
    serverSeq: "1",
    ...over,
  };
}

describe("active/completed ordering", () => {
  it("keeps active items in rank order and drops checked/deleted ones", () => {
    const items = [
      item({ id: "b", rank: r2 }),
      item({ id: "a", rank: r1 }),
      item({ id: "x", checked: true }),
      item({ id: "d", deletedAt: "2026-01-02T00:00:00Z" }),
    ];
    expect(activeItems(items).map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("sorts completed items by most recent completion", () => {
    const items = [
      item({ id: "old", checked: true, checkedAt: "2026-01-01T10:00:00Z" }),
      item({ id: "new", checked: true, checkedAt: "2026-01-01T12:00:00Z" }),
      item({ id: "open" }),
    ];
    expect(completedItems(items).map((i) => i.id)).toEqual(["new", "old"]);
  });
});

describe("groupByCategory", () => {
  const cat = (id: string, name: string): Category =>
    ({ id, name, iconKey: "category-x" }) as Category;
  const entry = (categoryId: string, rank: string) => ({
    categoryId,
    rank,
    defaultRank: rank,
    overridden: false,
    hidden: false,
  });
  const order: ListCategoryOrder = {
    categories: [entry("dairy", r2), entry("fruit", r1), entry("empty", r3)],
  };
  const categories = [
    cat("dairy", "Dairy"),
    cat("fruit", "Fruit"),
    cat("odd", "Odd"),
  ];

  it("follows the list category order and omits empty groups", () => {
    const groups = groupByCategory(
      [
        item({ id: "milk", effectiveCategoryId: "dairy" }),
        item({ id: "apple", effectiveCategoryId: "fruit" }),
      ],
      order,
      categories,
      "Other",
    );
    expect(groups.map((g) => g.name)).toEqual(["Fruit", "Dairy"]);
  });

  it("appends categories missing from the order and falls back to the generic name", () => {
    const groups = groupByCategory(
      [
        item({ id: "a", effectiveCategoryId: "odd" }),
        item({ id: "b", effectiveCategoryId: "unknown" }),
      ],
      order,
      categories,
      "Other",
    );
    expect(groups.map((g) => g.name)).toEqual(["Odd", "Other"]);
  });
});

describe("placement", () => {
  it("steps to the neighbour and stops at the edges", () => {
    const ids = ["a", "b", "c"];
    expect(stepPlacement(ids, "b", -1)).toEqual({ beforeId: "a" });
    expect(stepPlacement(ids, "b", 1)).toEqual({ afterId: "c" });
    expect(stepPlacement(ids, "a", -1)).toBeNull();
    expect(stepPlacement(ids, "c", 1)).toBeNull();
    expect(stepPlacement(ids, "zzz", 1)).toBeNull();
  });

  it("computes an optimistic rank between siblings", () => {
    const active = [
      item({ id: "a", rank: r1 }),
      item({ id: "b", rank: r2 }),
      item({ id: "c", rank: r3 }),
    ];
    const rank = optimisticRank(active, "c", { beforeId: "b" });
    expect(rank).toBeDefined();
    expect(rank! > r1 && rank! < r2).toBe(true);
    expect(
      optimisticRank(active, "c", { beforeId: "missing" }),
    ).toBeUndefined();
  });
});

describe("quantity stepping", () => {
  it("steps by one, treating null as 1", () => {
    expect(adjustQuantity(null, 1)).toBe("2");
    expect(adjustQuantity("2", 1)).toBe("3");
    expect(adjustQuantity("2.5", -1)).toBe("1.5");
  });
  it("never goes to zero or past the maximum", () => {
    expect(adjustQuantity(null, -1)).toBeNull();
    expect(adjustQuantity("1", -1)).toBe("1");
    expect(adjustQuantity("100000", 1)).toBe("100000");
  });
  it("avoids binary float artefacts", () => {
    expect(adjustQuantity("0.1", 0.2)).toBe("0.3");
  });
  it("parses user input with comma or dot", () => {
    expect(parseQuantityInput("1,5")).toBe("1.5");
    expect(parseQuantityInput(" 2 ")).toBe("2");
    expect(parseQuantityInput("")).toBeNull();
    expect(parseQuantityInput("0")).toBeUndefined();
    expect(parseQuantityInput("abc")).toBeUndefined();
    expect(parseQuantityInput("1.2.3")).toBeUndefined();
    expect(parseQuantityInput("1000000")).toBeUndefined();
  });
});

describe("labels and permissions", () => {
  it("localizes units with singular/plural", () => {
    expect(unitLabel("piece", "1", "nl")).toBe("stuk");
    expect(unitLabel("piece", "2", "nl")).toBe("stuks");
    expect(unitLabel("piece", "2", "en")).toBe("pieces");
    expect(unitLabel("custom", "1", "en")).toBe("custom");
    expect(unitLabel(null, "1", "en")).toBe("");
  });
  it("formats quantity with unit and locale decimals", () => {
    expect(formatQuantity("1.5", "kg", "nl")).toBe("1,5 kg");
    expect(formatQuantity("1.5", "kg", "en")).toBe("1.5 kg");
    expect(formatQuantity(null, "kg", "en")).toBe("");
  });
  it("only resolves own catalog icon keys", () => {
    expect(iconSvg("constructor")).toBeUndefined();
    expect(iconSvg(null)).toBeUndefined();
  });
  it("treats viewers as read-only", () => {
    expect(canEditRole("viewer")).toBe(false);
    expect(canEditRole(null)).toBe(false);
    expect(canEditRole("editor")).toBe(true);
    expect(canEditRole("owner")).toBe(true);
  });
});
