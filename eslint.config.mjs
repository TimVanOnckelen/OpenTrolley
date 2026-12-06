import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "web/public/**",
      "**/dist/**",
      "website/build/**",
      "website/.docusaurus/**",
      "**/coverage/**",
      "**/node_modules/**",
      ".claude/**",
      "packages/api-client/src/generated/**",
      "mobile/.expo/**",
      "packages/design-tokens/css/**",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["**/*.mjs"],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // Playwright page.evaluate callbacks run in the browser.
    files: ["e2e/perf/web-vitals.mjs"],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    // Expo/Metro tooling config files are CommonJS by convention.
    files: ["mobile/*.config.js"],
    languageOptions: {
      globals: globals.node,
      sourceType: "commonjs",
    },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    // Browser React code (TSX is parsed by typescript-eslint; JSX needs no extra parser option).
    files: [
      "web/**/*.{ts,tsx}",
      "backend/admin/**/*.{ts,tsx}",
      "packages/ui/**/*.{ts,tsx}",
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
);
