---
title: Architecture
description: Components, monorepo layout and data flow of OpenTrolley.
---

# Architecture

One container image serves the API, the web PWA and the admin UI; PostgreSQL is the only stateful dependency. Clients keep a local replica and synchronize with the
server through a push-then-pull REST protocol. A WebSocket only carries "something changed" hints.

```mermaid
flowchart LR
  subgraph Clients
    web["Web PWA<br/>React + service worker<br/>IndexedDB replica"]:::app
    mobile["iOS / Android app<br/>Expo + SQLite replica"]:::app
    admin["Admin UI<br/>/admin"]:::app
  end
  subgraph Server["OpenTrolley container"]
    api["Fastify API<br/>/api/v1"]:::server
    ws["WebSocket hints<br/>/api/v1/ws"]:::server
    jobs["Jobs: retention,<br/>notification worker"]:::server
  end
  db[("PostgreSQL")]:::store
  proxy["Reverse proxy<br/>TLS"]:::optional
  push["Web Push services<br/>Expo Push Service"]:::optional
  oidc["OIDC provider"]:::optional

  web --> proxy
  mobile --> proxy
  admin --> proxy
  proxy --> api
  proxy --> ws
  api --> db
  jobs --> db
  api -. "changed hint" .-> ws
  jobs --> push
  api <--> oidc
```

## Sync in one picture

```mermaid
sequenceDiagram
  participant C as Client (outbox + replica)
  participant S as Server
  participant W as WebSocket
  C->>S: POST /sync/push (idempotent mutations)
  S-->>C: results + new server sequence
  S->>W: changed(serverSeq)
  W-->>C: hint (no data)
  C->>S: GET /sync/pull?cursor=...
  S-->>C: events after cursor (or 410 resync_required)
```

The rules (hybrid logical clocks, tombstones, idempotency, cursors) are specified in the [sync protocol](./sync-protocol.md) and implemented once in
`packages/sync`, which the server and both clients share.

## Monorepo layout

| Path                                           | Purpose                                                                         |
| ---------------------------------------------- | ------------------------------------------------------------------------------- |
| `backend/`                                     | Fastify 5, Prisma (PostgreSQL), zod. Modules in `src/modules/<domain>`          |
| `backend/prisma/`                              | `schema.prisma` and append-only SQL migrations                                  |
| `backend/admin/`                               | Admin UI (React + Vite) served at `/admin`                                      |
| `web/`                                         | Web PWA (React 19, Vite, React Router, service worker)                          |
| `mobile/`                                      | Expo (React Native) app with expo-router                                        |
| `packages/api-client`                          | OpenAPI contract, generated schema and typed client                             |
| `packages/sync`                                | Mutation outbox, merge rules, ranks and protocol types shared by server/clients |
| `packages/catalog`                             | Versioned English/Dutch catalog, quick add parser and search                    |
| `packages/design-tokens`, `packages/ui`        | Design tokens (web CSS and native) and web UI primitives                        |
| `e2e/`                                         | Playwright end-to-end tests                                                     |
| `docs/`                                        | `SPEC.md`, `BACKLOG.md` and the docs tooling (env reference generator and test) |
| `website/`                                     | This documentation site (Docusaurus)                                            |
| `Dockerfile`, `docker-compose*.yml`, `deploy/` | Production image, Compose stacks and overlays                                   |

## Backend structure

- `src/app.ts` builds the Fastify app (used by tests); `src/server.ts` starts it; `src/boot.ts` runs the migration downgrade guard; `src/cli.ts` is the operator backup/restore CLI.
- `src/config.ts` parses and validates every environment variable with zod.
- Each domain (`auth`, `lists`, `items`, `sync`, `ws`, `notifications`, `backup`, ...) has `routes.ts` and `service.ts`. Authorization is checked on every mutation.
- Mutations emit typed in-process events after commit; the WebSocket gateway and notification pipeline are subscribers, and handler errors never affect requests.
- Errors always use `{ "error": { "code", "message", "details"? } }`.

## Security boundaries

Sessions use HttpOnly cookies with CSRF protection (web) or bearer access tokens with rotating refresh tokens (mobile). Secrets are stored hashed where practical. The server is the
authority for authorization, validation, deduplication and the global event sequence; clients never decide access.
