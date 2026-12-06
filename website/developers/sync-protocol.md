# Synchronization protocol (OT-014) and WebSocket hints (OT-016)

Source of truth for clients: `packages/sync` (types, validators, merge rules, `Outbox`). REST contract:
`packages/api-client/openapi/openapi.yaml` (`/api/v1/sync/*`).

## Model

- Every entity has a client-generatable UUID, an integer `version`, a tombstone (`deletedAt`) and a household-wide
  monotonic `serverSeq` (assigned under a per-household row lock, so seq order equals commit order).
- A device synchronizes by **push** (its outbox) and **pull** (changes after a cursor). WebSocket messages are only
  hints; missed, duplicate or delayed hints are harmless (SYNC-11/12).
- Entities on the wire (`SyncChange`): `item`, `list`, `category`, `listCategoryOrder`, each `{entity, id, serverSeq,
deleted, data}` where `data` is the same shape as the REST resource. Items and lists are pushable; categories and
  per-list category order are pull-only (online administration, SYNC-03).

## Push `POST /api/v1/sync/push`

Body `{mutations: Mutation[]}` (1-100). A mutation:
`{mutationId (uuid, idempotency key), deviceId, entity: "item"|"list", entityId, op, payload, baseVersion?, clientTime}`.

- Item ops: `create, update, move, check, uncheck, delete, restore`. List ops: `create, rename, move, archive,
unarchive, delete, restore`. Payload fields and validation are the REST bodies (same zod schemas); `move` takes
  `rank | beforeId | afterId`; item `create` also needs `listId` and may set `onDuplicate: "merge"|"duplicate"`
  (default `duplicate`: nothing is merged silently).
- Processed in order; each mutation commits independently and is stored in `sync_mutations` under
  `(householdId, mutationId)`. Resending returns the stored outcome with `duplicate: true` and the current entity.
  Reusing a `mutationId` with different content is rejected (`mutation_id_reuse`).
- Result per mutation: `status` = `accepted` | `conflict_resolved` | `rejected`, plus `conflicts[]`, `change` (canonical
  entity after the mutation), and for rejections `code`, `message`, `retryable`.
- Authorization is re-checked per mutation against the caller's _current_ role: a viewer's mutation is returned as
  `rejected / insufficient_role` (the outbox keeps it visible; it is never lost silently). Services are the same as REST,
  so validation, activity records and `serverSeq` are identical.
- Rejection codes: `validation_error, insufficient_role, entity_not_found, list_not_found, invalid_reference, id_exists,
limit_reached, list_deleted, equivalent_item_unit_mismatch, mutation_id_reuse, internal_error`. Retryable ones
  (`entity_not_found, list_not_found, invalid_reference, internal_error`) are not recorded: they typically mean a
  dependent mutation arrived before its create (out-of-order batch) and can be resent unchanged.
- An item `create` merged into an equivalent item returns `conflict_resolved` with a `change.id` different from
  `entityId`; the client replaces its local id.

## Conflict rules (`packages/sync/src/merge.ts`)

Each entity is a set of independent field groups (item: `name`{name,catalogId,iconKey}, `quantity`{quantity,unit},
`note`, `category`, `rank`, `check`, `deleted`; list: `name, rank, archive, deleted`). Every group stores a stamp
`{t, d, v}`: hybrid-logical-clock time, device id, entity version at last change (`items.fieldMeta`).

1. Different groups merge. The same group is last-writer-wins by stamp `(t, d)` — a total order independent of arrival
   order (the device id is the deterministic tiebreak). `clientTime` must come from `HybridClock` (monotonic, advanced
   by observed `serverTime`); the server clamps it to at most 5 minutes ahead of its own clock. REST writes use the
   server wall clock.
2. Quantity is never silently lost: if the quantity group changed since `baseVersion` and the units match, the larger
   quantity wins (commutative). Different units fall back to rule 1.
3. Check/uncheck, delete/restore are LWW registers of their group; repeating the current state is a no-op that still
   advances the stamp, so outcomes do not depend on arrival order.
4. A tombstone wins over edit/move/check of the same entity; only a `restore` with a later stamp revives it.
5. Ranks are fractional indexes (`rank.ts`); equal or invalid ranks fall back to the id, so clients converge on order.
6. `conflict_resolved` is returned whenever the group changed concurrently or an operation was superseded
   (`incoming_won | incoming_lost | max_quantity | tombstone_wins`).

## Pull `GET /api/v1/sync/pull?cursor=&limit=`

Returns `{changes, cursor, hasMore, serverTime}`: current state of all entities with `serverSeq > cursor` (including
tombstones), ordered by `serverSeq`, at most `limit` (default 200, max 500). The cursor is an opaque decimal string.
All tables are read in one `REPEATABLE READ` snapshot, and the cursor only advances to the last _delivered_ seq (or to
the committed head when drained), so concurrent writers cannot cause a skipped change. Everything in a household is
readable by every member, so there is no further filtering; favorites and other personal data are not synced.

`410 resync_required` when `cursor != 0` and `cursor < household_seq.purgedThroughSeq` (retention purged tombstones the
client may not have seen) or the cursor is ahead of the server. The client then fetches the snapshot, replaces its
replica by id (no duplicates) and re-applies still-pending outbox mutations.

## Snapshot `GET /api/v1/sync/snapshot`

Live (non-tombstoned) lists, items, categories and category orders plus the `cursor` to continue pulling from, all read
in one snapshot.

## WebSocket `GET /api/v1/ws` (OT-016)

Browser-safe: long-lived credentials never appear in the URL.

- Subprotocol `opentrolley.v1` is required. Authentication, in order:
  1. `Sec-WebSocket-Protocol: opentrolley.v1, bearer.<access token>` (mobile / non-browser).
  2. Session cookie: only with an `Origin` header that is allowed (`PUBLIC_URL` origin plus `WS_ALLOWED_ORIGINS`; with
     neither configured, the origin host must equal the request `Host`). Missing or foreign Origin: HTTP 403
     (cross-site WebSocket hijacking protection).
  3. No credentials: send `{"type":"auth","token":"<access token>"}` within `WS_AUTH_TIMEOUT_SECONDS` (default 10) or the
     socket closes with 4408.
     Invalid handshake credentials get HTTP 401 before the upgrade.
- Server messages (JSON, bounded): `{"type":"hello","protocol":1,"householdId","serverSeq","heartbeatSeconds"}` after
  authentication; `{"type":"changed","householdId","serverSeq"}` after any committed change in the household (coalesced
  over 50 ms, carries no entity data or names); `{"type":"pong"}`; `{"type":"closing","reason"}` before a server close.
  On any hint, hello or reconnect the client pulls over REST.
- Client messages: `{"type":"ping"}` (answered with pong), `{"type":"auth",...}`. Max frame 4 KiB; more than
  `WS_MESSAGE_LIMIT` (default 30) messages per 10 s closes the socket with 4429.
- Heartbeat: protocol-level pings every `WS_HEARTBEAT_SECONDS` (30); sockets that miss a pong are terminated.
- Limits: at most `WS_MAX_CONNECTIONS_PER_USER` (8) sockets per user; opening another evicts the oldest (4409).
- Re-authentication: events `access.changed` (session revoked, logout, password change, account disabled, member removed,
  role change, ownership transfer, recovery) trigger an immediate check of the user's sockets; a full re-check also runs
  every `WS_REVALIDATE_SECONDS` (60). Close codes: 4401 session invalid/expired/disabled, 4403 membership removed, 4001
  role changed (reconnect to re-authenticate).
- Clients reconnect with exponential backoff and jitter and pull after every (re)connect.

Server side, mutations emit a typed in-process `sync.changed` event after commit (`backend/src/events.ts`); the WebSocket
gateway is its subscriber. Handler errors never affect the request.

## Retention interaction

Retention cleanup must bump `household_seq.purgedThroughSeq` (monotonically, to the highest purged tombstone seq) in the
same transaction that deletes tombstones. `sync_mutations` rows may be deleted after the longest supported offline period.

## Not covered / manual verification

Real-device offline/reconnect behaviour and a 50-device load test are not automated here; the gateway has bounded
payloads, per-user connection caps, per-socket rate limits and a single timer set, and can be load-tested with the `ws`
package against a running server.
