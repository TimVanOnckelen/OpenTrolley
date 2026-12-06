---
title: Install with Docker Compose
description: Install OpenTrolley from the release assets, finish the one-time setup and make it reachable over HTTPS.
---

# Install with Docker Compose

OpenTrolley runs as two containers: the application (API, web app and `/admin`, one image) and PostgreSQL. You need a Linux host with
Docker Engine and the Compose plugin (v2), and a (sub)domain you control if you want HTTPS (you do, see below).
The image is published for `linux/amd64` and `linux/arm64`, so a Raspberry Pi 4/5 or a small VPS works.

## 1. Download the release files

Every [GitHub release](https://github.com/TimVanOnckelen/OpenTrolley/releases) attaches a ready-to-run set of files, already pinned to that
release's image version, plus a `SHA256SUMS` file:

| Asset                       | Purpose                                                   |
| --------------------------- | --------------------------------------------------------- |
| `docker-compose.yml`        | The application and PostgreSQL, pinned to the release     |
| `env.example`               | Template for the `.env` file                              |
| `generate-env.sh`           | Writes a `.env` with freshly generated secrets            |
| `docker-compose.caddy.yml`  | Optional overlay: Caddy with automatic HTTPS              |
| `Caddyfile`                 | Example Caddy configuration used by the overlay           |
| `docker-compose.tunnel.yml` | Optional overlay: Cloudflare Tunnel instead of open ports |

```sh
mkdir opentrolley && cd opentrolley
VERSION=0.3.1   # the release you want, without the leading "v"
BASE=https://github.com/TimVanOnckelen/OpenTrolley/releases/download/v$VERSION
for f in docker-compose.yml env.example generate-env.sh docker-compose.caddy.yml Caddyfile SHA256SUMS; do
  curl -fsSLO "$BASE/$f"
done
sha256sum --ignore-missing -c SHA256SUMS
chmod +x generate-env.sh
```

Use a stable version, not a moving `latest`. If you work from a Git checkout instead, the same files live in the repository root and
`deploy/`; `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build` builds the image from source.

## 2. Create the configuration

```sh
PUBLIC_URL=https://lists.example.com ./generate-env.sh
```

This writes `.env` (mode 600) with a random `POSTGRES_PASSWORD` and `SESSION_SECRET`, your `PUBLIC_URL` and `TRUST_PROXY=1`. Review it:
every available setting is in the [environment variable reference](./environment.md). Back up the `.env` file together with your data.

## 3. Start

With Caddy handling HTTPS (see [Reverse proxy](./reverse-proxy.md) to use nginx, Traefik or a Cloudflare Tunnel instead):

```sh
# edit Caddyfile: replace lists.example.com with your hostname, and point its DNS record at this host
docker compose -f docker-compose.yml -f docker-compose.caddy.yml up -d
docker compose ps          # app and db should become healthy
curl -fsS https://lists.example.com/readyz
```

Without an overlay, the app is published only on `127.0.0.1:3000` (loopback), which is right for local evaluation or when your own
proxy runs on the same host.

## 4. One-time setup

Open your `PUBLIC_URL`. A fresh server shows the setup flow, which creates the **household** and the first **owner** account. This is first-come,
first-served and is disabled forever after it succeeds, so complete it yourself immediately, before sharing the address. Then:

1. Sign in and open `/admin`.
2. Check **Status**: version, database, migrations and jobs should be green.
3. Create invitations for the other household members ([Household, roles and invitations](../user/household-and-roles.md)). Invitation links are shared
   by hand; the server sends no email.
4. Optionally configure [OIDC](./oidc.md) and [push notifications](./notifications.md).
5. Take your first backup and try a restore ([Operations](./operations.md)).

## 5. Connect the apps

Install the PWA from the browser, or add the server in the iOS/Android app by scanning a QR code that encodes
`opentrolley://server?url=<your address>&name=<display name>`. See [Getting started](../user/getting-started.md).

## Next steps

- [Security hardening checklist](./hardening.md)
- [Backups, restore and monitoring](./operations.md)
- [Upgrades](./upgrades.md)
- [Stack reference](./deployment.md): volumes, health checks and migrations
