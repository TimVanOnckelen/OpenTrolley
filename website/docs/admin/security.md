---
title: Security and privacy
description: Threat model, security controls and what is tested automatically.
---

# Security and privacy

Summary of OpenTrolley's threat model, the controls that implement it, what is
tested automatically, and a hardening checklist for self-hosters. To report a
vulnerability, use GitHub's private vulnerability reporting as described in
[SECURITY.md](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/SECURITY.md). Requirements: [SPEC section 8](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/docs/SPEC.md),
[5.2](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/docs/SPEC.md) and [5.3](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/docs/SPEC.md).

## Threat model (summary)

OpenTrolley is a small, private, self-hosted server for one household (no public
registration, no central directory). The server administrator is trusted: they
can read the database, and the first release is not end-to-end encrypted.

| Asset                                          | Threats considered                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Accounts and sessions                          | Credential stuffing/brute force, session theft or fixation, token replay, CSRF, XSS          |
| Household data (lists, items, notes, activity) | Cross-household access (IDOR), role escalation (viewer writing, editor administering), leaks |
| Invitation, recovery, OIDC and setup secrets   | Guessing, reuse, database disclosure, leakage into logs or URLs                              |
| Backups and exports                            | Unauthorized download, plaintext at rest, restore onto a live server                         |
| Privacy of members                             | Telemetry, third-party calls, PII in logs/metrics/push payloads                              |

Out of scope: a malicious server administrator, a compromised host or database,
rooted/jailbroken devices, and denial of service by a determined network
attacker (rate limits bound abuse; use your proxy/firewall for volumetric
attacks).

## Controls

### Authentication and sessions

- **Passwords**: Argon2id (19 MiB memory, 2 iterations, 1 lane, the OWASP
  minimum profile) with a password policy; unknown users cost the same hash time
  as known ones; sign-in errors never reveal whether an email exists. Hashes
  never appear in exports or logs.
- **Tokens**: session, refresh, invitation, recovery and OIDC state values are
  256-bit random (`crypto.randomBytes(32)`), stored only as SHA-256 hashes,
  expire, and are single-use where applicable (invitations may be multi-use by
  design).
- **Web sessions**: HttpOnly, `SameSite=Lax`, host-only, `Secure` plus the
  `__Host-` prefix when `PUBLIC_URL` is `https://`. Absolute lifetime
  (`WEB_SESSION_TTL_HOURS`, default 30 days) and idle timeout
  (`WEB_SESSION_IDLE_HOURS`, default 14 days). Mutating cookie requests need an
  `X-CSRF-Token` header (HMAC of the session id with the server secret).
- **Mobile sessions**: short-lived bearer access token (`ACCESS_TOKEN_TTL_MINUTES`,
  default 15) plus a rotating refresh token (`REFRESH_TOKEN_TTL_DAYS`, default
  90). Replaying a rotated refresh token revokes the whole session (theft
  detection). Bearer requests need no CSRF header because browsers do not attach
  them automatically.
- **Fixation**: a session id is always generated server-side on login, setup,
  invitation redeem and OIDC sign-in; a client-supplied cookie value is never
  adopted.
- **Revocation**: users list and revoke their own sessions; `POST
/api/v1/auth/logout-all` signs out every device (and removes push
  registrations); changing the password revokes all other sessions; recovering a
  password revokes all sessions of the account; owners/admins can revoke the
  sessions of members they manage; disabling or removing a member revokes
  everything and closes their WebSockets.
- **Mobile token storage contract**: refresh and access tokens live only in
  platform secure storage (iOS Keychain, Android Keystore via `expo-secure-store`)
  plus an in-memory access token; never in AsyncStorage, logs or backups of
  unencrypted app data. Rooted/jailbroken devices are out of scope. See
  [mobile.md](/developers/mobile).
- **Recovery** is administrator-assisted only: a single-use, expiring link that
  the admin shares manually; no email-based reset exists, so there is no reset
  oracle. **OIDC** (optional) uses authorization code + PKCE, requires a valid
  invitation to provision an account, and never links to an existing account by
  matching email alone.

### Authorization

- One central policy map ([`backend/src/modules/auth/policy.ts`](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/backend/src/modules/auth/policy.ts))
  gives the minimum household role per action (viewer < editor < admin < owner);
  every household route and every sync mutation is checked server-side.
- Every query is scoped by the caller's household. Objects of another household
  answer `404`, indistinguishable from a missing id. Owners are only managed via
  ownership transfer; admins can manage only editors and viewers.
- The WebSocket handshake enforces an `Origin` allowlist for cookie auth (no
  cross-site hijacking); long-lived credentials never appear in the URL; hints
  carry no entity data and clients re-pull over REST.
- **Test**: `backend/src/test/authz-matrix.test.ts` enumerates every route
  Fastify registers and fails when a route lacks a classification. For all of
  them it asserts: unauthenticated and garbage credentials give `401`; cookie
  auth without a valid CSRF token gives `403` on mutating routes; each role's
  access matches the documented policy (written independently of the policy
  file); every parameterised route answers `404` for another household's ids and
  leaves the foreign rows untouched.

### Transport, headers and CORS

- TLS is required in production and for all remote mobile use; terminate it at a
  reverse proxy ([deployment.md](deployment.md)). HSTS is sent only when
  `PUBLIC_URL` is `https://`.
- Helmet defaults plus a strict CSP on every response (web, admin, service
  worker, API): `default-src 'self'` (so scripts are same-origin files only; no
  inline or `eval` scripts), `connect-src 'self'`, `worker-src 'self'`,
  `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`,
  `form-action 'self'`. `style-src` allows `'unsafe-inline'` because React sets
  inline style attributes; it cannot execute script. Also `Referrer-Policy:
no-referrer`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Opener-Policy`
  and `Cross-Origin-Resource-Policy: same-origin`, and a `Permissions-Policy`
  that denies camera, microphone, geolocation, USB, payment and similar features.
- **No CORS**: the API is same-origin only; no `Access-Control-*` headers are
  ever sent. Native apps are not subject to CORS.
- API responses are `Cache-Control: no-store`; the service worker precaches only
  the app shell and never caches API responses.
- `TRUST_PROXY` defaults to `false`, so `X-Forwarded-*` is ignored unless you
  opt in (see the checklist).

### Abuse controls

Unauthenticated endpoints are rate limited per client address
(`LOGIN_RATE_LIMIT_MAX` per `LOGIN_RATE_LIMIT_WINDOW_SECONDS`, default 10 per
60 s): setup, restore, login, refresh, invitation preview/redeem, recovery
redeem, OIDC start and callback, and password change. Authenticated expensive or
write-heavy endpoints have **per-user** limits (backup export 10/min, manual job
runs 20/min, invitation and recovery link creation, push registration, suggestions,
sync 600/min), so one account cannot starve the rest of the household behind a
shared address and normal offline reconnects stay unaffected. Requests are
limited to 1 MiB (backup restore: `BACKUP_MAX_BYTES`), all input is validated
with zod, and database access is parameterized by Prisma. Both are covered by
`backend/src/test/hardening.test.ts`.

### Privacy

- **No analytics, crash reporting, advertising or phone-home.** An automated
  test (`backend/src/test/privacy.test.ts`) fails if any telemetry package enters
  the lockfile, if shipped source hardcodes a third-party host, or if Expo/Prisma
  toolchain telemetry is not disabled (`EXPO_NO_TELEMETRY=1`,
  `CHECKPOINT_DISABLE=1`).
- **Outbound calls** (all opt-in or operator-configured): your OIDC provider
  (only if `OIDC_*` is set); browser Web Push services (Mozilla, Google, Apple;
  only after a user subscribes; endpoints are checked against an allowlist to
  prevent SSRF); the Expo Push Service, relaying to Apple APNs and Google FCM
  (only after a device registers). Nothing else leaves the server during ordinary
  list/catalog use. Details: [notifications.md](notifications.md).
- **Push payloads are minimal** (list name, a generic count line, optionally up
  to three item names if the user enabled `includeNames`; never notes, emails or
  tokens). Web Push payloads are end-to-end encrypted to the browser; Expo, Apple
  and Google can read native payloads.
- **Logs** are structured and redacted: authorization/cookie/CSRF headers,
  passwords, tokens, push endpoints and keys are censored; query strings are
  dropped; token-shaped path segments (`/invite/<token>`, `/recover/<token>`) are
  masked; client IPs are not logged unless `LOG_CLIENT_IP=true`; Prisma error
  messages are reduced to their first line. A test drives a complete flow
  (setup, invite, login, refresh, lists/items/notes, push registration, recovery,
  password change, backup with passphrase) at `debug` level and asserts that no
  email, display name, password, token, note, item or list name appears.
  **Metrics** use bounded labels and no identifiers or content.
- **Local data**: the web app keeps an IndexedDB replica per user and origin;
  signing out wipes it and the cached session, and signing in as another user
  wipes the previous user's replica. The mobile app keeps a per-server replica,
  warns about unsynced changes on sign-out or server removal, and deletes it
  afterwards.
- **Leaving or removal** (member removed by an admin, or leaving voluntarily):
  all sessions are revoked, push registrations deleted, OIDC links removed, open
  recovery links revoked, the password hash is erased and the email is replaced
  by a non-routable placeholder, and the account is disabled. Authored items and
  activity keep the author's **display name** as a historical snapshot (SPEC
  MEM-08); this is the only personal data that remains, and it lives in the
  household's own database. To erase it completely, delete the household data by
  restoring a backup without it or by deleting rows in PostgreSQL as the operator.
  There is no central service holding copies.

### Backups

Export is owner-only, POST-only (so a passphrase never appears in a URL or log),
rate limited, `no-store`, and optionally encrypted with a passphrase (scrypt +
AES-GCM). Exports never contain password hashes, sessions, push tokens or
secrets; OIDC links are included only on request. Restore onto a server that has
users is refused. See [backup-format.md](/developers/backup-format).

## Dependencies and supply chain

- `npm audit --omit=dev` on this commit reports **no high or critical**
  advisories. The two high advisories that were reported (`effect` ReDoS and
  `deepmerge-ts` stack exhaustion) came from the Prisma 6 CLI's config loader
  (`@prisma/config`) and are neutralized with root `overrides`
  (`effect ^3.22.6`, `deepmerge-ts ^8.0.2`); Prisma schema generation and
  `migrate deploy` were verified. Remove the overrides once Prisma ships a
  release that depends on fixed versions.
- Remaining: 3 **moderate** `minimatch` advisories (ReDoS via glob patterns) in
  `@expo/fingerprint`, a build-time tool of the Expo CLI. They are not part of the
  server image and are only reachable through patterns in the developer's own
  project; accepted until Expo bumps the dependency (Renovate does not touch
  `mobile/`; upgrade Expo with `npx expo install` at the next SDK bump).
- CI runs GitHub dependency review on every PR (fails on high severity and
  non-permissive licenses); actions are pinned to commit SHAs; Renovate keeps
  dependencies current. Container image scanning is not yet automated: scan
  published images with `trivy image ghcr.io/timvanonckelen/opentrolley:<version>`
  before upgrading production.

## Hardening checklist for self-hosters

1. **TLS**: serve only over HTTPS (Caddy/nginx/Traefik or a tunnel) and set
   `PUBLIC_URL=https://...`; this turns on Secure `__Host-` cookies and HSTS.
   Never expose port 3000 directly to the internet.
2. **`TRUST_PROXY`**: leave `false` without a proxy. Behind exactly one proxy
   set `1`; set a hop count or the proxy's IP/CIDR list otherwise. A wrong value
   lets clients spoof their address (rate limits, session metadata) or collapses
   everyone onto the proxy's address. Make the proxy overwrite, not append to,
   `X-Forwarded-For`.
3. **Secrets**: keep `SESSION_SECRET` (or the generated file in `DATA_DIR`), the
   database password and backup passphrases out of Git; change the default
   `POSTGRES_PASSWORD`; do not publish the PostgreSQL port.
4. **Backups**: schedule exports, always use a passphrase, store them off the
   server, and test a restore. Treat unencrypted exports like the database.
5. **Metrics**: leave `METRICS_ENABLED=false` unless you scrape; if enabled, set
   `METRICS_TOKEN` (at least 16 random characters) and do not route `/metrics`
   through the public proxy.
6. **OIDC**: use an HTTPS issuer you control or trust, a confidential client
   secret kept in the environment, an exact redirect URI, and consider
   `LOCAL_LOGIN_ENABLED=false` once SSO works. Invitations are still required to
   create accounts.
7. **Members**: invite with the least role needed and short expiry; revoke unused
   invitations; use "sign out everywhere" and admin session revocation after a
   lost device; review members periodically.
8. **Logs**: keep `LOG_LEVEL=info`; leave `LOG_CLIENT_IP` off unless you need
   it; restrict who can read container logs.
9. **Updates**: pin `OPENTROLLEY_VERSION` to a release, watch GitHub releases and
   security advisories, back up before upgrading ([operations.md](operations.md)),
   and keep the host, Docker and PostgreSQL patched.
10. **Mobile**: only add servers you trust; use `https://` (the app refuses plain
    HTTP except for LAN addresses, with a warning); sign out or remove the server before handing a device on.

## Known limitations

- Administrators can read all household data (no end-to-end encryption).
- A stolen unlocked device with a signed-in session has full access until the
  session is revoked; use "sign out everywhere".
- `style-src 'unsafe-inline'` remains for React inline styles.
- Rate limits are per process (in memory); a restart resets counters.
- The Expo Push Service, Apple and Google see native push payloads.
