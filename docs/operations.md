# Operations

Backups, restore, monitoring, logs, upgrades and retention for a self-hosted OpenTrolley.
Commands assume the supplied `docker-compose.yml` (services `app` and `db`).

## Two kinds of backup

| Backup                            | Covers                                                              | Use it for                                   |
| --------------------------------- | ------------------------------------------------------------------- | -------------------------------------------- |
| PostgreSQL dump / volume snapshot | Everything, incl. passwords, sessions, push registrations, settings | Disaster recovery of the same installation   |
| JSON household backup             | All household data **without** credentials (see `backup-format.md`) | Moving servers, portable archive, inspection |

The JSON backup is **not** a replacement for database backups: restored accounts need password
recovery, and sessions, push registrations and OIDC/push configuration must be set up again.
Do both.

### PostgreSQL

```sh
# consistent logical dump (restore with pg_restore into an empty database)
docker compose exec -T db pg_dump -U opentrolley -Fc opentrolley > opentrolley-$(date +%F).dump
```

Volume snapshots (`db-data`, ideally also `app-data`) work if taken with PostgreSQL stopped or
via a filesystem snapshot (LVM/ZFS/btrfs) that is crash-consistent. Keep `app-data` or set
`SESSION_SECRET` explicitly so sessions survive a restore.

### JSON backup

Admin UI: Status page, "Backup" section (owner only; optional passphrase; optional OIDC links).
CLI (no browser needed, reads `DATABASE_URL` from the container):

```sh
# plain
docker compose exec -T app node backend/dist/cli.js backup > backup.json
# encrypted (AES-256-GCM); the passphrase travels via the environment, never argv
docker compose exec -T -e BACKUP_PASSPHRASE='a long passphrase' app \
  node backend/dist/cli.js backup > backup.enc.json
```

From a source checkout: `npm run build -w @opentrolley/backend` then
`npm run backup -w @opentrolley/backend -- --out backup.json`.

Add `--include-oidc-links` to include identity-provider subject ids (see warning below).

### Scheduling with cron

```cron
# /etc/cron.d/opentrolley-backup  (daily 02:30, keep 14 days)
30 2 * * * root cd /opt/opentrolley && umask 077 && \
  docker compose exec -T db pg_dump -U opentrolley -Fc opentrolley > /var/backups/opentrolley/db-$(date +\%F).dump && \
  docker compose exec -T app node backend/dist/cli.js backup > /var/backups/opentrolley/household-$(date +\%F).json && \
  find /var/backups/opentrolley -type f -mtime +14 -delete
```

Copy the files off the machine (restic, rclone, rsync). **Monitor the backup**: alert when the
newest file is older than ~26 hours or suspiciously small, e.g. in a cron check
`find /var/backups/opentrolley -name 'household-*.json' -mtime -1 | grep -q .`. Watch the free
space of the backup target and of the `db-data` volume (`docker system df -v`; activity and
tombstones grow until retention removes them).

## Restore

### Restore a PostgreSQL dump (same installation)

```sh
docker compose stop app
docker compose exec -T db psql -U opentrolley -d postgres -c 'DROP DATABASE opentrolley' -c 'CREATE DATABASE opentrolley'
docker compose exec -T db pg_restore -U opentrolley -d opentrolley --no-owner < opentrolley-2026-12-05.dump
docker compose start app
```

### Restore a JSON backup onto a fresh server

Restore works **only on a fresh server**: no users and setup not completed. The attempt is
refused (`409 restore_requires_fresh_server`) otherwise, and a failed restore leaves nothing
behind (single transaction).

1. Start a new, empty installation (`docker compose up -d`) but do **not** run first-run setup.
2. Either use the setup screen's restore option, or the CLI:

```sh
# validate only (nothing is written)
docker compose exec -T -e RESTORE_OWNER_PASSWORD='new owner password' app \
  node backend/dist/cli.js restore --file - --dry-run < backup.json
# restore for real (add -e BACKUP_PASSPHRASE=... for encrypted backups)
docker compose exec -T -e RESTORE_OWNER_PASSWORD='new owner password' app \
  node backend/dist/cli.js restore --file - < backup.json
```

The HTTP equivalent is `POST /api/v1/setup/restore` (see the OpenAPI contract); its size limit is
`BACKUP_MAX_BYTES` (default 128 MiB).

After restore:

- Sign in as the owner with the password you supplied. Every other member has **no password**:
  issue a recovery link per member (Admin, Recovery).
- All sessions are gone, every device must sign in again; all sync clients are told to
  resynchronize (`resync_required`) and re-download, so unsynced offline edits made against the
  old server state should be pushed before restoring or are lost.
- Web Push subscriptions and Expo push tokens must be registered again (devices do this after
  signing in). VAPID keys are regenerated; configure OIDC/Expo credentials again through the
  environment or admin settings.
- Identity-provider links are **not** restored unless the backup contains them and you pass
  `--restore-oidc-links` (or `restoreOidcLinks: true`). Only do that for the same IdP: they let
  the listed identities sign in to the matching accounts.
- Restore drill: do it quarterly on a scratch machine (`docker compose -p drill up -d`, restore
  the latest JSON backup and a `pg_restore` of the latest dump) and check lists and items.

### Failure reasons

| Code                                         | Meaning                                                         |
| -------------------------------------------- | --------------------------------------------------------------- |
| `restore_requires_fresh_server`              | The server already has users/household                          |
| `backup_checksum_mismatch`                   | File corrupted or edited                                        |
| `backup_version_unsupported`                 | Written by a newer OpenTrolley (format) - update first          |
| `backup_schema_newer`                        | Made by a newer database schema - update first                  |
| `backup_encrypted` / `backup_decrypt_failed` | Passphrase missing / wrong or file damaged                      |
| `backup_invalid`                             | Structure or references invalid (details list paths, no values) |

## Monitoring

- `GET /healthz`: liveness (process and event loop). `GET /readyz`: readiness, `503` when the
  database is unreachable. Neither returns configuration. The process stays up while the database
  is down and recovers on its own; list requests fail with `5xx` meanwhile.
- Admin, Status: version, database, migrations, jobs and recent job runs (failed jobs are marked
  and carry only a generic error; details are in the log), push configuration and delivery
  queue, sync purge horizon.
- **Prometheus** (off by default). Set `METRICS_ENABLED=true`; then `GET /metrics` is served. Set
  `METRICS_TOKEN` (16+ chars) and scrape with `Authorization: Bearer <token>`, or leave it unset
  to allow only loopback/private-network clients without proxy headers (the compose port is
  bound to loopback). Never expose `/metrics` publicly through your reverse proxy.

```yaml
scrape_configs:
  - job_name: opentrolley
    authorization: { credentials: "<METRICS_TOKEN>" }
    static_configs: [{ targets: ["127.0.0.1:3000"] }]
```

| Metric                                                 | Labels                | Notes                                   |
| ------------------------------------------------------ | --------------------- | --------------------------------------- |
| `ot_http_request_duration_seconds`                     | method, route, status | route is the pattern, never the raw URL |
| `ot_sync_push_mutations_total`                         | result                | accepted, conflict_resolved, rejected   |
| `ot_sync_pull_requests_total`                          | result                | ok, resync_required                     |
| `ot_ws_connections` / `ot_ws_connections_opened_total` | -                     | open sockets / opened since start       |
| `ot_job_runs_total`, `ot_job_duration_seconds`         | job, result           | retention-cleanup, auth-cleanup         |
| `ot_job_last_success_timestamp_seconds`                | job                   | alert when stale                        |
| `ot_notification_deliveries_total`                     | result                | sent, skipped, retry, failed            |
| `ot_push_provider_results_total`                       | provider, result      | web/expo; ok, gone, rejected, error     |
| `ot_db_up`, `ot_db_ping_seconds`, `ot_db_connections`  | state                 | measured at scrape time                 |
| `ot_process_*`, `ot_nodejs_*`                          | -                     | Node.js defaults                        |

Suggested alerts: `ot_db_up == 0` for 2 m; `rate(ot_http_request_duration_seconds_count{status=~"5.."}[5m]) > 0`;
`time() - ot_job_last_success_timestamp_seconds{job="retention-cleanup"} > 2 * 86400`;
`increase(ot_notification_deliveries_total{result="failed"}[1h]) > 0`;
`increase(ot_push_provider_results_total{result="rejected"}[1h]) > 0` (bad VAPID/Expo token);
disk usage of the `db-data` volume above 80 %.

## Logs

JSON lines (pino) on stdout: `docker compose logs -f app`. `LOG_LEVEL` = fatal, error, warn,
info (default), debug, trace, silent.

| Field                            | Meaning                                                                                                                                                                                               |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `level`, `time`, `msg`           | pino level (number), epoch ms, message                                                                                                                                                                |
| `reqId`                          | request id; taken from a well-formed `x-request-id` header (8-64 chars `A-Za-z0-9._-`), else generated. Echoed in the `x-request-id` response header; let your reverse proxy set it to correlate logs |
| `req.method`, `req.url`          | URL **path only**: query strings (OIDC `code`/`state`) are never logged                                                                                                                               |
| `res.statusCode`, `responseTime` | on `request completed`                                                                                                                                                                                |
| `job`, `trigger`, `counts`       | job runs (`job finished` / `job failed`)                                                                                                                                                              |
| `event`                          | `backup_exported`, `backup_restored`                                                                                                                                                                  |
| `err`                            | errors; database errors keep only their first line                                                                                                                                                    |

Not logged by default: client IP addresses (opt in with `LOG_CLIENT_IP=true`), cookies,
authorization headers, passwords, tokens, push endpoints/keys, item names and notes. Redaction is
tested.

## Retention

Configured in Admin, Settings (or the env vars, which lock the setting). A cleanup job runs
daily at 03:17 UTC and an auth cleanup hourly; both are idempotent and recorded as job runs
(run them on demand from the Status page).

| Setting                        | Env                              | Default | Notes                                                           |
| ------------------------------ | -------------------------------- | ------- | --------------------------------------------------------------- |
| `retention.completedItemsDays` | `RETENTION_COMPLETED_ITEMS_DAYS` | 30      | Checked-off items are removed after this many days              |
| `retention.activityDays`       | `RETENTION_ACTIVITY_DAYS`        | 90      | Activity history                                                |
| `retention.tombstoneDays`      | `RETENTION_TOMBSTONE_DAYS`       | 30      | Minimum 30. A device offline longer than this must fully resync |

Disk growth is dominated by activity events and tombstones; lower the activity retention or run
the cleanup job manually if the database grows unexpectedly. `VACUUM` is automatic
(autovacuum); a manual `VACUUM FULL` is rarely needed.

## Upgrades and downgrades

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

## Common failures

| Symptom                                                    | Cause / fix                                                                                               |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Container restarts, log says "Refusing to start ... newer" | Downgrade guard, see above                                                                                |
| Log "The database is not reachable after N attempts"       | Wrong `DATABASE_URL`/password or db unhealthy; `docker compose logs db`                                   |
| `/readyz` 503                                              | Database down; app recovers automatically                                                                 |
| Clients keep getting `410 resync_required`                 | Expected once after a restore or after being offline longer than tombstone retention                      |
| `ot_job_last_success_timestamp_seconds` stale              | Job failing: Admin Status shows the failed run, `docker compose logs app \| grep '"job"'`                 |
| Push not delivered                                         | `ot_push_provider_results_total{result="rejected"}`: check VAPID/Expo credentials; `gone` is normal churn |
| Restore says "not a fresh server"                          | Restore needs an empty installation; create a new one (`down --volumes` on a scratch stack)               |
