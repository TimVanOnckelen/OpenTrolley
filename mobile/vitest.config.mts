import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@opentrolley/api-client": fileURLToPath(
        new URL("../packages/api-client/src/index.ts", import.meta.url),
      ),
      "@opentrolley/catalog": fileURLToPath(
        new URL("../packages/catalog/src/index.ts", import.meta.url),
      ),
      "@opentrolley/sync": fileURLToPath(
        new URL("../packages/sync/src/index.ts", import.meta.url),
      ),
    },
  },
  test: { include: ["src/**/*.test.ts"] },
});
