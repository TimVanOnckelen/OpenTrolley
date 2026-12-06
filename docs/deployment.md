# Deployment

OpenTrolley ships as one container image (API, web PWA and `/admin`) plus PostgreSQL.

## Quick start

```sh
docker compose up -d
```

This pulls the published image (`ghcr.io/timvanonckelen/opentrolley`) and starts PostgreSQL and the app with documented defaults and publishes the app on
`http://127.0.0.1:3000` (loopback only). Open it to run the one-time setup that creates the
first owner and household. Setup is unauthenticated and first-come, first-served, so complete it
before exposing the server beyond loopback. The database is never published on the host.

For anything beyond evaluation, generate real secrets and put the app behind HTTPS:

```sh
PUBLIC_URL=https://lists.example.com deploy/generate-env.sh   # writes .env (mode 600)
docker compose up -d
```

To build the image from source instead of pulling it, add the build overlay:
`docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`.

Production installs should pin a released version rather than the moving `latest` tag
(`OPENTROLLEY_VERSION=0.3.1` in `.env`). Each GitHub release attaches a `docker-compose.yml`
already pinned to that version.

## Configuration

| Variable                                           | Default                   | Purpose                                                                          |
| -------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------- |
| `DATABASE_URL`                                     | (set by compose)          | PostgreSQL connection string                                                     |
| `OPENTROLLEY_VERSION`                              | `latest`                  | Image tag of `ghcr.io/timvanonckelen/opentrolley`. Pin a release (e.g. `0.3.1`). |
| `POSTGRES_PASSWORD`                                | `opentrolley`             | Database password used by compose. Set a random value for real deployments.      |
| `PUBLIC_URL`                                       | `http://localhost:3000`   | Public URL. An `https://` URL turns on `Secure` / `__Host-` cookies.             |
| `TRUST_PROXY`                                      | `false`                   | See "Trusted proxies" below                                                      |
| `SESSION_SECRET`                                   | generated                 | HMAC secret for CSRF tokens, 32+ chars. Generated into `/data/secrets.json`      |
| `COOKIE_SECURE`                                    | derived from `PUBLIC_URL` | Force the cookie `Secure` flag on or off                                         |
| `DATA_DIR`                                         | `/data`                   | Application data (generated secrets). Mounted volume `app-data`                  |
| `RUN_MIGRATIONS`                                   | `true`                    | Run `prisma migrate deploy` on start                                             |
| `LOG_LEVEL`                                        | `info`                    | pino level; secrets, tokens and cookies are redacted                             |
| `METRICS_ENABLED` / `METRICS_TOKEN`                | `false` / unset           | Prometheus `/metrics` (see operations.md)                                        |
| `BACKUP_MAX_BYTES`                                 | `134217728`               | Largest accepted backup upload on restore                                        |
| `DB_CONNECT_MAX_WAIT_SECONDS`                      | `60`                      | How long to wait for PostgreSQL at start                                         |
| `LOG_CLIENT_IP`                                    | `false`                   | Include client IPs in request logs                                               |
| `SHUTDOWN_TIMEOUT_MS`                              | `10000`                   | Max time to drain requests on SIGTERM                                            |
| `LOGIN_RATE_LIMIT_MAX` / `_WINDOW_SECONDS`         | `10` / `60`               | Per-client limit on login, setup and refresh                                     |
| `ACCESS_TOKEN_TTL_MINUTES`                         | `15`                      | Mobile access token lifetime                                                     |
| `REFRESH_TOKEN_TTL_DAYS`                           | `90`                      | Mobile refresh token lifetime                                                    |
| `WEB_SESSION_TTL_HOURS` / `WEB_SESSION_IDLE_HOURS` | `720` / `336`             | Absolute and idle web session lifetime                                           |
| `WEB_DIST_DIR` / `ADMIN_DIST_DIR`                  | image paths               | Built PWA / admin UI. Missing directories are tolerated                          |

## Data and volumes

- `db-data` holds PostgreSQL, `app-data` holds generated application secrets.
- Both are named volumes. `docker compose down` and container recreation keep them; only an
  explicit `docker compose down --volumes` deletes data. Nothing in the stack removes volumes
  automatically.
- See [operations.md](operations.md) for backups, restore drills, monitoring and upgrades.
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

## HTTPS and reverse proxies

Production requires HTTPS; the app itself speaks plain HTTP and expects a TLS-terminating proxy.

### Caddy (automatic HTTPS)

`deploy/Caddyfile` and `deploy/docker-compose.caddy.yml` are a ready example:

```sh
# .env: PUBLIC_URL=https://lists.example.com
# edit deploy/Caddyfile to use your hostname
docker compose -f docker-compose.yml -f deploy/docker-compose.caddy.yml up -d
```

The override removes the host port mapping of the app so only Caddy is reachable, and sets
`TRUST_PROXY=1`.

### Cloudflare Tunnel

`deploy/docker-compose.tunnel.yml` runs `cloudflared` instead of Caddy, so no inbound ports are
needed. Create a tunnel in Cloudflare Zero Trust, point its public hostname at `http://app:3000`
and start the stack with the token:

```sh
CLOUDFLARE_TUNNEL_TOKEN=... docker compose -f docker-compose.yml -f deploy/docker-compose.tunnel.yml up -d
```

### Any other proxy (nginx, Traefik, HAProxy, ...)

- Terminate TLS and forward to `app:3000` (or `127.0.0.1:3000`).
- Send `X-Forwarded-For`, `X-Forwarded-Proto` and `Host`, and make the proxy **overwrite**
  (not append to) client-supplied forwarding headers.
- Allow WebSocket upgrades and a request body of at least 1 MiB.
- Set `PUBLIC_URL` to the external `https://` URL.

### Trusted proxies

`TRUST_PROXY` controls whether `X-Forwarded-*` headers are believed. This affects the client IP
used for rate limits and the session list.

- `false` (default): ignore forwarding headers. Use when clients reach the app directly.
- `1` (or another number): trust that many proxy hops, e.g. `1` for a single Caddy/nginx.
- `10.0.0.0/8,172.16.0.0/12`: trust only proxies in these addresses/CIDRs.

Never set `TRUST_PROXY=true` while the app port is reachable from the internet: anyone could spoof
their IP and bypass login rate limits.

## Authentication notes

- Web clients receive an `HttpOnly`, `SameSite=Lax` session cookie (`__Host-ot_session` over
  HTTPS) and must send the `X-CSRF-Token` header (returned by setup/login and
  `GET /api/v1/auth/session`) on mutating requests.
- Mobile clients use bearer access tokens and rotating refresh tokens; store the refresh token only
  in platform secure storage (Keychain/Keystore). Reusing an already-rotated refresh token revokes
  the session.
- Only SHA-256 hashes of session and refresh tokens are stored in the database; passwords use
  Argon2id.
