---
title: API contract and client
description: The OpenAPI contract, the generated TypeScript schema and how to use the client.
---

# API contract and client

The REST API is described by an OpenAPI 3.1 document, which is the **source of truth** for the server, the clients and these docs:

- Repository: [`packages/api-client/openapi/openapi.yaml`](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/packages/api-client/openapi/openapi.yaml)
- Published with this site, version-matched to the release it was built from: [`openapi.yaml`](/openapi/openapi.yaml)

Paste either into any OpenAPI viewer (Swagger UI, Redoc, Postman, Insomnia) to browse the endpoints.

## Conventions

- Prefix `/api/v1`. JSON request and response bodies.
- Errors: `{ "error": { "code": "machine_code", "message": "...", "details"?: ... } }`. Use `code`, not the message, in client logic.
- Web clients authenticate with an `HttpOnly` session cookie and must send `X-CSRF-Token` on mutating requests; mobile clients use `Authorization: Bearer <access token>` plus refresh-token rotation.
- Lists use cursors (`{ items, nextCursor }`), never offsets.
- Synchronization endpoints (`/sync/push`, `/sync/pull`, `/sync/snapshot`, `/ws`) are specified in the [sync protocol](./sync-protocol.md).
- Health: `/healthz` (liveness) and `/readyz` (readiness, checks the database).

## The generated client

`packages/api-client` contains the contract, a generated `schema.ts` (via `openapi-typescript`) and a small typed client. After changing the contract:

```sh
npm run generate        # regenerate the schema
npm run generate:check  # CI gate: fails if the committed schema differs
```

CI additionally runs `oasdiff` against the base branch and fails on breaking changes that are not marked in the commit message. Every endpoint you add must be in the contract.

## Compatibility and versioning

The API is versioned in the path (`/api/v1`). Before 1.0, breaking changes are possible between minor releases and are called out in the release notes; apps check the server version on connect.
The contract file and this documentation are published with every release.
