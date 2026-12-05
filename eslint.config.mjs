import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/coverage/**",
      "**/node_modules/**",
      ".claude/**",
      "packages/api-client/src/generated/**",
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
