import { describe, expect, it } from "vitest";

import { parseQuickAdd } from "./parse.js";

const p = (s: string) => {
  const r = parseQuickAdd(s);
  return [r.quantity, r.unit, r.name];
};

describe("parseQuickAdd", () => {
  it.each([
    ["2 kg apples", [2, "kg", "apples"]],
    ["6 x eieren", [6, null, "eieren"]],
    ["6x eieren", [6, null, "eieren"]],
    ["6 × eggs", [6, null, "eggs"]],
    ["1,5 l melk", [1.5, "l", "melk"]],
    ["1.5l milk", [1.5, "l", "milk"]],
    ["appels 2kg", [2, "kg", "appels"]],
    ["melk 1,5 l", [1.5, "l", "melk"]],
    ["3 stuks brood", [3, "piece", "brood"]],
    ["3 pcs bread", [3, "piece", "bread"]],
    ["½ kg", [0.5, "kg", ""]],
    ["½ kg kaas", [0.5, "kg", "kaas"]],
    ["1½ l water", [1.5, "l", "water"]],
    ["1/2 kilo tomaten", [0.5, "kg", "tomaten"]],
    ["1 1/2 kg potatoes", [1.5, "kg", "potatoes"]],
    ["2 kg of apples", [2, "kg", "apples"]],
    ["2 kilo van de appels", [2, "kg", "appels"]],
    ["500 gram gehakt", [500, "g", "gehakt"]],
    ["500g gehakt", [500, "g", "gehakt"]],
    ["2 flessen water", [2, "bottle", "water"]],
    ["2 flessen", [2, null, "flessen"]],
    ["1 brood", [1, null, "brood"]],
    ["2 appels", [2, null, "appels"]],
    ["eieren x6", [6, null, "eieren"]],
    ["eieren 6x", [6, null, "eieren"]],
    ["eieren 6 stuks", [6, "piece", "eieren"]],
    ["3 el olie", [3, "tbsp", "olie"]],
    ["4 blikjes tomaten", [4, "can", "tomaten"]],
  ])("parses %s", (input, expected) => {
    expect(p(input)).toEqual(expected);
  });

  it("keeps the original text and exact decimals", () => {
    const r = parseQuickAdd("  0,1 kg  kaas ");
    expect(r.originalText).toBe("  0,1 kg  kaas ");
    expect(r.quantityDecimal).toBe("0.1");
    expect(parseQuickAdd("1/3 l melk").quantityDecimal).toBe("0.333333");
  });

  it.each([
    "melk",
    "7up",
    "3d printer",
    "Omega 3",
    "0 appels",
    "1/0 kg kaas",
    "",
    "   ",
    "x",
  ])("falls back to a custom item for %j", (input) => {
    const r = parseQuickAdd(input);
    expect(r.quantity).toBeNull();
    expect(r.unit).toBeNull();
    expect(r.name).toBe(input.trim());
  });

  it("never throws on odd input", () => {
    for (const s of [
      "2",
      "kg 2",
      "x2",
      "2 x",
      "1,",
      ",5 kg",
      "9999999 kg kaas",
      "½",
      "2 kg   ",
    ]) {
      expect(() => parseQuickAdd(s)).not.toThrow();
    }
    expect(parseQuickAdd("9999999 kg kaas").quantity).toBeNull();
  });

  it("handles extra edge cases", () => {
    expect(parseQuickAdd("0 apples").quantity).toBeNull();
    expect(parseQuickAdd("1/0 kg x").quantity).toBeNull();
    expect(parseQuickAdd("1 1/2 kg flour")).toMatchObject({
      quantityDecimal: "1.5",
      unit: "kg",
      name: "flour",
    });
    expect(parseQuickAdd("1,5 l melk")).toMatchObject({
      quantityDecimal: "1.5",
      unit: "l",
    });
    expect(parseQuickAdd("7up").quantity).toBeNull();
  });
});
