---
title: Local development
description: Set up Node, PostgreSQL and run the apps and checks locally.
---

# Local development

## Prerequisites

- Node.js `^20.19.0 || ^22.13.0 || >=24.0.0` and npm
- Docker with Compose v2 (for PostgreSQL; no local database installation is needed)
- For mobile work: an Expo development build on a device or emulator (see [Mobile app](./mobile.md))

## Setup and the main gate

```sh
git clone https://github.com/TimVanOnckelen/OpenTrolley.git
cd OpenTrolley
npm ci
npm run check
```

`npm run check` runs generated-client consistency, formatting, lint, typecheck, unit tests and builds for all workspaces. It must pass before every pull request.

## Databases

```sh
npm run db:dev:up     # development PostgreSQL on localhost:5432
npm run db:test:up    # isolated test PostgreSQL on localhost:5433
npm run db:dev:down   # stop, keep data (use db:*:reset to delete the volume)
```

Backend integration tests run against real PostgreSQL and skip cleanly without `TEST_DATABASE_URL`:

```sh
TEST_DATABASE_URL=postgresql://opentrolley:opentrolley@localhost:5433/opentrolley_test npm test -w @opentrolley/backend
```

Copy `.env.example` to `.env` for local values. Never reuse the development credentials anywhere else.

## Running the stack from source

```sh
docker compose -f docker-compose.yml -f docker-compose.build.yml up --build   # app + PostgreSQL on http://127.0.0.1:3000
```

Individual workspaces have `dev`/`start` scripts (see each `package.json`), for example `npm run dev -w @opentrolley/web`.

## Changing the API

The OpenAPI contract is the source of truth: edit `packages/api-client/openapi/openapi.yaml`, run `npm run generate` and commit the regenerated schema.
See [API contract](./api.md).

## Working on the documentation

```sh
cd website
npm ci
npm start          # live-reloading site at http://localhost:3000/OpenTrolley/
npm run build      # production build; broken links fail the build
```

From the repository root, `npm run docs:build` installs and builds the site, `npm run docs:start` serves it, and `npm run docs:env` regenerates the
[environment variable reference](/admin/environment) after you change `backend/src/config.ts`.
The site is not part of the root npm workspaces, so `npm ci` and `npm run check` stay fast; CI builds it in a separate job.
