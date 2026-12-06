# Backup format (version 1)

An OpenTrolley JSON backup is one UTF-8 JSON document. It is designed to be readable and
migratable by hand (SPEC DATA-08). Create it with the admin UI (owner only), the
`POST /api/v1/admin/backup/export` endpoint or `node backend/dist/cli.js backup`.

## Envelope

```json
{
  "format": "opentrolley-backup",
  "formatVersion": 1,
  "appVersion": "1.2.3",
  "schemaMigration": "20261205195814_notifications_push",
  "catalogVersion": "1.0.0",
  "createdAt": "2026-12-05T20:00:00.000Z",
  "includesOidcLinks": false,
  "checksum": { "algorithm": "sha256", "value": "<hex>" },
  "data": { "...": "..." }
}
```

- `formatVersion` changes only when `data` changes shape. A server refuses a version newer than
  it knows and upgrades older versions through a chain of pure upgrade functions
  (`v -> v + 1`) before validating.
- `schemaMigration` is the newest applied database migration of the exporting server. A server
  refuses a backup whose migration is newer than its own.
- `checksum.value` is the SHA-256 (hex) of the **canonical JSON** of `{"meta": {...}, "data": ...}`
  where `meta` is all top-level fields except `checksum` and `data`. Canonical JSON has object
  keys sorted alphabetically (recursively), no whitespace, and the usual JSON string/number
  escaping. Any edit to the file, including the header, invalidates it. If you hand-edit a
  backup, recompute the checksum.
- The checksum detects accidental corruption only; it is **integrity, not authenticity**: anyone
  can edit a file and recompute it. Only passphrase-encrypted backups (AES-256-GCM,
  authenticated) detect deliberate tampering. Restore also caps JSON nesting depth (32), runs
  one restore at a time, and rejects truncated GCM tags and oversized scrypt parameters
  (N<=65536, r<=8, p<=2).

## `data`

Dates are ISO-8601 strings, sequence numbers (`serverSeq`) are decimal strings, quantities are
decimal strings. All ids are UUIDs.

| Key                       | Content                                                                         |
| ------------------------- | ------------------------------------------------------------------------------- |
| `household`               | `id`, `name`, timestamps                                                        |
| `users`                   | `id`, `email`, `displayName`, `role`, `disabledAt`, timestamps (no credentials) |
| `externalIdentities`      | OIDC `issuer`/`subject` mappings. Empty unless exported with `includeOidcLinks` |
| `categories`              | household categories incl. hidden/custom ones, `rank`, `version`, `serverSeq`   |
| `lists`, `items`          | lists and items including tombstones (`deletedAt`) and sync `fieldMeta`         |
| `listCategoryOrders`      | per-list category order overrides                                               |
| `favorites`, `recents`    | personal favorites and household learned recents                                |
| `activity`                | retained activity events                                                        |
| `notificationPreferences` | per-user notification preferences                                               |
| `settings`                | non-secret retention settings (`retention.*`) only                              |
| `sync`                    | `lastSeq` and `purgedThroughSeq` of the household sequence                      |

## Never included (SPEC DATA-02)

Password hashes, sessions, access/refresh tokens, invitation and recovery token hashes, OIDC
client secret and login state, Web Push subscriptions and keys, Expo push tokens and tickets,
VAPID keys, the Expo access token, `SESSION_SECRET`, notification delivery queue, sync
idempotency records and job history.

## Encryption

With a passphrase the file is instead:

```json
{
  "format": "opentrolley-backup-encrypted",
  "formatVersion": 1,
  "kdf": "scrypt",
  "kdfParams": { "N": 32768, "r": 8, "p": 1, "salt": "<base64>" },
  "cipher": "aes-256-gcm",
  "iv": "<base64>",
  "tag": "<base64>",
  "ciphertext": "<base64>"
}
```

The key is `scrypt(passphrase, salt)` (32 bytes). The plaintext is the complete plain backup
document above. The header fields are authenticated as GCM additional data
(`JSON.stringify([format, formatVersion, kdf, [N, r, p, salt], cipher, iv])`). A wrong
passphrase or any modification fails authentication.

## Restore semantics

- Only onto a fresh server (not yet set up): `POST /api/v1/setup/restore` or the CLI.
- Everything is validated first (format, version, schema, checksum, structure, references) and
  then written in one database transaction.
- Restored accounts have no passwords. The owner gets the password supplied at restore time;
  every other member needs an administrator recovery link. OIDC links are only recreated with an
  explicit opt-in. Sessions, push registrations and invitations do not exist after restore.
- The household sequence is advanced and the purge horizon raised to it, so every client
  holding an older sync cursor receives `resync_required` and re-downloads.
