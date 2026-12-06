# Contributing to OpenTrolley

## Prerequisites

- Node.js `^20.19.0 || ^22.13.0 || >=24.0.0`, the range supported by ESLint 10 (CI validates Node 24 only)
- npm (bundled with Node.js)
- Docker with Compose v2, for the development and test PostgreSQL databases

## Getting started

```sh
npm ci
npm run check
```

`npm run check` needs no staging or git state.

## Commands

| Command                                       | Purpose                                                      |
| --------------------------------------------- | ------------------------------------------------------------ |
| `npm run check`                               | All gates: generation, format, lint, typecheck, tests, build |
| `npm run generate`                            | Regenerate the OpenAPI TypeScript types                      |
| `npm run generate:check`                      | Fail if the checked-in generated schema is missing or stale  |
| `npm run format` / `npm run format:check`     | Format files with Prettier, or verify formatting             |
| `npm run lint`                                | ESLint across the repository                                 |
| `npm run typecheck`                           | TypeScript checks for every workspace                        |
| `npm test`                                    | Vitest unit tests for every workspace                        |
| `npm run build`                               | Build every workspace                                        |
| `npm run db:dev:up` / `npm run db:dev:down`   | Start or stop the development PostgreSQL (port 5432)         |
| `npm run db:dev:reset`                        | Stop the development database and delete its data            |
| `npm run db:test:up` / `npm run db:test:down` | Start or stop the isolated test PostgreSQL (port 5433)       |
| `npm run db:test:reset`                       | Stop the test database and delete its data                   |

The dev database uses `docker-compose.dev.yml`. Backend integration tests need `TEST_DATABASE_URL` (see README).

## API contract and generated client

The REST contract is `packages/api-client/openapi/openapi.yaml`. After changing it:

1. Run `npm run generate`.
2. Commit the updated `packages/api-client/src/generated/schema.ts` together with the contract.

`npm run generate:check` (run by `npm run check` and CI) regenerates the schema into a temporary directory and compares it byte-for-byte with `packages/api-client/src/generated/schema.ts`. It fails if the checked-in file is missing or stale, and it never rewrites the checked-in file or needs git staging.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`.

- Common types: `feat`, `fix`, `docs`, `refactor`, `test`, `build`, `ci`, `chore`, `perf`.
- Use a workspace name as the optional scope, for example `fix(api-client): ...`.
- Mark breaking changes with `!` after the type or a `BREAKING CHANGE:` footer.
- Keep each commit focused on one logical change, and make sure `npm run check` passes before pushing.

## Pull requests, docs and releases

- Follow [AGENTS.md](AGENTS.md); it is the single source of contributor and agent rules, including the table of which docs a change must update. A `feat` PR without matching docs fails the `docs-required` check (override: `docs-not-needed` label or a `Docs-not-needed: <reason>` line).
- Changing a database model needs a committed Prisma migration. CI upgrades a database from the previous release to verify it.
- Releases are automated by release-please from commit messages; see [the releasing guide](https://timvanonckelen.github.io/OpenTrolley/developers/releasing).
- Pin GitHub Actions to full commit SHAs (`scripts/check-actions-pinned.sh`).
