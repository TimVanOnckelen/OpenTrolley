# OpenTrolley

OpenTrolley is a private, self-hosted alternative to Bring! for collaborative household shopping lists. It is designed for fast item entry, pleasant shared shopping, reliable offline editing, and full control over your data.

> **Status:** early foundation development. The monorepo, development quality gates, and API contract scaffolding are in place. Product features are not implemented yet.

## Product direction

- One private household per server, with multiple named shopping lists
- Installable web app plus official iOS and Android apps
- Fast catalog-backed entry with English and Dutch support
- Real-time collaboration and full offline item editing
- Categories, custom ordering, favorites, recents, and a focused shopping mode
- Local passwords and optional OIDC, with admin-controlled invitations
- Web Push and native push through Expo Push Service
- Versioned full JSON backup and restore
- Docker Compose deployment with PostgreSQL
- No ads, tracking, analytics, or phone-home behavior

Pantry inventory and barcode scanning with Open Food Facts are planned after the first public release. Recipes and meal planning are intentionally outside the current product direction.

## Planning documents

- [Product and technical specification](docs/SPEC.md)
- [Implementation backlog and milestones](docs/BACKLOG.md)

## Documentation

The documentation site (user guide, administrator guide and developer guide) lives in [`website/`](website/) and is built with Docusaurus. Its sources are Markdown files in `website/docs` (user and administrator guides) and `website/developers`.

```sh
npm run docs:start   # install the site dependencies and serve it at http://localhost:3000/OpenTrolley/
npm run docs:build   # production build; broken links fail the build
npm run docs:env     # regenerate the environment variable reference after changing backend/src/config.ts
```

The site is deliberately not an npm workspace, so `npm ci` and `npm run check` stay fast; a separate `Docs` CI job builds it and deploys it to GitHub Pages from `main`.

## Technology direction

The project follows the broad architecture of [Famlin](https://github.com/TimVanOnckelen/famlin): Fastify, Prisma, PostgreSQL, React, Vite, Expo/React Native, a shared typed API client, and Docker Compose.

## Development

### Prerequisites

- Node.js `^20.19.0 || ^22.13.0 || >=24.0.0`, the range supported by ESLint 10 (CI validates Node 24 only)
- npm (bundled with Node.js)
- Docker with Compose v2 for PostgreSQL; no local database installation is needed

### Setup and checks

```sh
npm ci
npm run check
```

`npm run check` runs every gate: generated-client consistency, format check, lint, typecheck, unit tests, and builds for all workspaces. It needs no staging or git state. The workspaces are placeholders for now.

### API client generation

The REST contract lives in `packages/api-client/openapi/openapi.yaml`. After changing it, run `npm run generate` and commit the regenerated `packages/api-client/src/generated/schema.ts` with the contract. `npm run generate:check` regenerates the schema into a temporary location and fails if the checked-in file is missing or differs from that output. It never rewrites the checked-in file.

### PostgreSQL

```sh
npm run db:dev:up     # development database on localhost:5432
npm run db:dev:down   # stop it, keeping data
npm run db:test:up    # isolated test database on localhost:5433
npm run db:test:down  # stop it, keeping data
```

Use `npm run db:dev:reset` or `npm run db:test:reset` to also delete the database volume.

The development database lives in `docker-compose.dev.yml`; the root `docker-compose.yml` is the production stack.

Backend integration tests run against real PostgreSQL and are skipped when `TEST_DATABASE_URL` is unset:

```sh
TEST_DATABASE_URL=postgresql://opentrolley:opentrolley@localhost:5433/opentrolley_test npm test -w @opentrolley/backend
```

### Run the production stack

```sh
docker compose up -d   # pulls the published image; app + PostgreSQL on http://127.0.0.1:3000
# build from source instead:
# docker compose -f docker-compose.yml -f docker-compose.build.yml up --build
```

See [website/docs/admin/deployment.md](website/docs/admin/deployment.md) for configuration, HTTPS/Caddy and trusted-proxy guidance.

See [CONTRIBUTING.md](CONTRIBUTING.md) for commit conventions and the full command list.

## License

OpenTrolley is intended to be released under the [MIT License](LICENSE). Catalog data and artwork must have documented, redistribution-compatible licenses and must not copy Bring! assets.
