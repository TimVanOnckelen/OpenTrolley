import { units as defaultUnits } from "./data/units.js";
import { normalizeText } from "./text.js";
import type { CatalogUnit } from "./types.js";

export interface ParsedQuickAdd {
  /** Numeric quantity, or null when none was recognised. */
  quantity: number | null;
  /** Exact decimal string (no binary float artefacts), e.g. "1.5". */
  quantityDecimal: string | null;
  /** Stable unit key, or null (unit-less quantity = pieces). */
  unit: string | null;
  /** Remaining item name; may be empty for input like "½ kg". */
  name: string;
  /** The untouched input. */
  originalText: string;
}

/** Units that describe an amount only; with no name left they stay units. */
const MEASURE_UNITS = new Set([
  "piece",
  "g",
  "kg",
  "ml",
  "cl",
  "l",
  "tbsp",
  "tsp",
]);

const FRACTIONS: Record<string, number> = {
  "½": 1 / 2,
  "¼": 1 / 4,
  "¾": 3 / 4,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "⅛": 1 / 8,
};
const FRAC = "[½¼¾⅓⅔⅛]";
const NUM = `\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|(?:\\d+\\s?)?${FRAC}|\\d+(?:[.,]\\d+)?`;
const MULT = "[x×]";

const unitMapCache = new WeakMap<readonly CatalogUnit[], Map<string, string>>();

function unitMap(units: readonly CatalogUnit[]): Map<string, string> {
  let map = unitMapCache.get(units);
  if (map) return map;
  map = new Map();
  const add = (text: string, key: string): void => {
    const n = normalizeText(text);
    if (n && !n.includes(" ") && !map!.has(n)) map!.set(n, key);
  };
  for (const u of units) {
    add(u.key, u.key);
    for (const lang of ["en", "nl"] as const) {
      add(u.singular[lang], u.key);
      add(u.plural[lang], u.key);
      for (const a of u.aliases[lang]) add(a, u.key);
    }
  }
  unitMapCache.set(units, map);
  return map;
}

function toDecimalString(n: number): string {
  return String(Number(n.toFixed(6)));
}

function parseNumber(raw: string): number | null {
  const s = raw.trim();
  let m = /^(\d+)\s+(\d+)\/(\d+)$/.exec(s);
  if (m) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  m = /^(\d+)\/(\d+)$/.exec(s);
  if (m) return Number(m[2]) === 0 ? null : Number(m[1]) / Number(m[2]);
  m = new RegExp(`^(\\d+)?\\s?(${FRAC})$`, "u").exec(s);
  if (m) return Number(m[1] ?? 0) + (FRACTIONS[m[2] ?? ""] ?? 0);
  if (/^\d+([.,]\d+)?$/.test(s)) return Number(s.replace(",", "."));
  return null;
}

function result(
  originalText: string,
  quantity: number | null,
  unit: string | null,
  name: string,
): ParsedQuickAdd {
  if (
    quantity !== null &&
    (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000)
  ) {
    return fallback(originalText);
  }
  return {
    quantity,
    quantityDecimal: quantity === null ? null : toDecimalString(quantity),
    unit,
    name: name.trim(),
    originalText,
  };
}

function fallback(originalText: string): ParsedQuickAdd {
  return {
    quantity: null,
    quantityDecimal: null,
    unit: null,
    name: originalText.trim(),
    originalText,
  };
}

function cleanName(name: string): string {
  return name
    .replace(/^(?:(?:of|van|de|het|een|the|a)\s+)+/iu, "")
    .replace(/[\s,;:.-]+$/u, "")
    .trim();
}

/**
 * Parse natural quick-add text in English or Dutch.
 * Ambiguous input falls back to the whole text as a custom item name.
 */
export function parseQuickAdd(
  input: string,
  options: { units?: readonly CatalogUnit[] } = {},
): ParsedQuickAdd {
  const originalText = input;
  const text = input.trim().replace(/\s+/g, " ");
  if (!text) return fallback(originalText);
  const map = unitMap(options.units ?? defaultUnits);
  const unitOf = (token: string): string | undefined =>
    map.get(normalizeText(token.replace(/\.$/, "")));

  // Leading quantity: "2 kg apples", "6 x eieren", "1,5l melk", "½ kg", "3 stuks brood"
  const lead = new RegExp(`^(${NUM})(.*)$`, "iu").exec(text);
  if (lead) {
    const qty = parseNumber(lead[1] ?? "");
    let rest = lead[2] ?? "";
    if (qty !== null) {
      let unit: string | null = null;
      let unitWord = "";
      let ok = true;
      const mult = new RegExp(`^\\s*${MULT}(?=\\s|$)`, "iu").exec(rest);
      if (mult) {
        rest = rest.slice(mult[0].length);
      }
      const startsWithSpace = /^\s/.test(rest) || rest === "";
      rest = rest.trimStart();
      const first = /^(\p{L}+\.?)(?=\s|$)/u.exec(rest);
      if (first && !mult) {
        const u = unitOf(first[1] ?? "");
        if (u) {
          unit = u;
          unitWord = first[1] ?? "";
          rest = rest.slice(first[0].length).trimStart();
        } else if (!startsWithSpace) {
          ok = false; // "7up", "3d printer"
        }
      } else if (!mult && !startsWithSpace && rest !== "") {
        ok = false;
      }
      if (ok) {
        let name = unit ? cleanName(rest) : rest.trim();
        if (unit && !name && !MEASURE_UNITS.has(unit)) {
          // "2 flessen" / "1 brood": the "unit" is really the item name
          return result(originalText, qty, null, unitWord.replace(/\.$/, ""));
        }
        if (!unit) name = name.replace(/^[,;:]\s*/, "");
        if (name || unit) return result(originalText, qty, unit, name);
      }
    }
  }

  // Trailing quantity: "appels 2kg", "melk 1,5 l", "eieren x6", "eieren 6x", "eieren 6 stuks"
  const trail = new RegExp(
    `^(.*\\S)\\s+(?:(${MULT})\\s?)?(${NUM})\\s*(\\p{L}+\\.?)?$`,
    "iu",
  ).exec(text);
  if (trail) {
    const pre = trail[2];
    const qty = parseNumber(trail[3] ?? "");
    const word = trail[4];
    if (qty !== null) {
      if (word) {
        const u = unitOf(word);
        if (u && !pre)
          return result(originalText, qty, u, cleanName(trail[1] ?? ""));
        if (!u && /^[x×]$/iu.test(word) && !pre) {
          return result(originalText, qty, null, cleanName(trail[1] ?? ""));
        }
      } else if (pre) {
        return result(originalText, qty, null, cleanName(trail[1] ?? ""));
      }
    }
  }

  return fallback(originalText);
}
