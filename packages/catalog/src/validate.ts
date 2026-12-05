import { PALETTE } from "./data/icons.js";
import { normalizeText } from "./text.js";
import { CATALOG_LANGUAGES } from "./types.js";
import type { CatalogData, IconSet } from "./types.js";

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEMVER = /^\d+\.\d+\.\d+$/;

const ALLOWED_TAGS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
]);
const ALLOWED_ATTRS = new Set([
  "xmlns",
  "viewBox",
  "fill",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "d",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "width",
  "height",
  "points",
  "transform",
  "opacity",
  "fill-rule",
  "clip-rule",
]);
const PAINT_ATTRS = new Set(["fill", "stroke"]);
const PAINT_VALUES = new Set<string>([
  "none",
  "currentcolor",
  ...Object.values(PALETTE).map((c) => c.toLowerCase()),
]);

/** Returns a list of problems with an SVG string (empty = safe and conformant). */
export function validateSvg(svg: string): string[] {
  const errors: string[] = [];
  const s = svg.trim();
  if (!s.startsWith("<svg") || !s.endsWith("</svg>"))
    errors.push("must be a single <svg> element");
  if (!/viewBox="0 0 48 48"/.test(s))
    errors.push('viewBox must be "0 0 48 48"');
  if (/<\s*script/i.test(s)) errors.push("contains <script>");
  if (/foreignObject/i.test(s)) errors.push("contains foreignObject");
  if (/\bon[a-z]+\s*=/i.test(s))
    errors.push("contains an on* event handler attribute");
  if (/href\s*=/i.test(s) || /xlink/i.test(s))
    errors.push("contains href/xlink reference");
  if (/url\s*\(/i.test(s)) errors.push("contains url() reference");
  if (/javascript:|data:/i.test(s))
    errors.push("contains javascript:/data: URI");
  if (s.length > 20000) errors.push("svg is larger than 20000 characters");
  if (/&/.test(s)) errors.push("contains an entity reference");
  if ((s.match(/<\s*svg\b/gi) ?? []).length !== 1)
    errors.push("must contain exactly one <svg> element (no nesting)");
  if (/>\s*[^<\s][^<]*</.test(s)) errors.push("contains text content");
  if (/<!|<\?/.test(s))
    errors.push("contains comment/doctype/processing instruction");
  if (/\bstyle\s*=|<\s*style/i.test(s)) errors.push("contains style");

  const tagRe = /<\s*(\/?)\s*([a-zA-Z][\w:-]*)([^>]*)>/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(s))) {
    const [, closing, name = "", attrs = ""] = m;
    if (!ALLOWED_TAGS.has(name)) errors.push(`disallowed element <${name}>`);
    if (closing) continue;
    const attrRe = /([a-zA-Z][\w:-]*)\s*=\s*"([^"]*)"/g;
    let a: RegExpExecArray | null;
    const seenKeys = new Set<string>();
    while ((a = attrRe.exec(attrs))) {
      const [, key = "", value = ""] = a;
      if (seenKeys.has(key))
        errors.push(`duplicate attribute ${key} on <${name}>`);
      seenKeys.add(key);
      if (
        key === "transform" &&
        !/^(?:\s*(?:translate|scale|rotate)\([-\d.,\s]*\)\s*)+$/.test(value)
      )
        errors.push(
          `transform "${value}" is not a plain translate/scale/rotate`,
        );
      if (!ALLOWED_ATTRS.has(key))
        errors.push(`disallowed attribute ${key} on <${name}>`);
      if (key === "xmlns" && value !== "http://www.w3.org/2000/svg")
        errors.push("unexpected xmlns");
      if (PAINT_ATTRS.has(key) && !PAINT_VALUES.has(value.toLowerCase())) {
        errors.push(`paint ${key}="${value}" is not in the palette`);
      }
    }
    const leftover = attrs.replace(attrRe, "").replace(/[\s/]/g, "");
    if (leftover) errors.push(`malformed attributes on <${name}>`);
  }
  return errors;
}

/** Validates data integrity. Returns human-readable errors (empty = valid). */
export function validateCatalog(data: CatalogData, icons: IconSet): string[] {
  const errors: string[] = [];
  if (!SEMVER.test(data.version))
    errors.push(`version "${data.version}" is not semver`);

  const checkLocalized = (
    what: string,
    value: Record<string, string> | undefined,
  ): void => {
    for (const lang of CATALOG_LANGUAGES) {
      if (!value?.[lang]?.trim())
        errors.push(`${what}: missing ${lang} translation`);
    }
  };

  const categoryKeys = new Set<string>();
  const orders = new Set<number>();
  for (const c of data.categories) {
    if (categoryKeys.has(c.key)) errors.push(`duplicate category key ${c.key}`);
    categoryKeys.add(c.key);
    if (!KEBAB.test(c.key))
      errors.push(`category key ${c.key} is not kebab-case`);
    if (orders.has(c.order)) errors.push(`duplicate category order ${c.order}`);
    orders.add(c.order);
    checkLocalized(`category ${c.key} label`, c.label);
    if (!icons[c.iconKey])
      errors.push(`category ${c.key}: unknown icon ${c.iconKey}`);
  }

  const unitKeys = new Set<string>();
  for (const u of data.units) {
    if (unitKeys.has(u.key)) errors.push(`duplicate unit key ${u.key}`);
    unitKeys.add(u.key);
    if (!KEBAB.test(u.key)) errors.push(`unit key ${u.key} is not kebab-case`);
    checkLocalized(`unit ${u.key} singular`, u.singular);
    checkLocalized(`unit ${u.key} plural`, u.plural);
  }

  const ids = new Set<string>();
  for (const item of data.items) {
    if (ids.has(item.id)) errors.push(`duplicate item id ${item.id}`);
    ids.add(item.id);
    if (!KEBAB.test(item.id))
      errors.push(`item id ${item.id} is not kebab-case`);
    checkLocalized(`item ${item.id} name`, item.name);
    if (!categoryKeys.has(item.categoryKey))
      errors.push(`item ${item.id}: unknown category ${item.categoryKey}`);
    if (!item.iconKey) errors.push(`item ${item.id}: missing icon key`);
    else if (!icons[item.iconKey])
      errors.push(`item ${item.id}: unknown icon ${item.iconKey}`);
    if (item.defaultUnitKey && !unitKeys.has(item.defaultUnitKey)) {
      errors.push(
        `item ${item.id}: unknown default unit ${item.defaultUnitKey}`,
      );
    }
    for (const lang of CATALOG_LANGUAGES) {
      const seen = new Set<string>([normalizeText(item.name[lang] ?? "")]);
      for (const alias of item.aliases[lang] ?? []) {
        const n = normalizeText(alias);
        if (!n) errors.push(`item ${item.id}: empty ${lang} alias`);
        else if (seen.has(n))
          errors.push(`item ${item.id}: redundant ${lang} alias "${alias}"`);
        seen.add(n);
      }
    }
  }

  for (const [key, svg] of Object.entries(icons)) {
    if (!KEBAB.test(key)) errors.push(`icon key ${key} is not kebab-case`);
    for (const e of validateSvg(svg)) errors.push(`icon ${key}: ${e}`);
  }
  return errors;
}

/** Checks the provenance document covers licensing and the Bring! prohibition. */
export function validateProvenance(text: string | undefined): string[] {
  if (!text) return ["PROVENANCE.md is missing or empty"];
  const errors: string[] = [];
  if (!/CC0/.test(text))
    errors.push("PROVENANCE.md must state the catalog data license (CC0)");
  if (!/CC-BY-4\.0/.test(text))
    errors.push("PROVENANCE.md must state the artwork license (CC-BY-4.0)");
  if (!/Bring!/.test(text))
    errors.push("PROVENANCE.md must prohibit copied Bring! content");
  return errors;
}
