/** Build script: writes dist/catalog.v<version>.<hash>.json and dist/catalog.manifest.json. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildBundle, bundleFileName } from "./bundle.js";
import { icons } from "./data/icons.js";
import { catalog } from "./bundle.js";
import { validateCatalog } from "./validate.js";

const errors = validateCatalog(catalog, icons);
if (errors.length > 0) {
  console.error(
    `Catalog validation failed:\n${errors.map((e) => `  - ${e}`).join("\n")}`,
  );
  process.exit(1);
}

const bundle = buildBundle();
const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
mkdirSync(outDir, { recursive: true });
const fileName = bundleFileName(bundle);
writeFileSync(join(outDir, fileName), `${JSON.stringify(bundle, null, 2)}\n`);
writeFileSync(
  join(outDir, "catalog.manifest.json"),
  `${JSON.stringify({ version: bundle.version, hash: bundle.hash, file: fileName, items: bundle.items.length }, null, 2)}\n`,
);
console.log(
  `Wrote ${fileName} (${bundle.items.length} items, hash ${bundle.hash})`,
);
