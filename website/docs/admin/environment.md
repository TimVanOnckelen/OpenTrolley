---
title: Environment variable reference
description: Every environment variable the server and the Compose files understand, with defaults.
---

# Environment variable reference

Set variables in the `.env` file next to `docker-compose.yml` (Compose passes the documented ones to the app), or in the `environment:` section of the `app` service.
Empty values count as unset. Invalid values stop the server at startup with a precise message.

:::tip
Variables for **retention**, **VAPID** and **Expo** settings can also be edited in `/admin`. Setting the variable locks the value: the admin UI then shows it as
locked. Secrets (`*_SECRET`, `VAPID_PRIVATE_KEY`, `EXPO_ACCESS_TOKEN`) are write-only and never displayed again.
:::

The tables below are **generated** from `backend/src/config.ts`, the runtime-setting registry and `docker-compose.yml`
(`npm run docs:env`); a test fails the build if a variable is added without documentation.

<!-- env-table:start (generated: npm run docs:env) -->

### Docker Compose

| Variable              | Default       | Description                                                                                                                                                          |
| --------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPENTROLLEY_BIND`    | `127.0.0.1`   | Host address the app is published on. Loopback by default; keep it that way when a reverse proxy runs on the same host.                                              |
| `OPENTROLLEY_PORT`    | `3000`        | Host port the app container is published on.                                                                                                                         |
| `OPENTROLLEY_VERSION` | `latest`      | Image tag of `ghcr.io/timvanonckelen/opentrolley`. Pin a released version (for example `0.3.1`) in production.                                                       |
| `POSTGRES_PASSWORD`   | `opentrolley` | PostgreSQL password used by the bundled database. Set a random value (`deploy/generate-env.sh` does). Changing it later also requires changing it inside PostgreSQL. |

### Server

| Variable                      | Default                                              | Description                                                                                                                                                                                |
| ----------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ADMIN_DIST_DIR`              | (bundled `backend/admin/dist`)                       | Directory of the built admin UI served at `/admin`. Already set in the image.                                                                                                              |
| `DATA_DIR`                    | `./data` (`/data` in the image)                      | Application data directory (generated secrets in `secrets.json`). Mounted as the `app-data` volume in Compose.                                                                             |
| `DATABASE_URL`                | (required)                                           | PostgreSQL connection string. Required. Set by the Compose file for the bundled database.                                                                                                  |
| `DB_CONNECT_MAX_WAIT_SECONDS` | `60`                                                 | How long to wait for PostgreSQL at start (exponential backoff) before giving up.                                                                                                           |
| `HOST`                        | `0.0.0.0`                                            | Address the HTTP server binds to inside the container.                                                                                                                                     |
| `JOBS_ENABLED`                | `true`                                               | Run the in-process scheduler (retention cleanup, notification worker). Only disable for debugging.                                                                                         |
| `NODE_ENV`                    | `development`                                        | `production` in the image. Controls secure-cookie defaults and logging.                                                                                                                    |
| `PORT`                        | `3000`                                               | Port the HTTP server listens on inside the container.                                                                                                                                      |
| `PUBLIC_URL`                  | (unset; `http://localhost:3000` in the Compose file) | Public base URL users reach the server on, for example `https://lists.example.com`. An `https://` URL turns on secure cookies, is the WebSocket origin and the default OIDC redirect base. |
| `RUN_MIGRATIONS`              | `true`                                               | Apply pending database migrations on start. Set `false` only when you run migrations yourself.                                                                                             |
| `SHUTDOWN_TIMEOUT_MS`         | `10000`                                              | Maximum time to drain in-flight requests after SIGTERM before exiting.                                                                                                                     |
| `TRUST_PROXY`                 | `false`                                              | `false`, `true`, a number of proxy hops, or a comma separated list of proxy IPs/CIDRs whose `X-Forwarded-*` headers are trusted. See [Reverse proxy](./reverse-proxy.md#trusted-proxies).  |
| `WEB_DIST_DIR`                | (bundled `web/dist`)                                 | Directory of the built PWA. Already set correctly in the image.                                                                                                                            |

### Sessions and cookies

| Variable                   | Default     | Description                                                                                                            |
| -------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------- |
| `ACCESS_TOKEN_TTL_MINUTES` | `15`        | Lifetime of a mobile access token, in minutes.                                                                         |
| `COOKIE_SECURE`            | (derived)   | Force the cookie `Secure` flag on or off. Derived from `PUBLIC_URL` (https) or `NODE_ENV=production` when unset.       |
| `REFRESH_TOKEN_TTL_DAYS`   | `90`        | Lifetime of a mobile refresh token, in days.                                                                           |
| `SESSION_SECRET`           | (generated) | HMAC secret for CSRF tokens, at least 32 characters. Generated into `DATA_DIR/secrets.json` on first start when unset. |
| `WEB_SESSION_IDLE_HOURS`   | `336`       | Idle timeout of a web session, in hours (336 = 14 days).                                                               |
| `WEB_SESSION_TTL_HOURS`    | `720`       | Absolute lifetime of a web session, in hours (720 = 30 days).                                                          |

### Sign-in and OIDC

| Variable                          | Default                                   | Description                                                                                                                                                                        |
| --------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LOCAL_LOGIN_ENABLED`             | `true`                                    | Set `false` to disable password sign-in. Requires OIDC to be configured, otherwise the server refuses to start.                                                                    |
| `LOGIN_RATE_LIMIT_MAX`            | `10`                                      | Maximum login, setup and refresh attempts per client within the window.                                                                                                            |
| `LOGIN_RATE_LIMIT_WINDOW_SECONDS` | `60`                                      | Length of the login rate-limit window, in seconds.                                                                                                                                 |
| `OIDC_BUTTON_LABEL`               | `Sign in with SSO`                        | Text of the SSO button on the sign-in screen (1 to 60 characters).                                                                                                                 |
| `OIDC_CLIENT_ID`                  | (unset)                                   | OIDC client ID.                                                                                                                                                                    |
| `OIDC_CLIENT_SECRET`              | (unset)                                   | OIDC client secret. Write-only: never shown again after entry.                                                                                                                     |
| `OIDC_ISSUER`                     | (unset)                                   | OIDC issuer URL (discovery document at `/.well-known/openid-configuration`). `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` must be set together. See [OIDC](./oidc.md). |
| `OIDC_REDIRECT_URI`               | `${PUBLIC_URL}/api/v1/auth/oidc/callback` | Redirect URI registered at the provider.                                                                                                                                           |
| `OIDC_SCOPES`                     | `openid email profile`                    | Space separated scopes requested from the provider.                                                                                                                                |

### Realtime (WebSocket)

| Variable                      | Default | Description                                                                                   |
| ----------------------------- | ------- | --------------------------------------------------------------------------------------------- |
| `WS_ALLOWED_ORIGINS`          | (empty) | Extra comma separated origins allowed to open the WebSocket, besides the `PUBLIC_URL` origin. |
| `WS_AUTH_TIMEOUT_SECONDS`     | `10`    | Time a client has to authenticate after opening a socket without credentials.                 |
| `WS_HEARTBEAT_SECONDS`        | `30`    | Interval of protocol-level pings; sockets that miss a pong are terminated.                    |
| `WS_MAX_CONNECTIONS_PER_USER` | `8`     | Maximum concurrent sockets per user; opening another evicts the oldest.                       |
| `WS_MESSAGE_LIMIT`            | `30`    | Maximum inbound client messages per connection per 10 seconds.                                |
| `WS_REVALIDATE_SECONDS`       | `60`    | How often live sockets are re-authenticated as a safety net.                                  |

### Notifications and push

| Variable                          | Default                   | Description                                                                                                                                                                            |
| --------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EXPO_ACCESS_TOKEN`               | (unset)                   | Optional Expo access token for enhanced push security of your own EAS project. Write-only secret.                                                                                      |
| `NOTIFICATIONS_ENABLED`           | `true`                    | Master switch for the notification pipeline and all push sending.                                                                                                                      |
| `NOTIFY_DEBOUNCE_SECONDS`         | `60`                      | Related changes to one list collapse into one notification within this window.                                                                                                         |
| `NOTIFY_MAX_ATTEMPTS`             | `5`                       | Delivery attempts before a notification is marked failed.                                                                                                                              |
| `NOTIFY_WORKER_INTERVAL_SECONDS`  | `5`                       | Poll interval of the delivery worker.                                                                                                                                                  |
| `PUSH_ENDPOINT_ALLOWLIST`         | (built-in list)           | Comma separated hosts (`*.example.com` wildcards, optional `:port`) that Web Push subscription endpoints may use. Empty means the built-in list of browser push services (SSRF guard). |
| `PUSH_MAX_REGISTRATIONS_PER_USER` | `10`                      | Cap on Web Push subscriptions and Expo devices per user.                                                                                                                               |
| `VAPID_PRIVATE_KEY`               | (generated)               | Web Push VAPID private key. Write-only secret, never returned by the API.                                                                                                              |
| `VAPID_PUBLIC_KEY`                | (generated)               | Web Push VAPID public key. A key pair is generated once on first start when unset; setting it locks the value. See [Notifications and push](./notifications.md).                       |
| `VAPID_SUBJECT`                   | (`PUBLIC_URL` when https) | VAPID contact: a `mailto:` or https URL. Defaults to `PUBLIC_URL` when that is https.                                                                                                  |

### Retention

| Variable                         | Default | Description                                                                                                                                      |
| -------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `RETENTION_ACTIVITY_DAYS`        | `90`    | Days activity history is kept. Also editable in `/admin`.                                                                                        |
| `RETENTION_COMPLETED_ITEMS_DAYS` | `30`    | Days completed (checked) items are kept before cleanup. Also editable in `/admin`.                                                               |
| `RETENTION_TOMBSTONE_DAYS`       | `30`    | Days deletion tombstones are kept (minimum 30). Devices offline longer than this resynchronize from a fresh snapshot. Also editable in `/admin`. |

### Backup

| Variable           | Default     | Description                                                                 |
| ------------------ | ----------- | --------------------------------------------------------------------------- |
| `BACKUP_MAX_BYTES` | `134217728` | Largest backup upload accepted by the restore endpoint, in bytes (128 MiB). |

### Observability

| Variable          | Default | Description                                                                                                                 |
| ----------------- | ------- | --------------------------------------------------------------------------------------------------------------------------- |
| `LOG_CLIENT_IP`   | `false` | Include client IP addresses in request logs. Off by default because they are personal data.                                 |
| `LOG_LEVEL`       | `info`  | Log level: `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. Secrets, tokens and cookies are always redacted. |
| `METRICS_ENABLED` | `false` | Expose Prometheus metrics at `/metrics`.                                                                                    |
| `METRICS_TOKEN`   | (unset) | Bearer token (at least 16 characters) required to scrape `/metrics`. Without it only internal clients may scrape.           |

### Operator CLI

| Variable                 | Default | Description                                                                                                                               |
| ------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUP_PASSPHRASE`      | (unset) | Passphrase for encrypted JSON backups (AES-256-GCM) in the `backup`/`restore` CLI. Pass it through the environment, never as an argument. |
| `RESTORE_OWNER_PASSWORD` | (unset) | Temporary owner password set by the `restore` CLI on a fresh server (change it after first sign-in).                                      |

<!-- env-table:end -->

## Notes

- `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` must be set together, and `LOCAL_LOGIN_ENABLED=false` requires them.
- Passing a variable that the Compose file does not forward to the container has no effect; add it to the `app` service `environment:` block.
- Never reuse the development credentials from `.env.example` on a real server.
