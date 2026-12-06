// Publishes the OpenAPI contract next to the docs so each site build (and therefore each
// release) serves the exact contract it was built from. Run automatically before start/build.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, "../../packages/api-client/openapi/openapi.yaml");
const target = resolve(here, "../static/openapi/openapi.yaml");

mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
console.log("Copied OpenAPI contract to static/openapi/openapi.yaml");
