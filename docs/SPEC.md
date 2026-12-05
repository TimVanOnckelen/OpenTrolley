# OpenTrolley product and technical specification

- **Status:** Approved direction, ready for implementation planning
- **Working and intended public name:** OpenTrolley
- **License:** MIT
- **Last updated:** 2026-12-04
- **Initial backlog:** [BACKLOG.md](BACKLOG.md)

## 1. Vision

OpenTrolley is a private, self-hosted alternative to Bring! for one household. It should match the speed and ease of Bring!'s core shopping-list experience without copying its branding or assets, depending on a hosted OpenTrolley control plane, or collecting user data.

A person should be able to add groceries in seconds, share changes with household members immediately, and keep shopping reliably when connectivity disappears. A server administrator should be able to deploy, secure, back up, restore, and upgrade the product without understanding its source code.

## 2. Product principles

1. **Shopping speed first.** Common actions require minimal taps and remain usable one-handed.
2. **Offline is normal.** Poor store reception must not block viewing or editing list items.
3. **Private by default.** There is no public registration, central account, analytics, advertising, or phone-home behavior.
4. **One household, zero ambiguity.** One server contains one household and its members, lists, and history.
5. **Original but familiar.** Interaction patterns may be Bring-like; branding, copy, icons, and detailed visual design are original.
6. **Portable data.** A versioned backup can restore a fresh server. The product does not lock data behind its API or database internals.
7. **Simple operation.** The default deployment is one application image plus PostgreSQL, with multi-architecture prebuilt images.
8. **Accessible on every client.** Responsive design, system/light/dark themes, keyboard use, screen readers, and reduced motion are product requirements.

## 3. Scope and release boundaries

### 3.1 First public release

The first public release includes:

- One household per server with multiple named lists
- Owner, administrator, editor, and viewer roles
- First-run owner setup and admin-only invitations
- Local email/password authentication and optional OpenID Connect
- Revocable sessions and device/session management
- Installable React/Vite PWA
- Official Expo/React Native iOS and Android applications
- Manual server URL entry, setup QR codes, and multiple mobile server profiles
- English and Dutch UI, units, categories, item names, and aliases
- Versioned built-in grocery catalog with original SVG artwork
- Free-text entry, quantity parsing, suggestions, favorites, and recents
- Item quantities, units, notes, icons, categories, and custom ordering
- Household category defaults and per-list category order
- Checked-item history, manual/automatic cleanup, and undo
- A focused shopping mode
- Real-time updates over WebSocket
- Offline item creation, editing, reordering, checking, and restoration
- Deterministic automatic synchronization and conflict handling
- Item/list activity history and configurable retention
- Configurable Web Push and native notifications through Expo Push Service
- Browser-based administration with environment-variable overrides
- Versioned full JSON backup and restore into a fresh server
- Structured logs, health checks, and optional Prometheus metrics
- Docker Compose, Caddy/reverse-proxy examples, and PostgreSQL backup guidance
- App Store, Google Play, and release APK distribution
- Automated tests, documentation, semantic releases, and multi-architecture GHCR images

### 3.2 Explicitly post-MVP

- Integrated pantry inventory, including optional purchased-item transfer and low-stock restocking
- Barcode scanning with local barcode data and optional Open Food Facts lookup/cache

### 3.3 Not in the current product direction

- Recipes, recipe URL import, or meal planning
- Loyalty cards, prices, budgets, offers, or store loyalty integrations
- Widgets, watches, voice input, public list links, or a public server directory
- CSV import/export or a dedicated Bring migration tool
- Local MFA/passkeys in the first release; OIDC providers may enforce MFA themselves
- Multiple households or independent tenants on one server
- Per-list membership or per-list roles
- End-to-end encryption in the first release

These exclusions keep the core focused; they are not claims that the ideas have no value.

## 4. Terminology and actors

- **Server:** One OpenTrolley installation and its single household.
- **Household:** The membership and data boundary for the entire server.
- **List:** A named shopping list belonging to the household.
- **Item:** A shopping-list entry, optionally linked to a built-in catalog entry.
- **Catalog:** The bundled, localized, openly distributable item dataset and artwork.
- **Device:** A browser/PWA or mobile installation with its own identity, outbox, and sync cursor.
- **Owner:** The ultimate server administrator. Ownership is transferable.
- **Admin:** A member who manages invitations, members, categories, and server configuration.
- **Editor:** A member who manages lists and items but not server membership or configuration.
- **Viewer:** A read-only member.

All members may belong to and use the same household. There is no concept of joining a different household on the same server.

## 5. Functional requirements

Requirement identifiers are stable and should be referenced by implementation issues and tests.

### 5.1 Installation and first run

- **INST-01:** Docker Compose starts the application and PostgreSQL. The application serves the API, PWA, and `/admin` from one image.
- **INST-02:** Prebuilt `linux/amd64` and `linux/arm64` images are published to GHCR for stable releases.
- **INST-03:** A fresh installation displays a one-time setup flow. It creates the first owner and household before ordinary sign-in is available.
- **INST-04:** Setup is atomic and cannot be claimed twice. After setup, the setup endpoint is disabled.
- **INST-05:** Secrets needed by the application are generated securely on first start unless explicitly supplied.
- **INST-06:** Production documentation requires HTTPS through a reverse proxy and explains trusted-proxy configuration.
- **INST-07:** Public registration and a central server directory do not exist.
- **INST-08:** Setup QR codes contain the server URL and non-secret setup metadata only. They never contain session tokens, owner credentials, or invite secrets unless explicitly presented as a separate invite QR flow.

### 5.2 Authentication, linking, and recovery

- **AUTH-01:** Local accounts sign in with a unique email identifier and password. Email delivery or verification is not required in the first release.
- **AUTH-02:** Passwords are hashed with Argon2id using current reviewed parameters. Plaintext passwords and password hashes never appear in exports or logs.
- **AUTH-03:** Administrators may enable one or more OIDC providers using authorization code flow with PKCE where supported.
- **AUTH-04:** A valid household invitation is required before a new OIDC identity can provision an account, even if the provider authenticates successfully.
- **AUTH-05:** An OIDC identity links to an existing account only after authenticated confirmation. Automatic linking based only on a matching email is forbidden.
- **AUTH-06:** Local password sign-in remains available unless an administrator explicitly disables it.
- **AUTH-07:** Users can list and revoke their active sessions/devices. Owners/admins can revoke sessions for disabled or compromised accounts according to their permissions.
- **AUTH-08:** Password recovery is administrator-assisted only. An owner/admin generates a single-use, expiring recovery link and shares it manually.
- **AUTH-09:** Recovery, invitation, OIDC state, and setup secrets are stored hashed where practical, expire, and are invalid after successful use or revocation.
- **AUTH-10:** Disabling an account revokes its sessions and push registrations but does not erase its authorship history.
- **AUTH-11:** The web client uses secure, HttpOnly, SameSite session cookies and CSRF protection for mutating requests. Mobile refresh credentials use platform secure storage.
- **AUTH-12:** Login, recovery, invitation redemption, and sync endpoints have appropriate abuse controls and rate limits without making normal offline reconnects unusable.

### 5.3 Invitations, membership, and authorization

- **MEM-01:** Only owners/admins create invitations. Editors and viewers cannot invite others.
- **MEM-02:** Invitations may be single-use or multi-use, have an administrator-selected expiry, and can be revoked.
- **MEM-03:** Invitation links/codes can be copied and shared manually. SMTP is not required or assumed.
- **MEM-04:** Accepting an invitation lets a new user create a local account or authenticate through a configured OIDC provider.
- **MEM-05:** Roles apply across the household, not separately per list.
- **MEM-06:** Every API and realtime operation is authorized server-side. Hiding controls in a client is not an authorization mechanism.
- **MEM-07:** The final owner cannot leave, be demoted, or be disabled without first transferring ownership.
- **MEM-08:** Removing a member preserves historical actor names/snapshots while preventing further access.

| Capability                                             | Owner | Admin | Editor | Viewer |
| ------------------------------------------------------ | :---: | :---: | :----: | :----: |
| View household lists and activity                      |  Yes  |  Yes  |  Yes   |  Yes   |
| Create, rename, and archive lists                      |  Yes  |  Yes  |  Yes   |   No   |
| Add, edit, reorder, check, and restore items           |  Yes  |  Yes  |  Yes   |   No   |
| Manage own favorites, notifications, and sessions      |  Yes  |  Yes  |  Yes   |  Yes   |
| Manage household category defaults                     |  Yes  |  Yes  |   No   |   No   |
| Create/revoke invitations and manage non-owner members |  Yes  |  Yes  |   No   |   No   |
| Configure OIDC, push, and retention                    |  Yes  |  Yes  |   No   |   No   |
| Export full backup                                     |  Yes  |  No   |   No   |   No   |
| Restore a fresh server or transfer ownership           |  Yes  |  No   |   No   |   No   |

### 5.4 Lists

- **LIST-01:** The household can contain multiple named lists, such as Groceries, Market, and Hardware.
- **LIST-02:** All household members can discover lists according to their role; there are no hidden per-list memberships.
- **LIST-03:** Editors and above can create, rename, reorder, archive, and restore lists.
- **LIST-04:** List deletion requires confirmation, creates a tombstone for synchronization, and remains recoverable until retention cleanup permanently removes it.
- **LIST-05:** Archiving removes a list from the default active view without deleting its items or history.
- **LIST-06:** List metadata includes stable ID, name, sort position, category-order overrides, archival/deletion state, creation metadata, and revision information.
- **LIST-07:** Empty states guide a user directly to quick add; switching lists preserves each list's order and view preferences.

### 5.5 Items

- **ITEM-01:** Required item data is a stable ID, list ID, and non-empty display name. Other user-facing fields are optional.
- **ITEM-02:** An item supports catalog ID, original quick-add text, icon key, decimal quantity, unit key, note, category, custom position, checked state, checked actor/time, creator, creation/update timestamps, and revision metadata.
- **ITEM-03:** Quantities support localized decimal input. Stored quantities avoid binary floating-point equality problems; display formatting follows the selected language.
- **ITEM-04:** Units include a language-neutral stable key and localized labels. A unit-less quantity and a default “piece” interpretation are supported.
- **ITEM-05:** Editing name, quantity, unit, note, category, or icon records activity without creating duplicate items.
- **ITEM-06:** Checking an item is distinct from deleting it. Checked items move to a collapsible completed section and can be restored.
- **ITEM-07:** Completed items are sorted by most recent completion by default and can be cleared manually. Automatic cleanup follows retention settings.
- **ITEM-08:** Destructive actions offer immediate undo where practical and remain represented in activity history.
- **ITEM-09:** Catalog linkage is optional. Custom items behave as first-class items and are not forced into the built-in catalog.
- **ITEM-10:** Item validation enforces reasonable length/range limits and returns localized, actionable errors.

### 5.6 Quick add, suggestions, favorites, and recents

- **QUICK-01:** Quick add accepts ordinary text such as “2 kg apples” and “6 x eieren” and extracts quantity, unit, and item name.
- **QUICK-02:** The original input is preserved so parsing never makes the user's intent unrecoverable.
- **QUICK-03:** English and Dutch parsing supports decimal separators, common units, aliases, and multiplier notation. Ambiguous input falls back to an ordinary custom item rather than blocking entry.
- **QUICK-04:** Search suggestions combine catalog entries, aliases, household favorites, and household recents. Results are ranked predictably and tolerate ordinary typographical mistakes.
- **QUICK-05:** Catalog search works offline because the active catalog version is bundled or cached on each client.
- **QUICK-06:** A suggestion can be added with one tap/click. A subsequent quantity control can adjust it without opening the full editor.
- **QUICK-07:** Users can favorite both catalog and custom items. Favorites are personal unless a later specification explicitly changes them.
- **QUICK-08:** Recents and frequency suggestions are learned from household item additions, exclude sensitive free-text notes, and can be cleared by an administrator.
- **QUICK-09:** Adding a suggestion checks for an equivalent active item and offers quantity increment/duplicate behavior rather than silently creating accidental duplicates.
- **QUICK-10:** Bulk paste, voice recognition, and barcode entry are not part of this release.

### 5.7 Categories and ordering

- **ORG-01:** The catalog suggests a category automatically; an editor can override it per item.
- **ORG-02:** Owners/admins manage household category display names, icon keys, visibility, and default order.
- **ORG-03:** Each list can override category order without changing the household defaults.
- **ORG-04:** Editors can manually order items within a category or flat view. Manual ordering synchronizes and survives offline edits.
- **ORG-05:** The UI supports category and flat presentations of the same items without duplicating data.
- **ORG-06:** Unchecked items are primary in shopping views; checked items remain separate and do not disrupt active item ordering.
- **ORG-07:** Category and item ranks use a synchronization-friendly representation rather than requiring every sibling item to be rewritten after one move.

### 5.8 Shopping mode and activity

- **SHOP-01:** Focused shopping mode offers large touch targets, an unchecked-first view, fast check/uncheck, and a screen wake-lock option where the platform permits it.
- **SHOP-02:** The ordinary list view is already efficient; shopping mode does not introduce a separate shopping-trip entity or finish workflow.
- **SHOP-03:** Collaborator changes appear without requiring a manual refresh when online.
- **SHOP-04:** Activity records who added, changed, reordered, checked, restored, cleared, or deleted an item/list and when the server accepted the change.
- **SHOP-05:** Clients display a useful activity feed while respecting retention. Notes and item content are not leaked through notification or activity metadata to unauthorized users.
- **SHOP-06:** Client clock skew does not determine the displayed activity ordering; the server provides a monotonic sequence.

### 5.9 Offline editing and synchronization

- **SYNC-01:** A signed-in device caches accessible lists, items, categories, catalog data, and preferences needed for offline use.
- **SYNC-02:** Offline users can view lists and add, edit, reorder, check, restore, and delete items. These mutations enter a persistent outbox and survive application restart.
- **SYNC-03:** Creating/changing lists, administering categories, managing members, and changing server configuration may require connectivity in the first release; the UI must say so before an online-only action is lost.
- **SYNC-04:** Each mutation has a client-generated globally unique ID. Replaying a mutation after timeout is idempotent.
- **SYNC-05:** Entities use stable client-safe IDs and revision metadata. Deletions use tombstones so offline devices do not resurrect removed data.
- **SYNC-06:** Independent changes to different fields of the same item merge automatically. Competing changes to the same field use deterministic last-write-wins based on hybrid logical clocks with a device-ID tiebreaker, not unsynchronized wall-clock time alone.
- **SYNC-07:** Item ordering merges deterministically. Equal/invalid ranks fall back to stable IDs so clients converge on the same order.
- **SYNC-08:** A deletion and a concurrent edit resolve deterministically using the same versioned-field rules. No whole-list last-write-wins operation may discard unrelated item edits.
- **SYNC-09:** The server remains authoritative for authorization, validation, deduplication, activity, and the global event sequence. It does not silently accept a mutation from a user who no longer has access.
- **SYNC-10:** Rejected mutations remain visible to the user with an explanation and recovery action; they are never silently discarded.
- **SYNC-11:** A device synchronizes by pushing its outbox and pulling changes after a cursor. WebSocket notifications signal available changes but are not the sole delivery mechanism.
- **SYNC-12:** Missed WebSocket messages, duplicate events, out-of-order responses, application restarts, and repeated pulls are harmless.
- **SYNC-13:** Devices whose cursor exceeds tombstone/history compatibility limits perform a fresh authorized snapshot. The UI reports this resynchronization without duplicating local items.
- **SYNC-14:** Synchronization has automated tests for concurrent additions, same-field and different-field edits, check/uncheck races, deletion/edit races, rank conflicts, revoked access, stale cursors, and retries.
- **SYNC-15:** Signing out or removing a server profile clearly warns about unsynchronized mutations and securely deletes local cached credentials/data after confirmation.

### 5.10 Notifications

- **NOTIFY-01:** Users can configure notifications globally and per event type, including invitations/membership changes, items added, items changed, items checked/restored, and list clearing/deletion.
- **NOTIFY-02:** Users never receive push notifications for their own actions.
- **NOTIFY-03:** Rapid related changes are debounced/collapsed to avoid a notification per keystroke or reorder.
- **NOTIFY-04:** Web Push uses VAPID and is self-hosted apart from browser-vendor push infrastructure.
- **NOTIFY-05:** iOS/Android push uses Expo Push Service. This is an intentional external dependency and must be visible in documentation and privacy disclosures.
- **NOTIFY-06:** Each mobile device registers an Expo push token separately for each server profile. Tokens are never treated as global OpenTrolley user identities.
- **NOTIFY-07:** The backend processes Expo push receipts/errors and disables invalid registrations without affecting other devices.
- **NOTIFY-08:** Push payloads contain the minimum content needed, are configurable where platform capabilities allow, and never contain passwords, tokens, invitation secrets, or recovery links.
- **NOTIFY-09:** Push is best-effort. The application remains correct when notifications are denied, delayed, unsupported, or unavailable offline.
- **NOTIFY-10:** Invitation links for new users are shared manually by an administrator; lack of SMTP does not block invitations or recovery.

### 5.11 Backup and restore

- **DATA-01:** The owner can export a versioned JSON backup containing household settings, non-secret member records, lists, items, categories, favorites, recents, retained activity, and schema/catalog versions.
- **DATA-02:** Password hashes, sessions, recovery/invite tokens, OIDC client secrets, push tokens/credentials, encryption keys, and other authentication secrets are excluded.
- **DATA-03:** OIDC subject mappings are either omitted or require an explicit, clearly warned export option; a fresh restore never silently grants access to an unexpected identity.
- **DATA-04:** Restore targets a fresh server, validates format and schema compatibility before writing, runs transactionally where practical, and produces a summary/error report.
- **DATA-05:** Restored local accounts require administrator-assisted password recovery. OIDC/push/session configuration must be re-established explicitly.
- **DATA-06:** Import never executes code, resolves arbitrary URLs, or writes outside intended database/storage locations.
- **DATA-07:** Documentation separately covers PostgreSQL volume snapshots and restore drills; JSON backup is not presented as a replacement for all operational backups.
- **DATA-08:** The backup format is documented sufficiently for users to inspect and migrate their own data.

### 5.12 Administration and retention

- **ADMIN-01:** `/admin` provides first-run status, household/member management, invitations, OIDC, push, catalog/category configuration, retention, backup, and health information.
- **ADMIN-02:** Environment variables can override or lock deployment settings. The UI clearly indicates locked values and never exposes secret values after entry.
- **ADMIN-03:** Defaults retain completed items for 30 days, activity for 90 days, and deletion tombstones for at least 30 days.
- **ADMIN-04:** Retention periods are configurable. Tombstone retention cannot be reduced below the minimum required by the implemented resynchronization safeguards.
- **ADMIN-05:** Cleanup jobs are observable, idempotent, and do not remove active items or unresolved client mutations.
- **ADMIN-06:** Admins can clear learned recents without deleting list items or favorites.
- **ADMIN-07:** No SMTP configuration is required. If SMTP is added later it must not silently change the admin-recovery guarantee.

## 6. User experience requirements

### 6.1 Core flows

1. **First run:** create owner → name household → optionally configure OIDC/push → create invitation → share URL/QR.
2. **Join:** open invite → create password account or use OIDC → confirm profile → see household lists.
3. **Quick add:** choose list → type or select suggestion → confirm quantity if needed → item appears immediately.
4. **Plan:** select favorites/recents → adjust categories/order → review activity from collaborators.
5. **Shop:** open focused mode → check items with large targets → continue offline → restore mistakes → clear completed later.
6. **Reconnect:** pending changes synchronize automatically → only exceptional rejected mutations need user attention.
7. **Recover account:** ask owner/admin → receive one-time recovery link → set password → old sessions are revoked.
8. **Back up:** owner exports JSON → validates downloaded archive → follows documented restore drill when needed.

### 6.2 Primary screens

- **PWA/mobile:** authentication/server selection, list overview, list detail, quick add/suggestions, item editor, completed items, shopping mode, activity, personal settings, and session/device settings.
- **Mobile only:** server-profile switching, setup QR scanning, platform notification permission education, and native sharing of invites/server URLs.
- **Admin:** setup, household/members, invitations/recovery, category defaults, OIDC, push, retention, backup/restore, and operational health.

### 6.3 Visual and interaction language

- Use original OpenTrolley branding, copy, SVG item artwork, and layout details.
- Preserve Bring-like speed through a searchable visual catalog, fast quantity controls, clear categories, and a simple checked state.
- Do not copy Bring! logos, icons, screenshots, proprietary catalog data, or exact brand presentation.
- Optimize mobile layouts for one-handed use and desktop layouts for keyboard/mouse efficiency.
- Optimistic UI may reflect pending mutations immediately, but pending/rejected/synced states must be distinguishable when relevant.

### 6.4 Accessibility, theme, and localization

- System theme is default, with explicit light and dark choices.
- Target WCAG 2.2 AA: semantic controls, keyboard navigation, visible focus, sufficient contrast, meaningful labels, touch targets, reduced motion, and no color-only status communication.
- Automated accessibility checks supplement manual VoiceOver/TalkBack and keyboard testing for critical flows.
- English (`en`) and Dutch (`nl`) are complete launch languages for UI, categories, units, aliases, and catalog entries.
- User-generated item names remain unchanged across language switching; only linked catalog metadata and built-in labels localize.
- All user-facing strings and quantity/date formatting use the localization framework from the start.

## 7. Technical architecture

### 7.1 Stack

- **Backend:** Node.js, Fastify, Prisma, PostgreSQL
- **Web/PWA:** React, Vite, service worker, IndexedDB-backed offline storage
- **Mobile:** Expo/React Native, SQLite-backed offline storage, platform secure storage
- **Admin:** React/Vite served by the application at `/admin`
- **API:** Versioned REST under `/api/v1`, OpenAPI source of truth, generated TypeScript API client
- **Realtime:** Authenticated WebSocket change-available events plus cursor-based REST synchronization
- **Documentation:** Docusaurus
- **Deployment:** Docker Compose, application + PostgreSQL, optional Caddy/reverse-proxy examples
- **CI/releases:** GitHub Actions, conventional commits, release-please, semantic versions, GHCR

Exact supporting libraries are implementation choices unless they alter this specification's behavior or security guarantees.

### 7.2 Proposed monorepo layout

```text
opentrolley/
  backend/                 Fastify + Prisma API, workers, admin UI
  web/                     Member-facing React/Vite PWA
  mobile/                  Expo iOS/Android application
  packages/api-client/     Generated OpenAPI client and shared API types
  packages/design-tokens/  Shared design tokens and generated outputs
  packages/ui/             Shared browser primitives where useful
  packages/catalog/        Versioned EN/NL catalog, aliases, units, artwork
  packages/sync/           Shared sync types, logical-clock/rank helpers, tests
  docs/                    Docusaurus user, admin, developer, and API docs
  e2e/                     Web and synchronization end-to-end tests
  deploy/                  Reverse-proxy and deployment examples
  docker-compose.yml
```

Shared code must not force inappropriate web abstractions into native mobile UI. Domain/sync contracts should be shared; presentation may differ.

### 7.3 Principal data entities

- Household and household settings
- User, external identity, membership/role, invitation, recovery grant
- Session, device, server profile metadata, push subscription/registration
- Shopping list and per-list category ordering
- Shopping item, field-version metadata, item/list tombstones
- Category and category localization/overrides
- Favorite, household recent/frequency aggregate
- Activity event and global sync sequence/cursor
- Client mutation ID/idempotency record
- Notification preference and delivery/receipt status
- Backup format/schema metadata (exports are files; history is not stored as executable code)
- Catalog version, item, translation, alias, unit, and icon key

Every household-owned query includes household scope even though the first release has one household. This preserves defense in depth and reduces dangerous assumptions in reusable queries.

### 7.4 API conventions

- REST resources use `/api/v1`; incompatible contract changes require a new version or documented migration.
- OpenAPI describes request/response schemas, errors, authentication, idempotency, and synchronization contracts.
- Mutations accept idempotency/client-mutation IDs where offline replay is possible.
- Errors use a stable machine-readable code, localized-safe message data, and optional field details; no stack traces or secrets are returned.
- Pagination and sync pulls have bounded page sizes and deterministic ordering.
- WebSocket authentication uses a short-lived, single-use connection ticket or equivalent browser-safe mechanism, not long-lived credentials in URLs/logs.
- A WebSocket payload carries entity/type/sequence hints, not authority. Clients still pull authorized changes from REST.

Indicative resource groups are auth/session, invitations/members, lists, items, categories, favorites/recents, activity, sync push/pull/snapshot, devices/push, preferences, admin, backup, and health.

### 7.5 Synchronization model

1. Clients generate stable entity and mutation IDs and persist mutations locally before showing a durable pending state.
2. A mutation contains device ID, mutation ID, entity ID, base revision when known, changed fields, and logical-clock metadata.
3. The server validates authorization and schema, deduplicates the mutation ID, merges against current field versions, and records accepted effects plus a monotonic event sequence.
4. The server response acknowledges accepted/merged/rejected outcomes with enough information for the client to update its local replica.
5. Other online clients receive a lightweight WebSocket change-available hint and pull changes after their cursor.
6. Offline clients replay their outbox in deterministic order, then pull server changes and rebase remaining mutations as required.
7. Any incompatible, expired, or excessively stale cursor triggers a snapshot flow with explicit handling for still-pending local mutations.

The implementation may choose concrete hybrid-logical-clock and fractional-rank algorithms, but it must publish invariants and property/concurrency tests. A simple “client updated_at wins” implementation does not satisfy this specification.

## 8. Security and privacy

- TLS is required for production and all remote mobile use.
- Secrets come from protected environment/admin storage and are redacted from logs, health endpoints, metrics, errors, and exports.
- Use Argon2id, secure random tokens, hashed one-time tokens, short token lifetimes, session rotation, and revocation.
- Apply least-privilege role checks to every resource and sync mutation.
- Validate request sizes and schemas; use Prisma parameterization and output encoding to prevent injection/XSS.
- Protect cookie-based mutations against CSRF and apply CORS allowlists appropriate to the same-origin deployment.
- Rate-limit credential and token endpoints; apply bounded but sync-friendly request limits elsewhere.
- Mobile credentials and pending sensitive data use platform-appropriate protected storage. Rooted/jailbroken device guarantees are out of scope but documented.
- Backup downloads are owner-only, short-lived/authorized, and never exposed as predictable public files.
- Logs are structured and redacted. Metrics contain labels with bounded cardinality and no item names, notes, emails, URLs with secrets, or push tokens.
- There is no usage analytics, crash reporting, advertising, or external request during ordinary list/catalog use. Expo push and explicitly enabled OIDC are documented external calls.
- Server administrators can read database contents; the first release is not end-to-end encrypted.
- A security policy, dependency scanning, private vulnerability reporting route, and release threat-model review are required.

## 9. Non-functional requirements

### 9.1 Scale and performance

The release test profile is:

- 25 household members
- 100 lists
- Up to 1,000 active items in a list
- 50 concurrently connected devices
- Multi-year retained activity within configured limits

On documented modest x86_64/ARM home-server hardware, core list reads and mutations should target p95 server handling below 500 ms under the release test profile, excluding external push/OIDC calls. Large-list rendering should remain responsive through pagination/virtualization where appropriate. Offline startup should show cached content before attempting network refresh.

### 9.2 Reliability

- Database migrations are transactional where PostgreSQL supports it and are tested against the previous released schema.
- WebSocket disconnection never loses data because REST sync is authoritative.
- Notification, cleanup, and other background jobs are retryable/idempotent.
- A failed push provider never blocks list mutations.
- Backups and upgrades have documented rollback/recovery paths.

### 9.3 Compatibility

- Current and previous major versions of mainstream Chromium, Firefox, and Safari are the PWA target where platform APIs permit.
- Mobile OS support follows the selected Expo SDK's supported versions and is documented per release.
- Unsupported Web Push or wake-lock behavior degrades gracefully without blocking list use.

## 10. Quality strategy

Every release must pass:

- Formatting/lint and TypeScript checks
- Backend, shared-package, web, and mobile unit tests
- PostgreSQL integration tests, including authorization and migrations
- OpenAPI contract and generated-client consistency checks
- Web end-to-end tests for setup, invite, list, item, shopping, and admin flows
- Deterministic offline/conflict integration tests plus simulated reconnect E2E scenarios
- Accessibility checks and manual critical-flow accessibility review
- Security checks for dependency vulnerabilities, token handling, authorization, CSRF/CORS, rate limits, and export access
- Release-profile scale/performance smoke tests
- Docker image build and startup/migration smoke tests on supported architectures where CI permits

Native device tests may include a manual release checklist initially, but server switching, offline restart/reconnect, push registration, and App Store/Play critical flows must be explicitly verified.

## 11. Documentation and operations

Docusaurus documentation includes:

- Product overview and screenshots using original assets
- Docker Compose installation and upgrades
- Reverse proxy/HTTPS and trusted-proxy setup
- First-run, invitations, roles, OIDC, and admin recovery
- Expo Push and Web Push setup, dependencies, privacy, and troubleshooting
- Retention, backup/restore, PostgreSQL snapshots, and restore drills
- PWA installation and mobile server URL/QR/profile switching
- Security and privacy disclosures
- API/OpenAPI and sync contract for developers
- Backup format and catalog contribution/licensing guides
- Release notes, supported versions, and troubleshooting

GitHub Actions runs quality gates, builds multi-architecture GHCR images, and publishes versioned releases through release-please. Mobile store credentials and signing assets remain secrets outside the repository. Stable versions, not an unversioned moving `latest`, are recommended for production.

## 12. Public-release acceptance

The first public release is ready only when:

- A new administrator can install with Docker Compose and complete setup using documentation alone.
- Invited users can complete core planning and shopping flows on PWA, iOS, and Android.
- English and Dutch have no intentionally untranslated launch UI/catalog strings.
- Offline item edits survive restart and converge in all documented conflict scenarios.
- Role boundaries and account recovery have been security-tested.
- Notifications can be disabled and their external dependencies are clearly disclosed.
- An owner can export and restore a fresh server without credential material leaking.
- Accessibility, performance, migration, and release quality gates pass.
- App Store, Google Play, APK, and GHCR artifacts are reproducible and tied to a semantic release.
- No Bring! proprietary assets/data or unlicensed artwork/catalog content are present.

## 13. Post-MVP direction

### 13.1 Integrated pantry

A later pantry module may track locations, quantities, and optional low-stock thresholds. Users may optionally move checked/purchased items into pantry stock and send low-stock products back to a shopping list. Pantry behavior must reuse identity, offline sync, permissions, localization, and backup contracts rather than becoming a separate silo.

Expiry tracking is not assumed until its own workflow is specified.

### 13.2 Barcode scanning and Open Food Facts

A later barcode flow may prefill product name, brand, image/category metadata using Open Food Facts and cache results locally. Users can correct results and add scanned products to lists or pantry stock. External lookup is optional and visibly disclosed; ordinary text/catalog use remains independent.

Any Open Food Facts-derived data must comply with the Open Database License and attribution/share-alike obligations. Product images and derived datasets require separate license review rather than assuming the application's MIT license covers them.

## 14. Decisions and remaining operational choices

There are no known blocking product-scope decisions. The following are release operations, not reasons to redesign the core:

- Final logo, accent palette, and name/trademark clearance
- Exact initial category/item counts and community catalog review workflow
- Expo project ownership and push-service security configuration
- Apple Developer/Google Play identities, signing, store copy, and review scheduling
- Repository visibility; publishing these documents does not change the current private setting
- Default retention tuning based on real backup/size and sync testing

Implementation issues should call out any discovered conflict with this specification rather than silently narrowing offline, authorization, portability, or accessibility guarantees.
