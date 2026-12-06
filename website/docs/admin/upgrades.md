---
title: Upgrades and downgrades
description: How to upgrade safely and what the downgrade policy is.
---

# Upgrades and downgrades

- Pin a released version with `OPENTROLLEY_VERSION` (for example `0.3.1`), not the moving `latest` tag.
- **Before** upgrading: take a `pg_dump` and a JSON backup.
- Upgrade: change the tag, `docker compose pull && docker compose up -d`. On start the app
  waits for PostgreSQL (exponential backoff, up to `DB_CONNECT_MAX_WAIT_SECONDS`, default 60),
  applies pending migrations (`RUN_MIGRATIONS=true`) and only then serves traffic. A failed
  migration stops the container.
- **Downgrade guard:** if the database holds migrations newer than the image (you started an
  older tag after upgrading) the app refuses to start and prints the unknown migration names.
  Running old code on a newer schema is not supported. Roll back by either starting the newer
  image again, or restoring the pre-upgrade `pg_dump` into an empty database and then starting
  the older tag.
- Rollback of the **app image only** is safe when no new migration was applied (the release notes
  say whether a release contains migrations).

## Upgrade checklist

1. Read the release notes for the target version; they list breaking changes and whether the release contains database migrations.
2. Take a `pg_dump` and a JSON backup ([Operations](./operations.md#two-kinds-of-backup)).
3. Download the new release's `docker-compose.yml` asset, or change `OPENTROLLEY_VERSION` in `.env`.
4. `docker compose pull && docker compose up -d`, then check `docker compose logs app` and `/readyz`.
5. Open the app, check a list syncs, and check Admin, Status for the new version and applied migrations.

Mobile apps and the server are versioned together; the app checks the server's version on connect and tells the user when the
server is too old or too new for it. Upgrade the server first.

## Version policy

OpenTrolley follows semantic versioning. Before 1.0 minor versions may contain breaking changes, which are marked in the release
notes. Only the latest release receives fixes. Pin a stable version, never run the moving `latest` tag in production, and keep at
least the previous release's backup until the new one has run for a few days.
