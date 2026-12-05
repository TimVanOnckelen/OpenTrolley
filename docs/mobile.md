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

| Area              | Location                           | Notes                                                                                                          |
| ----------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Pure logic        | `mobile/src/core/*`                | URL validation, QR parsing, profile store, namespacing, health probe, token manager, API wiring, i18n (tested) |
| Platform adapters | `mobile/src/platform/storage.ts`   | `expo-secure-store` (secrets) and AsyncStorage (non-secret data)                                               |
| State/context     | `mobile/src/state/AppProvider.tsx` | Active profile, per-profile API/token runtime, theme and language preferences                                  |
| UI and routes     | `mobile/src/ui`, `mobile/app`      | Tabs (Lists, Settings), `server`, `scan`, `login`, `sessions`                                                  |
| Theme             | `mobile/src/theme/tokens.ts`       | Light/dark/system; single adapter point for `@opentrolley/design-tokens/native`                                |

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

## Known gaps / follow-ups

- Auth endpoints are typed locally until the OpenAPI contract and generated client include them; `apiVersion`/`version` in the health response are optional and should be added by the backend.
- Colours live in `mobile/src/theme/tokens.ts` until `@opentrolley/design-tokens/native` is available.
- Lists, sync (SQLite outbox), catalog cache and push registration reuse the namespaced storage interfaces and arrive in later issues.
- OIDC sign-in on mobile is not part of this issue.
