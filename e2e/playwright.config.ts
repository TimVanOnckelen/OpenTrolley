import { defineConfig } from "@playwright/test";

/**
 * Browser E2E against the real backend serving the production web build
 * (service worker included). Not part of `npm run check`; run `npm run e2e`.
 *
 * Needs a PostgreSQL database that has no household yet. By default it is
 * (re)created as `ot_pwa` on localhost; override with E2E_DATABASE_URL.
 */
const PORT = Number(process.env.E2E_PORT ?? 3457);
export const BASE_URL = `http://127.0.0.1:${PORT}`;
const DATABASE_URL =
  process.env.E2E_DATABASE_URL ??
  "postgresql://opentrolley:opentrolley@localhost:5432/ot_pwa";

export default defineConfig({
  testDir: "tests",
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    serviceWorkers: "allow",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node ../backend/dist/server.js",
    url: `${BASE_URL}/healthz`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      NODE_ENV: "development",
      HOST: "127.0.0.1",
      PORT: String(PORT),
      DATABASE_URL,
      LOG_LEVEL: "warn",
      DATA_DIR: ".e2e-data",
      JOBS_ENABLED: "false",
      LOGIN_RATE_LIMIT_MAX: "1000",
    },
  },
});
