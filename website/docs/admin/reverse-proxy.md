---
title: Reverse proxy and HTTPS
description: Put OpenTrolley behind Caddy, a Cloudflare Tunnel or any TLS reverse proxy.
---

# Reverse proxy and HTTPS

Production requires HTTPS; the app itself speaks plain HTTP and expects a TLS-terminating proxy.

## Caddy (automatic HTTPS)

`deploy/Caddyfile` and `deploy/docker-compose.caddy.yml` are a ready example:

```sh
# .env: PUBLIC_URL=https://lists.example.com
# edit deploy/Caddyfile to use your hostname
docker compose -f docker-compose.yml -f deploy/docker-compose.caddy.yml up -d
```

The override removes the host port mapping of the app so only Caddy is reachable, and sets
`TRUST_PROXY=1`.

## Cloudflare Tunnel

`deploy/docker-compose.tunnel.yml` runs `cloudflared` instead of Caddy, so no inbound ports are
needed. Create a tunnel in Cloudflare Zero Trust, point its public hostname at `http://app:3000`
and start the stack with the token:

```sh
CLOUDFLARE_TUNNEL_TOKEN=... docker compose -f docker-compose.yml -f deploy/docker-compose.tunnel.yml up -d
```

## Any other proxy (nginx, Traefik, HAProxy, ...)

- Terminate TLS and forward to `app:3000` (or `127.0.0.1:3000`).
- Send `X-Forwarded-For`, `X-Forwarded-Proto` and `Host`, and make the proxy **overwrite**
  (not append to) client-supplied forwarding headers.
- Allow WebSocket upgrades and a request body of at least 1 MiB.
- Set `PUBLIC_URL` to the external `https://` URL.

## Trusted proxies

`TRUST_PROXY` controls whether `X-Forwarded-*` headers are believed. This affects the client IP
used for rate limits and the session list.

- `false` (default): ignore forwarding headers. Use when clients reach the app directly.
- `1` (or another number): trust that many proxy hops, e.g. `1` for a single Caddy/nginx.
- `10.0.0.0/8,172.16.0.0/12`: trust only proxies in these addresses/CIDRs.

Never set `TRUST_PROXY=true` while the app port is reachable from the internet: anyone could spoof
their IP and bypass login rate limits.
