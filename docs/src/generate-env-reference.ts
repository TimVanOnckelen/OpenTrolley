/**
 * CLI: regenerates the environment variable tables in website/docs/admin/environment.md.
 * Run through `npm run docs:env` from the repository root (it builds this workspace first).
 * The tables are formatted by `prettier --write` afterwards (done by the npm script).
 */
import { readFileSync, writeFileSync } from "node:fs";

import { envPagePath, injectEnvTables } from "./env-reference.js";

const file = envPagePath();
writeFileSync(file, injectEnvTables(readFileSync(file, "utf8")));
console.log(`Updated ${file}`);
