import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The backend serves the built files from /admin/ in production (backend/admin/dist).
export default defineConfig({
  base: "/admin/",
  plugins: [react()],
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
