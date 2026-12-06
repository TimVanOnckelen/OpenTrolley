# AGENTS.md

Single source of rules for AI agents and human contributors working on OpenTrolley. `CLAUDE.md` only imports this file. Product intent lives in [docs/SPEC.md](docs/SPEC.md) and [docs/BACKLOG.md](docs/BACKLOG.md); AI-specific guidance in [AI-GUIDELINES.md](AI-GUIDELINES.md); human contributor flow in [CONTRIBUTING.md](CONTRIBUTING.md).

OpenTrolley is a private, self-hosted collaborative household shopping list: Docker Compose server (API + PWA + admin) with PostgreSQL, a web PWA and iOS/Android apps. No tracking, analytics or phone-home. No Bring! branding, assets or catalog content.

## Commands

Node `^20.19 || ^22.13 || >=24`, npm workspaces, ESM, TypeScript strict. Run from the repo root.

| Command                                                                       | Purpose                                                                                             |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `npm ci`                                                                      | Install all workspaces                                                                              |
| `npm run check`                                                               | Every gate: generate:check, format:check, lint, typecheck, test, build                              |
| `npm run generate` / `generate:check`                                         | Regenerate / verify the typed schema from the OpenAPI contract                                      |
| `npm run docs:build` / `docs:start` / `docs:env`                              | Build or serve the documentation site; regenerate the env var reference after changing `config.ts`  |
| `npm run format`                                                              | Fix Prettier formatting                                                                             |
| `npm run db:dev:up` / `db:test:up`                                            | Dev (5432) / isolated test (5433) PostgreSQL via Docker                                             |
| `npm run e2e -w @opentrolley/e2e`                                             | Playwright against the built backend + PWA (needs PostgreSQL and `npx playwright install chromium`) |
| `scripts/test-migrations.sh`                                                  | Upgrade a database from the previous release's migrations, drift check, backup round-trip           |
| `docker compose -f docker-compose.yml -f docker-compose.build.yml up --build` | Build and run the production stack from source                                                      |

Backend integration tests need `TEST_DATABASE_URL` (they skip cleanly without it). `npm run check` must pass before every PR.

## Architecture as-built

| Path                                           | What                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/`                                     | Fastify 5 + Prisma (PostgreSQL) + zod. `src/app.ts` is the `buildApp` factory used by tests, `src/server.ts` the entry, `src/boot.ts` the downgrade guard, `src/migrate.ts` runs `prisma migrate deploy` at start, `src/cli.ts` is the operator backup/restore CLI. Domains in `src/modules/<domain>/{routes,service}.ts`. |
| `backend/prisma/`                              | `schema.prisma` and committed SQL migrations (`prisma migrate dev --name ...`)                                                                                                                                                                                                                                             |
| `backend/admin/`                               | Admin UI (React + Vite), served at `/admin`                                                                                                                                                                                                                                                                                |
| `web/`                                         | Web PWA (React 19, Vite, React Router, service worker, IndexedDB replica)                                                                                                                                                                                                                                                  |
| `mobile/`                                      | Expo (React Native) app using expo-router; native deps are Expo-managed                                                                                                                                                                                                                                                    |
| `packages/api-client`                          | OpenAPI contract (`openapi/openapi.yaml`), generated schema, typed client                                                                                                                                                                                                                                                  |
| `packages/{design-tokens,ui,catalog,sync}`     | Design tokens, web UI primitives, versioned EN/NL catalog, sync protocol/outbox/rank                                                                                                                                                                                                                                       |
| `e2e/`                                         | Playwright end-to-end tests                                                                                                                                                                                                                                                                                                |
| `docs/`, `website/`                            | `docs/` holds SPEC.md, BACKLOG.md and docs tooling (env reference generator); `website/` is the Docusaurus site (user, administrator and developer guides). Build: `npm run docs:build` (not part of `check`).                                                                                                             |
| `Dockerfile`, `docker-compose*.yml`, `deploy/` | Production image, Compose stacks and overlays (Caddy, tunnel)                                                                                                                                                                                                                                                              |

API prefix `/api/v1`. Errors are `{ "error": { "code", "message", "details"? } }`. Health: `/healthz` (liveness), `/readyz` (readiness, checks the database).

## Conventions and gotchas

- **Conventional Commits** (`feat`, `fix`, `docs`, `refactor`, `test`, `build`, `ci`, `chore`, `perf`; optional workspace scope). Mark breaking changes with `!` or a `BREAKING CHANGE:` footer: release-please builds the changelog, version bump and upgrade warnings from them.
- **The OpenAPI contract is the source of truth.** Every endpoint must be in `packages/api-client/openapi/openapi.yaml`; run `npm run generate` and commit the generated schema. CI runs oasdiff against the base branch and fails on unmarked breaking changes.
- **Migrations are append-only.** Never edit an applied migration; add a new one. CI upgrades a database from the previous release's migrations and fails on schema drift. The server refuses to start on a database migrated by a newer version (downgrade guard); rollback means restoring a backup (`website/docs/admin/operations.md`).
- **Authorization is checked on every mutation** and covered by a role-boundary test (owner, member, viewer).
- **No `err.message` leaks** to clients; use the error envelope with a stable `code`.
- **Strings:** every UI string exists in English and Dutch. No hardcoded UI text.
- **Mobile deps:** add with `npx expo install`; never bump native packages by hand (Renovate ignores `mobile/`). CI verifies the Metro bundle (`npx expo export`).
- **Offline/sync:** conflict rules live in `packages/sync` and are shared by server and clients; keep tests deterministic.
- **Secrets** (store, signing, Expo, GHCR) live only in GitHub secrets, never in the repo.
- **GitHub Actions are pinned to full commit SHAs** with a `# vX.Y.Z` comment (CI checks this; Renovate updates them). Events from `GITHUB_TOKEN`-created releases do not trigger workflows, so release steps chain via `workflow_call`.
- Keep shell scripts ShellCheck-clean (`scripts/`, `deploy/`).

## Documentation

Documentation is mandatory for every `feat` in the same PR. CI's `docs-required` job maps changed code to the docs below (rules in `.github/docs-required.tsv`) and fails a `feat` PR that changed code without touching the matching doc. Override with the `docs-not-needed` label or a `Docs-not-needed: <reason>` line in the PR description or a commit, only when there is nothing user-, admin- or developer-visible to document. Fixes and refactors need docs only when they change documented behavior.

| Change                                                                                            | Doc to update                                                                          |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| REST endpoint, request/response field, auth, error or pagination convention                       | `packages/api-client/openapi/openapi.yaml` (then `npm run generate`)                   |
| Sync protocol, WebSocket messages, conflict rules (`packages/sync`, `modules/sync`, `modules/ws`) | `website/developers/sync-protocol.md`                                                  |
| Backup/export format, restore behavior (`modules/backup`)                                         | `website/developers/backup-format.md` and `website/docs/admin/operations.md`           |
| Database schema or migrations (`backend/prisma`)                                                  | `website/docs/admin/operations.md` (upgrades, rollback, backups)                       |
| Env var, config, Docker image, Compose service or overlay, deploy step                            | `website/docs/admin/deployment.md`                                                     |
| Push, notification channels or preferences                                                        | `website/docs/admin/notifications.md`                                                  |
| Metrics, logging, health, retention, jobs, admin operations                                       | `website/docs/admin/operations.md`                                                     |
| Mobile app behavior, server switching, EAS or store configuration                                 | `website/developers/mobile.md`                                                         |
| Catalog content, licensing or format                                                              | `website/developers/catalog.md`                                                        |
| Test tooling, e2e, CI gates                                                                       | `website/developers/testing.md`                                                        |
| Release process, workflows, secrets, device matrix                                                | `website/developers/releasing.md`                                                      |
| Design tokens, shared UI, visual language                                                         | `website/developers/design-style-guide.md`                                             |
| Contribution rules or PR process                                                                  | `CONTRIBUTING.md` and this file                                                        |
| Security-relevant change (auth, secrets, permissions)                                             | `SECURITY.md`, `website/docs/admin/security.md` and `website/docs/admin/deployment.md` |

## Release and deploy

- `release-please` (manifest mode, draft releases, `bump-minor-pre-major`) maintains the release PR, `CHANGELOG.md` and the single monorepo version in every workspace `package.json` and the mobile app config. On release it chains `docker-publish.yml` (multi-arch GHCR image), `mobile-build.yml` (EAS, needs `EXPO_TOKEN`), attaches version-pinned Compose files, then publishes the draft. A failed step leaves the release a draft. Details: `website/developers/releasing.md`.
- `main` also publishes a rolling `dev` image. Production should pin `OPENTROLLEY_VERSION` to a release, not `latest`.
- `docker-compose.yml` is the end-user stack (pulls `ghcr.io/timvanonckelen/opentrolley:${OPENTROLLEY_VERSION:-latest}`); `docker-compose.build.yml` adds `build:` for source builds and local testing of the production image; `deploy/docker-compose.{caddy,tunnel}.yml` are overlays used as `-f docker-compose.yml -f deploy/docker-compose.<x>.yml`.
