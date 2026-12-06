export const packageName = "@opentrolley/catalog";

export * from "./types.js";
export { categories } from "./data/categories.js";
export { units } from "./data/units.js";
export { items } from "./data/items.js";
export { icons, PALETTE } from "./data/icons.js";
export {
  CATALOG_VERSION,
  CATALOG_HASH,
  catalog,
  buildBundle,
  verifyBundle,
  bundleFileName,
  canonicalJson,
} from "./bundle.js";
export { sha256Hex } from "./hash.js";
export { normalizeText, editDistance } from "./text.js";
export {
  createSearchIndex,
  searchCatalog,
  matchCatalogItem,
  type SearchIndex,
  type SearchResult,
  type SearchOptions,
} from "./search.js";
export { parseQuickAdd, type ParsedQuickAdd } from "./parse.js";
export {
  validateCatalog,
  validateSvg,
  validateProvenance,
} from "./validate.js";
