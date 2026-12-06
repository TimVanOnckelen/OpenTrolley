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
- `a11y.spec.ts` (issue #26): axe scans of every web and admin route in light and dark, reflow at
  320 px, reduced motion and a keyboard-only walkthrough of the core flow. Needs a fresh database.
  Details and the manual VoiceOver/TalkBack checklist: [accessibility.md](accessibility.md).
- Set `E2E_SCREENSHOT_DIR` to also write screenshots; failures keep traces in
  `e2e/test-results/`.

## Performance (release build)

`npm run perf` seeds a large household and checks API p95 latency, web metrics and bundle budgets
against the built backend and PWA. It is not part of `npm run check` (needs PostgreSQL and
Chromium). Budgets and results: [performance.md](performance.md).

## Continuous integration

`.github/workflows/ci.yml` runs path-filtered jobs on every pull request and push to `main`
(a final `CI success` job aggregates them for branch protection):

- `checks`: generate:check, format, lint, typecheck, unit tests, build, ShellCheck and the
  pinned-actions check.
- `backend`: PostgreSQL service, `prisma migrate deploy` on a fresh database, then the integration
  tests.
- `migrations`: `scripts/test-migrations.sh` applies the previous release's migrations (latest `v*`
  tag, else the base branch), upgrades with the current ones, asserts the upgraded schema equals a
  fresh install and `schema.prisma` (no drift), and round-trips a backup through export and
  restore. Run it locally with `MIGRATION_TEST_PG_URL=postgresql://user:pass@localhost:5432`.
- `e2e`: Playwright against the built backend and PWA with a fresh PostgreSQL database.
- `mobile`: `npx expo export` for Android and iOS (Metro bundle verification) and
  `npx expo install --check`.
- `docker`: image build on amd64 and arm64 runners, native module smoke test, then the real
  `docker-compose.yml` is started with the built image, smoke-tested and recreated to verify
  persistence.
- `docs-required`: a PR with a `feat` commit or title that changes code must change the matching
  docs (rules in `.github/docs-required.tsv`, mirrored in the AGENTS.md table). Override with the
  `docs-not-needed` label or a `Docs-not-needed: <reason>` line.
- `api-breaking-changes`: oasdiff of the OpenAPI contract against the base branch; breaking changes
  need a `!`/`BREAKING CHANGE:` marker.
- `dependency-review`: known vulnerabilities and license allow list for added dependencies.
