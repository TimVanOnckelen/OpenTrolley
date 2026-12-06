import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  buildBundle,
  bundleFileName,
  CATALOG_HASH,
  CATALOG_VERSION,
  catalog,
  verifyBundle,
} from "./bundle.js";
import { icons } from "./data/icons.js";
import { sha256Hex } from "./hash.js";
import {
  validateCatalog,
  validateProvenance,
  validateSvg,
} from "./validate.js";
import type { CatalogData } from "./types.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("launch catalog", () => {
  it("passes all validation checks", () => {
    expect(validateCatalog(catalog, icons)).toEqual([]);
  });

  it("has enough content", () => {
    expect(catalog.items.length).toBeGreaterThanOrEqual(150);
    expect(catalog.categories.length).toBeGreaterThanOrEqual(12);
    for (const c of catalog.categories) {
      expect(
        catalog.items.some((i) => i.categoryKey === c.key),
        c.key,
      ).toBe(true);
    }
  });

  it("has a unit set covering the required keys", () => {
    const keys = catalog.units.map((u) => u.key);
    for (const k of [
      "piece",
      "g",
      "kg",
      "ml",
      "l",
      "pack",
      "bunch",
      "bottle",
      "can",
      "jar",
    ]) {
      expect(keys).toContain(k);
    }
  });

  it("documents provenance and licenses", () => {
    const file = join(root, "PROVENANCE.md");
    expect(existsSync(file)).toBe(true);
    expect(validateProvenance(readFileSync(file, "utf8"))).toEqual([]);
    expect(
      existsSync(join(root, "..", "..", "website", "developers", "catalog.md")),
    ).toBe(true);
  });
});

describe("validation rejects bad data", () => {
  const base = (): { data: CatalogData; icons: Record<string, string> } => ({
    data: {
      version: "1.0.0",
      categories: [
        { key: "a", order: 1, iconKey: "i", label: { en: "A", nl: "A" } },
      ],
      units: [
        {
          key: "piece",
          singular: { en: "p", nl: "s" },
          plural: { en: "p", nl: "s" },
          aliases: { en: [], nl: [] },
        },
      ],
      items: [
        {
          id: "x",
          name: { en: "X", nl: "X" },
          aliases: { en: [], nl: [] },
          categoryKey: "a",
          iconKey: "i",
        },
      ],
    },
    icons: { i: icons["apple"] ?? "" },
  });

  it("accepts the base fixture", () => {
    const { data, icons: ic } = base();
    expect(validateCatalog(data, ic)).toEqual([]);
  });

  it("detects duplicate ids, missing translations, unknown category/icon/unit", () => {
    const { data, icons: ic } = base();
    const item = data.items[0]!;
    const bad: CatalogData = {
      ...data,
      items: [
        item,
        item,
        { ...item, id: "y", name: { en: "Y", nl: "" } },
        { ...item, id: "z", categoryKey: "nope" },
        { ...item, id: "w", iconKey: "nope" },
        { ...item, id: "v", defaultUnitKey: "nope" },
      ],
    };
    const errors = validateCatalog(bad, ic).join("\n");
    expect(errors).toMatch(/duplicate item id x/);
    expect(errors).toMatch(/item y name: missing nl/);
    expect(errors).toMatch(/item z: unknown category/);
    expect(errors).toMatch(/item w: unknown icon/);
    expect(errors).toMatch(/item v: unknown default unit/);
  });

  it("detects redundant aliases and bad versions", () => {
    const { data, icons: ic } = base();
    const bad: CatalogData = {
      ...data,
      version: "1",
      items: [{ ...data.items[0]!, aliases: { en: ["x"], nl: [] } }],
    };
    const errors = validateCatalog(bad, ic).join("\n");
    expect(errors).toMatch(/not semver/);
    expect(errors).toMatch(/redundant en alias/);
  });
});

describe("validateSvg", () => {
  const wrap = (inner: string, attrs = "") =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"${attrs}>${inner}</svg>`;

  it("accepts every shipped icon", () => {
    for (const [key, svg] of Object.entries(icons))
      expect(validateSvg(svg), key).toEqual([]);
  });

  it.each([
    ["script", wrap("<script>alert(1)</script>")],
    ["event handler", wrap('<path d="M0 0" onclick="x()"/>')],
    ["onload on svg", wrap("", ' onload="x()"')],
    ["external href", wrap('<image href="https://evil.test/a.png"/>')],
    ["xlink href", wrap('<use xlink:href="#a"/>')],
    ["foreignObject", wrap("<foreignObject><div/></foreignObject>")],
    ["url() paint", wrap('<path d="M0 0" fill="url(#a)"/>')],
    [
      "javascript uri",
      wrap('<a href="javascript:alert(1)"><path d="M0 0"/></a>'),
    ],
    ["style element", wrap("<style>*{}</style>")],
    ["off-palette colour", wrap('<path d="M0 0" fill="#123456"/>')],
    [
      "wrong viewBox",
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>',
    ],
    ["not svg", "<div></div>"],
    ["two roots", wrap("") + wrap("")],
    ["nested svg", wrap(wrap(""))],
    ["text content", wrap("<g>hello</g>")],
    ["entity", wrap('<path d="M0 0" fill="&#35;fff"/>')],
    ["duplicate attribute", wrap('<path d="M0 0" d="M1 1"/>')],
    ["odd transform", wrap('<g transform="skewX(1) foo"/>')],
    ["single-quoted attr", wrap("<path d='M0 0'/>")],
  ])("rejects %s", (_name, svg) => {
    expect(validateSvg(svg).length).toBeGreaterThan(0);
  });
});

describe("validateProvenance", () => {
  it("requires licenses and the Bring! prohibition", () => {
    expect(validateProvenance(undefined)).not.toEqual([]);
    expect(validateProvenance("CC0 CC-BY-4.0")).toHaveLength(1);
    expect(validateProvenance("CC0 CC-BY-4.0 No Bring! content")).toEqual([]);
  });
});

describe("bundle", () => {
  it("is deterministic and verifiable", () => {
    const a = buildBundle();
    const b = buildBundle();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.hash).toBe(CATALOG_HASH);
    expect(a.version).toBe(CATALOG_VERSION);
    expect(verifyBundle(a)).toBe(true);
    expect(verifyBundle({ ...a, version: "9.9.9" })).toBe(false);
  });

  it("includes every icon referenced and sorts items by id", () => {
    const b = buildBundle();
    for (const item of b.items) expect(b.icons[item.iconKey]).toBeDefined();
    const ids = b.items.map((i) => i.id);
    expect(ids).toEqual([...ids].sort());
    expect(bundleFileName(b)).toMatch(
      /^catalog\.v\d+\.\d+\.\d+\.[0-9a-f]{12}\.json$/,
    );
  });

  it("sha256 matches node:crypto", () => {
    for (const s of [
      "",
      "abc",
      "x".repeat(55),
      "x".repeat(56),
      "x".repeat(64),
      "crème brûlée 🍞".repeat(30),
    ]) {
      expect(sha256Hex(s)).toBe(createHash("sha256").update(s).digest("hex"));
    }
  });
});
