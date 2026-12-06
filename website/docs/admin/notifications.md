---
title: Notifications and push
description: Web Push (VAPID), Expo push for iOS and Android, privacy and troubleshooting.
---

# Notifications and push

OpenTrolley can notify household members about changes to shared lists. Push is
**best effort and optional**: lists, sync and the activity feed work fully with
notifications denied, delayed or disabled (NOTIFY-09).

## What is sent

| Event type       | Triggered by                                 |
| ---------------- | -------------------------------------------- |
| `item_added`     | item created or merged into an existing item |
| `item_changed`   | item edited or deleted                       |
| `item_checked`   | item checked, unchecked or restored          |
| `list_cleared`   | completed items cleared                      |
| `list_removed`   | list archived or deleted                     |
| `member_changes` | a member joined (sent to owners/admins only) |

Reorders and moves (items, lists, categories) never notify. Users configure a
global switch and each type individually (`GET/PUT /api/v1/notifications/preferences`);
an event type that is switched off is never queued for that user.

- **Own actions never notify the actor** (NOTIFY-02).
- **Collapse window** (NOTIFY-03): all changes to one list for one recipient
  within `NOTIFY_DEBOUNCE_SECONDS` (default 60) become one notification such as
  "3 items added" or "5 changes". The window starts at the first change.
- **Failures never block mutations.** Notifications are derived from the
  committed activity log after the request has finished. Deliveries live in the
  `notification_deliveries` table (an outbox), so a restart loses nothing.
  Transient failures are retried with exponential backoff (30 s, 60 s, ...) up
  to `NOTIFY_MAX_ATTEMPTS` (default 5), then marked `failed` (visible in
  `/api/v1/admin/status`). Finished rows are deleted after 7 days (by the worker and by the hourly
  `auth-cleanup` job). Several server instances may run: a delivery is claimed
  atomically (only one instance sends it); a crashed claim is retried after 5 min.
  Queued deliveries are re-checked at send time: removed or disabled members and
  revoked/expired sessions receive nothing.
- Nothing is queued for users without a push registration.

## Payload (minimum content, NOTIFY-08)

A payload contains the list name as title, a generic count line as body and an
opaque `data` object (`{ v, kind, listId, counts, server? }`). `server` is the
origin of the configured `PUBLIC_URL` (scheme, host, port; no path) and is only
present when `PUBLIC_URL` is set; the mobile app uses it to open the right
server profile when several are signed in. Item names appear in the
body only if the recipient enabled `includeNames` (at most three names). Notes,
quantities, e-mail addresses, passwords, session/invitation/recovery tokens and
links are never included. The list name and (optionally) item names do pass
through the push vendors listed below.

## Web Push (self hosted apart from the browser vendor)

- VAPID keys come from `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`
  (a `mailto:` or https URL; defaults to `PUBLIC_URL` when it is https). Without
  them a key pair is generated once on first start and stored in the settings
  table; the private key is a write-only secret and never returned by the API.
  Changing keys invalidates existing browser subscriptions.
- `GET /api/v1/push/web/vapid-public-key`, `POST /api/v1/push/web/subscriptions`
  (endpoints must be https on an allowlisted push service, see "SSRF guard"; at most `PUSH_MAX_REGISTRATIONS_PER_USER`, default 10,
  per user), `DELETE /api/v1/push/web/subscriptions/{id}`.
- Messages carry a TTL of 24 h, urgency `normal` and a per-list `Topic` so a newer
  message replaces an undelivered older one. Subscriptions answered with 404/410
  are removed.
- Data flow: your server -> the browser vendor's push service (Google FCM, Mozilla,
  Apple) -> the browser. The payload is end-to-end encrypted to the browser
  (RFC 8291); the vendor sees only metadata (endpoint, size, timing).

### SSRF guard for subscription endpoints

The server POSTs to the endpoint a client registers, so an arbitrary URL would
let a user probe internal hosts (cloud metadata, databases, admin ports).
Endpoints are therefore checked against a host **allowlist** at registration and
again before every send (rows that no longer match are deleted unsent): https
only, no credentials, no IP literals, port 443 unless the entry says otherwise.
Default: `fcm.googleapis.com`, `updates.push.services.mozilla.com`,
`*.push.services.mozilla.com`, `*.notify.windows.com`, `web.push.apple.com`.
Override with `PUSH_ENDPOINT_ALLOWLIST` (comma separated; `*.example.com`
wildcards need at least one extra label; `host:port` for non-443). The override
replaces the defaults, so list every push service you want to support.
Redirects are not followed by the sender. Registration endpoints are rate limited
(30 per minute per user), keys are validated (P-256 point, 16-byte auth secret).

## Web client (PWA)

- **Settings, Notifications**: global switch, one switch per event type, `includeNames`
  (all via `GET/PUT /api/v1/notifications/preferences`) and "Enable push on this device".
- Enabling asks the browser permission, fetches the VAPID key, calls
  `pushManager.subscribe({ userVisibleOnly, applicationServerKey })` and registers the
  subscription (`POST /api/v1/push/web/subscriptions`). The registration id is kept in
  `localStorage` so it can be deleted. If the server's VAPID key changed, the old browser
  subscription is dropped and a new one is made. Denied permission, unsupported browsers
  and iOS Safari outside an installed PWA each show an explanatory hint.
- **Sign-out** deletes the registration and unsubscribes the browser before the session ends.
- The service worker (`web/src/sw.ts`, vite-plugin-pwa `injectManifest`) precaches the app
  shell (navigation fallback denies `/api`, `/admin`, `/healthz`, `/readyz`, `/metrics`),
  shows pushes (`tag` = list topic, `renotify: false`) and opens `/lists/<id>` on click.
  Display/click logic lives in `web/src/push/swLogic.ts` (unit tested).
- Manual check: Chrome/Firefox over HTTPS or localhost; iOS 16.4+ only after "Add to Home Screen".

## Expo Push (iOS/Android) - external dependency (NOTIFY-05)

Native apps receive push through the **Expo Push Service**, which relays to
Apple (APNs) and Google (FCM). Expo, Apple and Google therefore receive the
payload above (title, body, `data`) in readable form plus the device token.
This is the only external call in ordinary operation and happens **only if at
least one device has registered an Expo token**; a server without mobile
registrations never contacts Expo.

- `POST /api/v1/push/expo/registrations` (`token`, `deviceId`, optional
  `platform`), `DELETE /api/v1/push/expo/registrations/{id}`. Registration is per
  user and device on this server; each server profile in the mobile app registers
  independently (NOTIFY-06). Tokens are never global identities and never logged.
- **Mobile client** (details and device checklist in [Mobile app](/developers/mobile)): the app asks for the OS permission only after the user opts in on the Notifications screen of a server, registers and re-registers (token rotation, sign-in) per profile, unregisters on sign-out, profile removal and opt-out, and exposes the global/per-event/`includeNames` preferences. Taps open the list of the matching stored profile. Builds need an EAS project (`EAS_PROJECT_ID`) and, on Android, Firebase credentials; without them push is disabled in the app with an explanation.
- `EXPO_ACCESS_TOKEN` (optional, secret) is needed only if "enhanced push
  security" is enabled for your Expo project.
- Messages are chunked per the Expo SDK. Tickets are stored and receipts are read
  15 minutes later; `DeviceNotRegistered` (ticket or receipt) deletes only that
  registration (NOTIFY-07). Processing is idempotent.

## Revocation (AUTH-10)

Registrations are bound to the creating session. Logging out, revoking a session,
disabling or removing a member, a password change (other sessions), account
recovery, refresh-token reuse detection, or an expired/revoked session (hourly cleanup)
deletes the corresponding registrations.

## Disabling

- Per user: the global switch in preferences, or unsubscribe the device.
- Server wide: `NOTIFICATIONS_ENABLED=false` stops the pipeline, rejects
  registrations (503 `push_not_configured`) and sends nothing.
- Mobile push only: simply do not register devices (users decline the OS
  permission); no Expo traffic occurs.

## Configuration

| Variable                          | Default  | Meaning                                    |
| --------------------------------- | -------- | ------------------------------------------ |
| `NOTIFICATIONS_ENABLED`           | `true`   | Master switch                              |
| `NOTIFY_DEBOUNCE_SECONDS`         | `60`     | Collapse window                            |
| `NOTIFY_WORKER_INTERVAL_SECONDS`  | `5`      | Delivery worker poll interval              |
| `NOTIFY_MAX_ATTEMPTS`             | `5`      | Delivery attempts before `failed`          |
| `PUSH_MAX_REGISTRATIONS_PER_USER` | `10`     | Cap for web subscriptions and Expo devices |
| `PUSH_ENDPOINT_ALLOWLIST`         | built-in | Allowed Web Push hosts (see SSRF guard)    |
| `VAPID_*`, `EXPO_ACCESS_TOKEN`    | unset    | See above (also editable in admin)         |

## Troubleshooting

- `GET /api/v1/admin/status` -> `push` shows configuration, registration counts and
  pending/failed deliveries.
- Web push needs HTTPS (or localhost) and a user permission grant; iOS Safari
  requires the PWA to be installed to the home screen.
- Nothing arrives: check the recipient is not the actor, the event type is enabled,
  and the collapse window has elapsed.
- Manual verification with real devices (Expo/APNs/FCM, browser vendors) is part
  of the release checklist; automated tests use mocked providers.
