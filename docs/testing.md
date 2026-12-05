# Testing

`npm run check` runs generation checks, formatting, lint, typecheck, unit and
integration tests and the builds. Backend integration tests need
`TEST_DATABASE_URL` (they skip without it).

## Browser end-to-end tests (Playwright)

The e2e suite in `e2e/` drives real Chromium "devices" against the real
backend serving the production web build (service worker included). It is not
part of `npm run check` because it needs a browser and a database.

```sh
npx playwright install chromium        # once
createdb ot_pwa                        # any empty PostgreSQL database
E2E_DATABASE_URL=postgresql://user:pass@localhost:5432/ot_pwa npm run e2e
```

- `npm run e2e` builds `web` and `backend`, then runs Playwright. Without
  `E2E_DATABASE_URL` it drops and recreates a local database named `ot_pwa`
  (needs `PGPASSWORD`/the PostgreSQL client tools). With `E2E_DATABASE_URL` set
  you must hand it a **fresh, empty** database each run: the first test uses the
  first-run setup flow. `E2E_PORT` changes the backend port (default 3457).
- Each device sits behind a small reverse proxy (`e2e/tests/proxy.ts`) that can
  cut all traffic (offline) or only WebSockets, so the tests exercise real
  connection loss rather than browser emulation.
- `offline.spec.ts`: offline use, reload, replay exactly once, two devices.
- `convergence.spec.ts` (issue #17): concurrent offline edits of one item,
  deletion versus edit, quantity surviving check races, a role downgraded to
  viewer while offline (the rejection is shown with Try again / Dismiss), and a
  WebSocket outage with working REST. Convergence is asserted by comparing every
  device's IndexedDB replica with a fresh `GET /api/v1/sync/snapshot`.
- Set `E2E_SCREENSHOT_DIR` to also write screenshots; failures keep traces in
  `e2e/test-results/`.
