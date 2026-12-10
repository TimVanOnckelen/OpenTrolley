# OpenTrolley mobile app (Expo)

The mobile app lives in `mobile/` (Expo SDK 58, React Native, `expo-router`, TypeScript). This document covers running it, how server profiles and authentication work, the setup QR format, and the real-device checklist required by the OT-018 acceptance criteria.

## Running

```bash
npm ci                                   # from the repo root
npm run build -w @opentrolley/api-client # Metro resolves the workspace package from dist/
npm run start -w @opentrolley/mobile     # = expo start
```

- **Expo Go**: scan the dev-server QR with Expo Go (iOS/Android). `expo-camera`, `expo-secure-store` and `expo-router` all work in Expo Go.
- **Dev client / native builds**: `npx expo prebuild` then `npx expo run:ios` / `npx expo run:android` in `mobile/`, or build a development client with EAS. Use this for the final real-device pass, because Expo Go uses its own bundle id, keychain access group and camera permission string.
- A local server on plain `http://` (for example `http://192.168.1.20:3000`) is allowed on the LAN. On Android 9+ cleartext traffic is blocked in release builds unless `usesCleartextTraffic` is enabled; the dev client permits it. For release use https behind a reverse proxy.

Quality gates: `npm run typecheck -w @opentrolley/mobile` (also the `build` script, to keep CI fast) and `npm test -w @opentrolley/mobile` (Vitest, pure TypeScript modules with mocked secure storage; no React Native runtime needed).

## Architecture

| Area              | Location                                                                | Notes                                                                                                                     |
| ----------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Pure logic        | `mobile/src/core/*`                                                     | URL validation, QR parsing, profile store, namespacing, health probe, token manager, API wiring, i18n (tested)            |
| Platform adapters | `mobile/src/platform/storage.ts`                                        | `expo-secure-store` (secrets) and AsyncStorage (non-secret data)                                                          |
| State/context     | `mobile/src/state/AppProvider.tsx`                                      | Active profile, per-profile API/token runtime, theme and language preferences                                             |
| UI and routes     | `mobile/src/ui`, `mobile/app`                                           | Tabs (Lists, Activity, Settings), `server`, `scan`, `login`, `sessions`, `list/[id]` (+ `shop`, `activity`, `categories`) |
| Data access       | `mobile/src/core/repository.ts`, `restRepository.ts`, `mobile/src/data` | `ListsRepository` interface, REST implementation, TanStack Query hooks with optimistic updates (see below)                |
| Theme             | `mobile/src/theme/tokens.ts`                                            | Light/dark/system; single adapter point for `@opentrolley/design-tokens/native`                                           |

### Server profiles

A profile is `{ id, name, url, createdAt, insecure }`. Adding a server (manually or via QR) does:

1. **Validate URL**: `https://` is required. `http://` is only accepted for `localhost`, loopback, RFC1918 ranges, link-local and `.local`/`.lan` names, and the user must confirm an explicit warning. Credentials in the URL, other schemes and malformed input are rejected with actionable messages.
2. **Probe** `GET /api/v1/health`: distinguishes unreachable, timeout, "answers but is not OpenTrolley" (wrong body/404/HTML), server error, and incompatible API version. The body must be `{ "status": "ok" }`; if it carries an optional `apiVersion` (e.g. `"1"`/`"1.2"`) its major must be in `SUPPORTED_API_MAJORS` (`[1]`), otherwise the server is reported incompatible. A missing `apiVersion` is treated as compatible because the `/api/v1` prefix already pins the major version.
3. Persist the profile; the first profile becomes active. Duplicate URLs are refused. Profiles can be renamed, switched and removed.

### Per-profile isolation

Everything belonging to a profile is stored under `ot.<profileId>.<scope>[.<name>]` (characters restricted to what secure-store accepts):

- secure store: `ot.<id>.auth.access`, `ot.<id>.auth.refresh`
- non-secret store: `ot.<id>.outbox`, `ot.<id>.syncCursor`, `ot.<id>.catalog`, `ot.<id>.push`

`createProfileStorage(kv, profileId)` exposes typed accessors (`outbox`, `syncCursor`, `catalog`, `push`) for the upcoming sync/catalog/push work, so no feature can accidentally use an un-namespaced key. **Removing a profile** persists the removal first, then deletes its secrets and every key under its prefix (and performs a best-effort server logout).

### Authentication

Mobile uses bearer access tokens plus rotating refresh tokens (AUTH-11); tokens only ever live in platform secure storage (Keychain / Keystore) plus an in-memory access token.

- `TokenManager` (per profile) refreshes ahead of expiry, shares a single in-flight refresh between concurrent requests (so a rotated refresh token is never replayed), persists the rotated refresh token before using the new access token, and signs the profile out when the server rejects the refresh token. Transient/network failures keep the tokens.
- The bearer middleware (`openapi-fetch`) attaches `Authorization: Bearer ...` and, on a `401`, refreshes and retries the request once.
- Screens: login, Settings (sign out per server) and **Devices and sessions** (list and revoke; revoking the current session signs the device out).

Endpoints assumed by the mobile client (declared locally in `mobile/src/core/api.ts` as `MobileAuthPaths` until the generated `@opentrolley/api-client` schema covers them; reconcile when the backend contract lands):

| Method and path                     | Request                                              | Response                                                                      |
| ----------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------- |
| `POST /api/v1/auth/login`           | `{ email, password, deviceName?, client: "mobile" }` | `{ accessToken, refreshToken, expiresIn, user? }`                             |
| `POST /api/v1/auth/refresh`         | `{ refreshToken }`                                   | `{ accessToken, refreshToken, expiresIn }` (old refresh token is invalidated) |
| `POST /api/v1/auth/logout`          | `{ refreshToken? }`                                  | `204`                                                                         |
| `GET /api/v1/auth/sessions`         | -                                                    | `{ sessions: [{ id, deviceName, createdAt, lastUsedAt, current }] }`          |
| `DELETE /api/v1/auth/sessions/{id}` | -                                                    | `204`                                                                         |

## Lists, items and shopping (OT-019)

Screens only talk to the `ListsRepository` interface (`mobile/src/core/repository.ts`) through the hooks in `mobile/src/data/hooks.ts`. Today it is implemented over REST (`restRepository.ts`, bearer client of the active profile). The offline layer (issue #20: SQLite + outbox) replaces the implementation in `DataProvider` without touching screens. The query cache is recreated per server and per sign-in, so data never leaks between servers or accounts.

- **Lists tab**: active/archived, create, rename, move up/down reorder, archive (undo), delete (confirm + undo). Viewers get a read-only notice and no mutating controls.
- **List detail** (`app/list/[id]`): quick add with debounced server suggestions merged with instant on-device catalog hits (`core/suggestions.ts`), favorites/recents chips, the equivalent-item (409) merge/duplicate dialog (`core/duplicate.ts`), inline quantity +/-, check with haptics, category-grouped or flat view, item reorder with move up/down buttons (accessible alternative to drag), item editor bottom sheet, completed section (tap to restore, clear completed with undo), per-list category order screen.
- **Shopping mode** (`list/[id]/shop`): large targets, unchecked items first in category order, recently completed, 5 s polling, optional keep-awake switch (`expo-keep-awake`, released on leaving).
- **Activity** (tab and per list): cursor pagination (infinite scroll plus a "Load more" button).
- Catalog icons are original SVGs from `@opentrolley/catalog`, rendered with `react-native-svg` (`SvgXml`); they are decorative (hidden from screen readers).
- `@opentrolley/catalog` and `@opentrolley/sync` are consumed from source via `tsconfig` paths, the Vitest aliases and the Metro resolver in `metro.config.js`. `npx expo export --platform android` bundles successfully.
- Pure logic with Vitest tests: `core/items.ts` (grouping, sorting, placement, quantity stepping), `core/suggestions.ts`, `core/duplicate.ts`, `core/activity.ts`, `core/restRepository.ts` (error mapping).

## Offline synchronization (OT-020)

Lists and items work without a connection. The app never reads the network for list data: screens read the local
**SQLite replica**, and edits go to a persistent **outbox**.

- **Storage** (`src/core/sync/replica.ts`): one database file per server profile (`opentrolley-<profileId>.db`, expo-sqlite)
  with lists, items, categories, category-order overrides, cursor, device id, cached user and favorites/suggestions, and the
  outbox table. The file records its profile id and server URL and refuses to open for another one. Removing a server or
  signing out deletes the file.
- **Reads** are the replica plus the still-unsynced outbox mutations replayed in order (`overlay.ts`), so a rejected or
  resynced mutation needs no undo: it simply stops being replayed. Quick add parses and matches the catalog on the device
  and asks about equivalent items offline exactly like online.
- **Writes** (`offlineRepository.ts`) are persisted in the outbox (idempotent `mutationId`s, hybrid logical clock times from
  `@opentrolley/sync`), then the engine pushes them in order. Category order, favorites and activity are not part of the push
  protocol: they use REST while online and fail with "needs a connection" offline (favorites/suggestions show the last cached copy).
- **Engine** (`engine.ts`): push, then pull from the stored cursor; `410 resync_required` fetches a snapshot, replaces the
  replica by id and keeps the outbox. Failures retry with exponential, jittered backoff. A 401 renews the token once; a dead
  refresh token makes the app read-only ("session expired", outbox kept, edits resume after sign-in); a 403 means access was
  revoked (read-only until the user presses "Try again").
- **Triggers** (`platform/syncRuntime.ts`): WebSocket hints (`ws.ts`: bearer in `Sec-WebSocket-Protocol`, reconnect with backoff
  and jitter, token renewed before every connect, closed in the background, reopened in the foreground), app foreground,
  NetInfo reconnect, a 45 s safety poll (5 min while the socket is open) and every local edit.
- **Isolation**: the engine, store and transport are bound to one `(profileId, baseUrl)`; construction throws if they disagree,
  and `SyncManager` closes the previous session (late responses are discarded) before opening the next. Credentials are only
  ever read from the active profile's token manager.
- **Replica bound to its user**: a replica survives a session expiry (read-only, outbox kept), so another account can sign in
  on top of it. The app records the signed-in user id at login, before syncing resumes, and the replica remembers its owner.
  Before every cycle the engine compares them: on a mismatch it wipes the previous user's server data, hides their unsent
  changes, refuses edits and sends nothing ("another account's unsent changes are on this device"). The new user can discard
  those changes; if the original user signs in again instead, they are pushed. A cycle that was already in flight when the
  session expired sends no further request (every block bumps an auth epoch that each request checks before it is sent), so
  a request is never sent with the next account's token.
- **UX**: rows show "Saving" or "Not saved"; a banner above data screens shows offline/pending, rejected changes (try again or
  dismiss), "refreshed from the server" after a resync, expired session (sign in) and revoked access. Signing out or removing
  a server with unsynced changes asks whether to sync first or discard.
- Pure TypeScript logic is covered by Vitest with a real SQLite (`node:sqlite`) behind the same adapter interface
  (`src/core/sync/*.test.ts`): offline queue and flush, restart from disk, 410 resync, rejection, token expiry during push,
  revoked access, profile-switch isolation, another user signing in on a kept replica (also with a cycle in flight) and
  WebSocket reconnect.

## Setup QR format

```
opentrolley://server?url=<url-encoded server URL>&name=<url-encoded display name>
```

- `url` (required): the server's public base URL, e.g. `https://trolley.example.com` (a sub-path is kept).
- `name` (optional): suggested profile name, max 60 characters.
- **No secrets.** The payload never contains tokens, passwords, owner credentials or invite secrets (INST-08). The parser refuses (`contains_secret`) any parameter whose name looks like a credential (`token`, `secret`, `pass*`, `key`, `code`, `invite`, `auth`, ...), embedded user info, URL fragments, and rejects any parameter other than `url`/`name`. A future separate invite QR flow must use a different path (not `server`).
- Scanning (or opening the same URI as a deep link; the app registers the `opentrolley` scheme) only **prefills** the add-server form; the user still confirms, and the URL goes through the same validation and health probe as manual entry.
- `buildSetupQr(url, name?)` in `mobile/src/core/qr.ts` produces the payload for the server/admin side.

## Real-device manual test checklist (OT-018 acceptance)

The acceptance criterion "iOS and Android critical onboarding/authentication flows pass on real devices" cannot be verified by CI. Run this on at least one physical iPhone and one physical Android phone (dev client or release build), against a reachable OpenTrolley server (HTTPS) and a second server:

1. **Install/launch**: app starts, Lists tab shows the "Connect to a server" empty state. Light/dark follows the system; explicit Light/Dark/System choices work; safe areas are respected on notch/gesture-bar devices; EN and NL switch immediately.
2. **Manual add (https)**: enter the server URL without scheme -> added after the health probe; name defaults to the host; you land on login.
3. **Error paths**: typo host -> unreachable message; wrong port -> timeout/unreachable; a normal website URL -> "does not look like an OpenTrolley server"; `http://` public host -> refused; `http://` LAN address -> explicit warning then add; airplane mode -> actionable error.
4. **QR**: scan a valid setup QR -> form prefilled with URL/name; scan a random QR and a QR containing `token=...` -> refused with a clear message; deny camera permission -> permission screen with retry; open the `opentrolley://server?url=...` URI from the OS (Notes/Safari/adb `am start`) -> add screen prefilled.
5. **Login**: wrong password -> clear error; correct credentials -> Lists tab shows signed-in state.
6. **Secure storage**: after force-quit and relaunch the session persists without re-entering a password. (Android: inspect that no token appears in plain-text app data / AsyncStorage; iOS: not present in unencrypted backups.)
7. **Token refresh**: let the access token expire (or shorten its TTL on a test server), then open Devices and sessions -> request succeeds transparently; the server shows a rotated refresh token and the old one is rejected.
8. **Sessions**: list shows this device as "This device" and other logins; revoke another device (it is signed out there); revoke this device -> returns signed out.
9. **Multiple servers**: add a second server, sign in to both, switch active server; confirm lists/credentials never mix. Rename a server.
10. **Remove**: remove a server -> confirmation; afterwards re-adding it requires login again, and (once sync lands) its outbox/cursor/catalog/push data are gone while the other server is untouched.
11. **Accessibility**: VoiceOver/TalkBack read button and field labels; error/warning notices are announced and include a text marker, not only colour; touch targets >= 48dp; large font sizes do not clip.
12. Record device model, OS version, build type and any deviations in the OT-018 issue.

## Real-device manual test checklist (OT-019 acceptance)

Run on one physical iPhone and one Android phone against a server with an owner and a viewer account (HTTPS):

1. **Lists**: create a list, rename it, reorder two lists with the arrow buttons, archive (Undo restores) and restore from the Archived tab, delete (confirmation, Undo restores). Pull to refresh works. Server unreachable -> error state with retry.
2. **Quick add**: type `2 kg apples` -> suggestions with icons appear after a short pause; tap one -> item added with quantity/unit and a success snackbar; repeat the same -> equivalent-item dialog offers merge/separate; try a different unit -> only "Add as separate item". Dutch locale: `melk`, `2 stuks tomaten` and typos match like the PWA. Favorites/recents chips show when the field is empty.
3. **Item row**: check/uncheck gives haptic feedback and moves the item to Completed; `-`/`+` change the quantity (never below 1); the row shows "Saving" briefly; turning on airplane mode and checking an item rolls back with an error snackbar.
4. **Editor sheet**: open an item, change name, quantity (comma and dot), unit, category, note, icon; save. Add to favorites. Delete -> Undo restores. Keyboard never hides the focused field; sheet respects the home indicator.
5. **Completed**: tap a completed item to put it back; Clear completed shows a count and Undo restores all.
6. **View**: By category follows the list's category order; Flat shows manual order; Reorder items uses move up/down and persists after reload. Category order screen: move categories, "Reset to household order".
7. **Shopping mode**: large rows, unchecked first by category, recently completed at the bottom; progress text updates; toggling Keep screen on stops auto-lock and releases when leaving the screen; changes from another device appear within ~5 s.
8. **Activity**: tab and per-list feed show localized sentences; scrolling to the end loads the next page; "Load more" works; unknown actions show a generic line.
9. **Viewer account**: all lists show the read-only notice; no create/rename/delete/quick add/check/quantity controls; shopping mode is read-only; editor opens read-only.
10. **Archived list**: shows the archived notice and no editing controls.
11. **Accessibility/appearance**: VoiceOver/TalkBack announce checkbox state, +/- labels with item names, snackbar messages; with the largest system font and display size nothing is clipped and rows grow; Reduce Motion disables sheet slide animations; light, dark and system themes are legible; landscape keeps content inside safe areas.
12. **Servers**: switch to another server profile -> lists/items of the previous server never appear.

## Real-device manual test checklist (OT-020 acceptance)

Use two devices (or a device plus the PWA) on the same household, HTTPS server, owner and viewer accounts. Record device,
OS, build and deviations in the OT-020 issue.

1. **Offline shopping**: open a list online, enable airplane mode, force-close and reopen the app: lists and items still load
   immediately. Check/uncheck items, change quantities, add items by quick add (including an equivalent item: the merge/separate
   dialog still appears), rename/archive/delete a list, reorder items. Rows show "Saving", the banner says how many changes wait.
   Category order, adding a favorite and the activity feed say they need a connection.
2. **Reconnect**: turn airplane mode off with the app open and in the foreground: pending changes disappear within seconds,
   the other device/PWA shows them, and their changes appear on the phone. Repeat with only Wi-Fi toggled and with the server
   stopped and started again (retries back off, no tight loop).
3. **Convergence**: edit the same item on two devices while one is offline (e.g. quantities, check on one and delete on the
   other); after reconnect both devices and the PWA show the same state (see [sync protocol](./sync-protocol.md) conflict rules).
4. **Process death**: with unsynced changes, swipe the app away (or force stop on Android) and reopen offline: the changes are
   still shown as pending; go online: they sync exactly once (no duplicate items).
5. **Background/foreground**: background the app for several minutes while another device edits; on return the data refreshes
   without a manual pull, and the WebSocket reconnects (check the server log for one socket per device, none while in background).
6. **Revoked access**: while the phone has unsynced changes, remove the member or lower the role to viewer on the server. The
   banner reports revoked access or the rejected changes ("you are not allowed to edit"), lists become read-only, rejected
   changes can be retried or dismissed, nothing is lost silently.
7. **Token expiry**: revoke the phone's session under Devices and sessions from another device (or let the refresh token expire).
   The app keeps showing cached lists read-only with "session expired" and a Sign in button; after signing in again the queued
   changes sync.
8. **Resync**: on the server purge old tombstones (retention) while the phone was offline for longer than the retention period:
   on reconnect the banner says the lists were refreshed, unsynced changes are still there and then sync.
9. **Sign-out and remove**: with unsynced changes, Sign out and Remove server warn with the number of changes; "Sync first"
   pushes them (while online), "Discard and continue" deletes them. After sign-out the replica is gone (re-login downloads again).
10. **Server profiles**: with two servers, make offline edits on server A, switch to B and back: A's changes stay pending and are
    only ever sent to A; B shows only its own data; server B's logs never show A's mutation ids.
11. **Rejected state**: make a change that the server rejects (e.g. edit an item that another device deleted and the server
    purged); the row shows "Not saved" and the banner offers Try again / Dismiss.
12. Check Dutch and English wording and VoiceOver/TalkBack announcements for the banner (it is an alert).

## Push notifications and build profiles (OT-022)

### How it works

- Settings -> a signed-in server -> **Notifications** shows an explanation of the data flow, then asks for the OS permission only when the user taps "Turn on push notifications". Nothing is requested at install or sign-in.
- Registration is **per server profile** (NOTIFY-06): the device's Expo push token is POSTed to that profile's `POST /api/v1/push/expo/registrations` (with an install-scoped random `deviceId`) and the registration id is stored under `ot.<profileId>.push`. A profile never talks to another profile's server, and the stored record is ignored if its server URL no longer matches.
- The token is re-registered on app start and whenever the OS rotates it (`addPushTokenListener`), for every signed-in profile that opted in. Signing in again re-registers (the server drops registrations with the session).
- Signing out, removing a server and "Turn off on this device" call `DELETE /api/v1/push/expo/registrations/{id}` and clear the local record; an unreachable server never blocks sign-out (the server also deletes registrations when the session ends).
- Preferences (global switch, per event type, `includeNames`) are the server's `GET/PUT /api/v1/notifications/preferences` for the signed-in user.
- Android uses the notification channel `lists`. Foreground notifications show as banners without sound.
- Tapping a notification (`data`: `{ v, kind, listId, counts }`) opens `/list/<listId>`. The target profile is chosen from stored profiles only: an optional `server` URL in the payload must match a stored profile; without it the target is unambiguous only when exactly one signed-in profile exists, otherwise the tap is ignored (the app just opens). If the profile is not signed in the login screen opens; a deleted list shows the normal "no longer exists" state. Logic and tests: `mobile/src/core/push.ts`.

### Push needs your own EAS project

Expo push tokens are issued per EAS project and Android additionally needs Firebase (FCM). The official build ships with its own project. **If you build the app yourself** (fork, self-hosted distribution) you need your own:

1. `eas init` in `mobile/` (or create the project on expo.dev) and set `EAS_PROJECT_ID` (EAS environment variable, or in your shell for local builds). `app.config.js` writes it to `extra.eas.projectId`.
2. Android: create a Firebase project, register the app id (`org.opentrolley.app`, or `.dev` for the development variant), download `google-services.json` and point `GOOGLE_SERVICES_JSON` at it (an EAS file variable works). Upload the FCM v1 service-account key with `eas credentials`.
3. iOS: an Apple Developer account; `eas credentials` creates the APNs key. Push does not work on free personal teams.

Without `EAS_PROJECT_ID` the app builds and runs normally; the Notifications screen explains that push is unavailable in this build and everything else (lists, sync, web notifications) keeps working.

### Build profiles

`mobile/app.config.js` extends `app.json`:

- `APP_VARIANT=development` gives bundle id / package `org.opentrolley.app.dev` and the name "OpenTrolley (dev)" so it installs next to the release app (`npm run android:dev` / `ios:dev` in `mobile/`; needs a dev client, push needs its own Firebase client).
- Version: `version` in `app.json` (semver) drives the iOS `buildNumber` and an Android `versionCode = SDKmajor * 10000000 + major * 10000 + minor * 100 + patch`, which only ever increases with the version.

`mobile/eas.json`: `development` (dev client, internal, dev variant), `preview` (internal), `production` (store) and `apk` (production as a sideloadable APK). `appVersionSource` is `local`. `expo-dev-client` is included, so Expo Go is only suitable for non-push work; push and the camera permission strings must be verified in a dev/preview/production build.

`npm run check:native-deps -w @opentrolley/mobile` (part of the mobile `build` script) fails when a native module is only installed transitively; add native packages with `npx expo install`, versions pinned to `expo/bundledNativeModules.json`.

### Privacy

Push is optional and off until the user enables it per server. When enabled, the server sends the notification (list name as title, a count line as body, optionally up to three item names if `includeNames` is on, plus `{ listId, kind, counts }`) to the Expo Push Service, which relays it to Apple (APNs) or Google (FCM); those three parties can read it, and they learn the device token. Notes, quantities, e-mail addresses and tokens are never included. The app sends no analytics and talks to Expo only through the OS push token fetch (`getExpoPushTokenAsync`). See [Notifications](/admin/notifications).

## Real-device manual test checklist (OT-022 acceptance)

Needs a physical device per platform and a server with `NOTIFICATIONS_ENABLED=true`; use a dev/preview build with a configured `EAS_PROJECT_ID`.

iOS (APNs via Expo):

1. Install a preview/production build (not Expo Go). Sign in, open Settings -> Notifications, read the explanation, tap "Turn on push notifications" and allow. Status shows "Push is on".
2. From a second user/browser add an item to a shared list; within about a minute (collapse window) a notification arrives with the list name. Own actions do not notify.
3. Tap it with the app killed, backgrounded and foregrounded: the list opens each time.
4. Deny the OS permission on a fresh install: the screen says notifications are blocked and offers "Open device settings"; enabling in system settings and returning works.
5. Reinstall/restore or wait for token rotation, relaunch: the server shows one registration for the device, not two.

Android (FCM):

1. Repeat 1 to 3 with a build that includes `google-services.json`. Check the "Shopping lists" channel exists in system settings. On Android 13+ the permission prompt appears when enabling.
2. Force-stop the app and send a change: the notification still arrives and the tap cold-starts into the list.

Both platforms:

- Two server profiles: enable on both, change a list on server A only; only A's notification arrives. Turn off on A: B still delivers. Removing profile A leaves B registered.
- Sign out: the registration disappears (admin status shows the count dropping) and nothing arrives afterwards. Revoke the session from another device: same.
- Toggle per-event types and "Show item names" and confirm the notification text changes after the next event.
- Build without `EAS_PROJECT_ID`: the screen explains push is unavailable, no crash.
- Tap a notification for a list deleted in the meantime: the app shows the "no longer exists" state, no crash.

## Accessibility, dynamic type and large lists

- Text scales with the OS font size up to 2x (`src/theme/fontScale.ts`, applied via `maxFontSizeMultiplier` on every `Text`/`TextInput`/button label); layout uses `minHeight`, wrapping and `flexShrink`, so rows grow instead of clipping.
- The quick-add row keeps the input shrinkable (`flex: 1`, `minWidth: 0`) and the Add button non-shrinking, so the button is never cut off at narrow widths (iPhone SE/mini) or large type.
- Shopping mode renders with a `SectionList` (windowed: `initialNumToRender` 12, `windowSize` 7), so lists with thousands of items stay responsive and memory stays low; list detail uses a `FlatList`.
- `src/a11y.audit.test.ts` statically checks role/label/state coverage; the manual VoiceOver/TalkBack checklist is in [accessibility.md](accessibility.md).

## Known gaps / follow-ups

- Auth endpoints are typed locally until the OpenAPI contract and generated client include them; `apiVersion`/`version` in the health response are optional and should be added by the backend.
- Colours live in `mobile/src/theme/tokens.ts` until `@opentrolley/design-tokens/native` is available.
- Catalog cache and push registration reuse the namespaced storage interfaces and arrive in later issues.
- Offline sync: a replica created by a build without user binding (development builds before 1.0.0) has no owner; the first account that signs in on it becomes the owner, even if a different account queued its unsent changes. Retryable rejections that never succeed stay pending (they are visible in the pending count). The activity feed has no offline cache. The expo-sqlite/NetInfo/WebSocket glue (`src/platform/syncRuntime.ts`) is only verified on device (checklist above).
- Item and list reordering uses move up/down buttons; long-press drag (needs `react-native-reanimated`) is not implemented.
- Shopping mode and the list detail still poll the local replica (5 s / 15 s) in addition to WebSocket hints, which is cheap because it never hits the network.
- OIDC sign-in on mobile is not part of this issue.
- Push taps: the server payload carries no server identifier, so with two or more signed-in profiles a tap cannot be attributed and is ignored (the app opens). Adding the server's public URL as `data.server` in the backend payload makes the mobile resolver match it to a stored profile (already implemented). Real-device push delivery is only verified through the checklist above.
