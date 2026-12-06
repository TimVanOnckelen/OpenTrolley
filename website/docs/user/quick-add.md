---
title: Quick add syntax
description: Type quantities, units and names naturally in English or Dutch.
---

# Quick add syntax

The quick add field understands ordinary text. It pulls out a **quantity**, an optional **unit** and the **item name**, and always keeps
exactly what you typed so nothing is lost. When the text is ambiguous, it simply becomes a plain item with that name; it never blocks you.

## Examples

| You type            | Quantity | Unit   | Name     |
| ------------------- | -------- | ------ | -------- |
| `2 kg apples`       | 2        | kg     | apples   |
| `2 kg appels`       | 2        | kg     | appels   |
| `6 x eieren`        | 6        |        | eieren   |
| `6x eggs`           | 6        |        | eggs     |
| `1,5 l melk`        | 1.5      | l      | melk     |
| `1.5l milk`         | 1.5      | l      | milk     |
| `500 gram gehakt`   | 500      | g      | gehakt   |
| `500g gehakt`       | 500      | g      | gehakt   |
| `melk 1,5 l`        | 1.5      | l      | melk     |
| `appels 2kg`        | 2        | kg     | appels   |
| `eieren x6`         | 6        |        | eieren   |
| `3 stuks brood`     | 3        | piece  | brood    |
| `3 pcs bread`       | 3        | piece  | bread    |
| `1/2 kilo tomaten`  | 0.5      | kg     | tomaten  |
| `1 1/2 kg potatoes` | 1.5      | kg     | potatoes |
| `½ kg kaas`         | 0.5      | kg     | kaas     |
| `2 flessen water`   | 2        | bottle | water    |
| `4 blikjes tomaten` | 4        | can    | tomaten  |
| `3 el olie`         | 3        | tbsp   | olie     |
| `2 kg of apples`    | 2        | kg     | apples   |
| `melk`              |          |        | melk     |

## Rules of thumb

- **Quantity** can come first (`2 kg appels`) or last (`appels 2kg`). Both decimal separators work: `1,5` and `1.5`. Fractions (`1/2`, `½`, `1 1/2`) work too.
- **Multipliers**: `6 x eieren`, `6x eieren`, `6 × eggs` and `eieren x6` mean a count of 6 with no unit.
- **Units** include `kg`/`kilo`, `g`/`gram`, `l`, `ml`, pieces (`stuks`, `pcs`), packs, bottles (`fles`), cans (`blik`) and spoons (`el`). English and Dutch names and
  abbreviations are both recognised. A word that only looks like a unit is kept as part of the name (`2 flessen` is two "flessen").
- **Filler words** such as "of" and "van de" after a unit are dropped (`2 kilo van de appels` is 2 kg appels).
- Things that merely start with a number stay intact: `7up`, `3d printer` and `Omega 3` are items, not quantities.
- Nonsense (`0 appels`, `1/0 kg kaas`, absurdly large numbers) falls back to a normal item.
- You can always correct quantity, unit and name afterwards by editing the item.

## Suggestions

As you type, suggestions combine the built-in catalog (English and Dutch names and aliases), your household's
[favorites and recents](./favorites-and-recents.md). Matching tolerates small typos. Suggestions work offline because the catalog is stored on your device.
Tap a suggestion to add it in one step, then adjust the quantity if needed.

Bulk paste, voice input and barcode scanning are not part of this release.
