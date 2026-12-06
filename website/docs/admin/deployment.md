---
title: Stack reference
description: How the OpenTrolley container stack, volumes, health checks and migrations work.
---

# Stack reference

OpenTrolley ships as one container image (API, web PWA and `/admin`) plus PostgreSQL. This page describes how the stack behaves;
the step-by-step install is in [Install with Docker Compose](./installation.md) and every setting is in the
[Environment variable reference](./environment.md).

## Data and volumes

- `db-data` holds PostgreSQL, `app-data` holds generated application secrets.
- Both are named volumes. `docker compose down` and container recreation keep them; only an
  explicit `docker compose down --volumes` deletes data. Nothing in the stack removes volumes
  automatically.
- See [operations.md](./operations.md) for backups, restore drills, monitoring and upgrades.
- Back up the database with `docker compose exec db pg_dump -U opentrolley opentrolley > backup.sql`
  and keep `app-data` (or set `SESSION_SECRET` explicitly) so sessions survive a restore.

## Health, migrations and shutdown

- `GET /healthz` is liveness (process is up). `GET /readyz` is readiness and returns `503` when
  the database cannot be reached. Both are used by the container health checks.
- On start the app runs `prisma migrate deploy` (only applies pending migrations, never resets).
  Set `RUN_MIGRATIONS=false` if you run `npm run db:migrate:deploy -w @opentrolley/backend`
  yourself. A failed migration stops the container instead of serving traffic.
- On `SIGTERM`/`SIGINT` the server stops accepting connections, drains in-flight requests,
  closes the database pool and exits (forced after `SHUTDOWN_TIMEOUT_MS`). `tini` is the container
  init so signals reach Node.

## Authentication notes

- Web clients receive an `HttpOnly`, `SameSite=Lax` session cookie (`__Host-ot_session` over
  HTTPS) and must send the `X-CSRF-Token` header (returned by setup/login and
  `GET /api/v1/auth/session`) on mutating requests.
- Mobile clients use bearer access tokens and rotating refresh tokens; store the refresh token only
  in platform secure storage (Keychain/Keystore). Reusing an already-rotated refresh token revokes
  the session.
- Only SHA-256 hashes of session and refresh tokens are stored in the database; passwords use
  Argon2id.
