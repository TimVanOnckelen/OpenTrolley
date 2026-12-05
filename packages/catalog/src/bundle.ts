import { categories } from "./data/categories.js";
import { icons } from "./data/icons.js";
import { items } from "./data/items.js";
import { units } from "./data/units.js";
import { sha256Hex } from "./hash.js";
import type { CatalogBundle, CatalogData, IconSet } from "./types.js";

/** Semver of the catalog content. Bump on every change to data or artwork. */
export const CATALOG_VERSION = "1.0.0";

export const catalog: CatalogData = {
  version: CATALOG_VERSION,
  categories,
  units,
  items,
};

/** JSON.stringify with recursively sorted object keys: stable across runtimes. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortKeys((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/** Build the deterministic bundle: items sorted by id, hash over canonical content. */
export function buildBundle(
  data: CatalogData = catalog,
  iconSet: IconSet = icons,
): CatalogBundle {
  const content = {
    format: "opentrolley-catalog" as const,
    schemaVersion: 1 as const,
    version: data.version,
    categories: [...data.categories].sort((a, b) => a.order - b.order),
    units: [...data.units].sort((a, b) => a.key.localeCompare(b.key)),
    items: [...data.items].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    ),
    icons: Object.fromEntries(
      Object.entries(iconSet).sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  };
  const hash = sha256Hex(canonicalJson(content));
  return { ...content, hash };
}

/** Verify a bundle's hash (e.g. after loading it from a client cache). */
export function verifyBundle(bundle: CatalogBundle): boolean {
  const { hash, ...content } = bundle;
  return sha256Hex(canonicalJson(content)) === hash;
}

export const CATALOG_HASH: string = buildBundle().hash;

/** File name clients/CDNs can cache forever, e.g. `catalog.v1.0.0.3fa9c1d2e4b5.json`. */
export function bundleFileName(
  bundle: Pick<CatalogBundle, "version" | "hash">,
): string {
  return `catalog.v${bundle.version}.${bundle.hash.slice(0, 12)}.json`;
}
