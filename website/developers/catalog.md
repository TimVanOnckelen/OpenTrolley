# OpenTrolley catalog

The catalog (`packages/catalog`) is the openly distributable English/Dutch grocery vocabulary used for quick add,
suggestions, categories and item icons. It works fully offline: clients bundle or cache one versioned JSON file.

## Licenses

- Catalog data (categories, units, items, names, aliases, translations): **CC0 1.0**.
- Artwork (all SVG icons): **CC-BY-4.0**, attribution "OpenTrolley contributors".
- Code: MIT.

Full provenance: [`packages/catalog/PROVENANCE.md`](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/packages/catalog/PROVENANCE.md).

**Copying content from Bring! (or any proprietary list app) is prohibited**: no names, category structures,
icons, illustrations, translations or brand assets. Everything must be original work.

## Schema

- `categories[]`: `key` (stable, kebab-case), `label.{en,nl}`, `order` (default order), `iconKey`.
- `units[]`: `key` (`piece`, `g`, `kg`, `ml`, `l`, `pack`, `bunch`, `bottle`, `can`, `jar`, ...), `singular`/`plural` `{en,nl}`, `aliases.{en,nl}` (e.g. "stuks", "kilo").
- `items[]`: `id` (stable), `name.{en,nl}`, `aliases.{en,nl}`, `categoryKey`, `iconKey`, optional `defaultUnitKey`.
- `icons`: map of `iconKey` to sanitised SVG (viewBox `0 0 48 48`, `currentColor` outline, fixed palette).

Keys and ids are language-neutral and never renamed or reused once released; only labels and aliases change.
Data lives in `packages/catalog/src/data/`.

## Bundle and caching

`npm run build -w packages/catalog` validates everything and writes to `packages/catalog/dist/`:

- `catalog.v<semver>.<hash12>.json`: the full bundle (items sorted by id, canonical content, sha256 `hash` field).
- `catalog.manifest.json`: `{ version, hash, file, items }`.

The output is deterministic: the same sources always give the same bytes, so diffs and content-addressed
caching work. Clients compare `hash` (or the file name) to decide whether to refresh their cache, and can
`verifyBundle()` after loading. In TypeScript: `CATALOG_VERSION`, `CATALOG_HASH`, `buildBundle()`.

## Helpers

- `normalizeText(s)`: lowercase, strip diacritics/punctuation.
- `createSearchIndex(catalog)` + `searchCatalog(index, query, { lang, limit })`: prefix and typo-tolerant
  (Damerau-Levenshtein) ranking over names and aliases in both languages. `matchCatalogItem` returns an item only for confident matches.
- `parseQuickAdd(text)`: `{ quantity, quantityDecimal, unit, name, originalText }` for input such as `2 kg apples`,
  `6 x eieren`, `1,5 l melk`, `appels 2kg`, `3 stuks brood`, `½ kg`. Ambiguous input falls back to a plain custom
  item name with no quantity. `quantityDecimal` is an exact decimal string for storage.

## Contributing

1. Edit `src/data/*.ts` (add items to `items.ts`; add new icon markup to `icons.ts`). Use a new stable kebab-case id; never rename an existing one.
2. Provide both English and Dutch names and sensible aliases (plurals, spelling variants, common brands as generic terms are not needed).
3. Draw icons by hand: 48x48 viewBox, 2px round `currentColor` outline, fills only from `PALETTE`. No `<script>`, `on*` handlers, `href`/`xlink`, `url()`, `style` or `foreignObject`.
4. Bump `CATALOG_VERSION` in `src/bundle.ts` (patch/minor).
5. Run `npm test -w packages/catalog` (validation: duplicate ids, missing translations/icons/categories, unsafe SVG, provenance) and `npm run check`.
6. Open a pull request. Checklist: original work (no Bring!/third-party content), Dutch reviewed by a fluent speaker where possible, provenance table updated for any third-party asset (none expected).
7. A maintainer reviews data and artwork; changes are merged only with green CI.
