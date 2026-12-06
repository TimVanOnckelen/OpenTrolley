# Catalog provenance and licensing

This file documents where every part of `@opentrolley/catalog` comes from.
Automated tests (`npm test -w packages/catalog`) fail if it is missing or stops stating the licenses below.

## Licenses

| Part                                                                                      | License                                                 |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Catalog data (`src/data/{categories,units,items}.ts`): keys, names, aliases, translations | **CC0 1.0** (public domain dedication)                  |
| Artwork (`src/data/icons.ts`, all SVG icons)                                              | **CC-BY-4.0** (attribution: "OpenTrolley contributors") |
| Code (search, parser, validation, build scripts)                                          | MIT (repository license)                                |

## Origin

- **Data**: written from scratch by OpenTrolley contributors from general knowledge of common English and Dutch
  grocery vocabulary. Words for everyday foods are not copyrightable; the selection, structure, grouping and
  stable keys are original to this project and dedicated to the public domain.
- **Artwork**: every icon is hand-written SVG markup authored for OpenTrolley (generated in this repository by
  contributors/Claude). Icons use a shared flat style (48x48 viewBox, 2px `currentColor` outline, fills from a
  fixed palette defined in `src/data/icons.ts`). No external files, fonts, stock images, traced bitmaps or
  third-party icon sets were used or imported.
- **No machine-translated bulk imports** and no scraping of third-party catalogs.

## Prohibition on copied Bring! content

Content from **Bring!** (Bring! Labs AG) or any other proprietary shopping-list product **must not** be added:
no item names/lists taken from its catalog, no category structure copied from it, no icons, illustrations,
traces, screenshots, colour schemes or brand assets, and no translations lifted from it. Contributors must write
their own entries and drawings. Reviewers reject and revert anything suspected of being copied, and the
contributor must confirm originality in the pull request checklist (see `website/developers/catalog.md`).

## Third-party material

None. Adding any third-party asset requires a row below with source URL, author, license (compatible with
CC-BY-4.0 or CC0), and a reviewer sign-off; otherwise CI review must reject it.

| Asset  | Source | Author | License | Reviewer |
| ------ | ------ | ------ | ------- | -------- |
| _none_ |        |        |         |          |

## Version history

Catalog content versions follow semver (`CATALOG_VERSION` in `src/bundle.ts`): patch = alias/typo fixes,
minor = new items/categories/icons, major = removed or renamed stable keys (should never happen).
