/** Catalog schema types. All keys are stable, language-neutral identifiers. */

export const CATALOG_LANGUAGES = ["en", "nl"] as const;
export type CatalogLanguage = (typeof CATALOG_LANGUAGES)[number];

export type Localized<T = string> = Record<CatalogLanguage, T>;

export interface CatalogCategory {
  /** Stable key, kebab-case, never reused. */
  key: string;
  label: Localized;
  /** Default display order (ascending, unique). */
  order: number;
  iconKey: string;
}

export interface CatalogUnit {
  /** Stable key, kebab-case. */
  key: string;
  singular: Localized;
  plural: Localized;
  /** Extra spellings accepted by the quantity parser (per language). */
  aliases: Localized<readonly string[]>;
}

export interface CatalogItem {
  /** Stable id, kebab-case, never reused or renamed once released. */
  id: string;
  name: Localized;
  aliases: Localized<readonly string[]>;
  categoryKey: string;
  iconKey: string;
  defaultUnitKey?: string;
}

export interface CatalogData {
  /** Semver of the catalog content. Bump on every content change. */
  version: string;
  categories: readonly CatalogCategory[];
  units: readonly CatalogUnit[];
  items: readonly CatalogItem[];
}

/** Map of icon key to complete, sanitised SVG markup (viewBox 0 0 48 48). */
export type IconSet = Readonly<Record<string, string>>;

/** The distributable, cacheable catalog bundle. */
export interface CatalogBundle extends CatalogData {
  format: "opentrolley-catalog";
  schemaVersion: 1;
  /** sha256 (hex) of the canonical content (everything except `hash`). */
  hash: string;
  icons: IconSet;
}
