// Generates css/tokens.css from the TypeScript token source (compiled to dist first).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { tokensCss } from "../dist/index.js";

const target = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../css/tokens.css",
);
const next = tokensCss();

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {
    // missing file counts as stale
  }
  if (current !== next) {
    console.error(
      "css/tokens.css is stale. Run `npm run generate -w @opentrolley/design-tokens`.",
    );
    process.exit(1);
  }
} else {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, next);
}
