import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

// Workspace packages are consumed from source so no pre-build step is needed.
const pkg = (path: string) =>
  fileURLToPath(new URL(`../packages/${path}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@opentrolley/api-client": pkg("api-client/src/index.ts"),
      "@opentrolley/catalog": pkg("catalog/src/index.ts"),
      "@opentrolley/sync": pkg("sync/src/index.ts"),
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      manifest: {
        name: "OpenTrolley",
        short_name: "OpenTrolley",
        description:
          "Private, self-hosted collaborative household shopping lists.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#f6f8f4",
        theme_color: "#0b6b4f",
        icons: [
          {
            src: "icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
          {
            src: "icon-maskable.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // Cache the app shell (precache) and fall back to it for client-side routes,
        // but never serve the shell for API or admin requests.
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/admin(\/|$)/,
          /^\/healthz/,
          /^\/readyz/,
        ],
        globPatterns: ["**/*.{js,css,html,svg,webmanifest}"],
      },
    }),
  ],
  server: {
    proxy: {
      "/api": "http://localhost:3000",
    },
  },
  build: {
    outDir: "dist",
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
  },
});
