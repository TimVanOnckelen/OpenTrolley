# OpenTrolley implementation backlog

This backlog translates [SPEC.md](SPEC.md) into implementation issues. Stable `OT-xxx` identifiers are planning identifiers; GitHub issue numbers may differ.

## Milestones

- **M0 — Foundation:** reproducible monorepo, deployment skeleton, design foundations, authentication, and membership.
- **M1 — Core lists:** useful collaborative planning/shopping on the PWA with catalog, items, ordering, activity, and administration.
- **M2 — Offline & realtime:** durable offline editing, convergent synchronization, and WebSocket change delivery.
- **M3 — Mobile & notifications:** official Expo clients, server profiles, native shopping, Web Push, and Expo Push.
- **M4 — Public release:** portability, hardening, performance, accessibility, documentation, and distribution.
- **Later — Pantry & barcodes:** integrated post-MVP expansion without delaying the core release.

Dependencies refer to the issue that must be completed first. Within a milestone, independent issues can proceed in parallel.

---

## OT-001: Establish the monorepo and development quality gates

**Milestone:** M0 — Foundation
**Labels:** foundation, backend, web, testing
**Depends on:** None

Create the npm-workspaces structure for backend, web, mobile, shared API client, design tokens, UI, catalog, sync, documentation, and E2E tests. Establish TypeScript, lint/format rules, environment examples, and conventional-commit contribution guidance without implementing product screens.

### Acceptance criteria

- A clean checkout installs and runs all placeholder workspaces with documented Node.js requirements.
- CI runs format/lint, typecheck, unit-test, and build placeholders for every workspace.
- The OpenAPI-to-generated-client workflow has one checked-in example contract and fails CI when generated output is stale.
- Docker-based PostgreSQL test/development commands do not require a locally installed database.
- Secrets and local environment files are ignored; no `.vscode` or other unrelated user files are imported.

---

## OT-002: Provide the application and PostgreSQL deployment skeleton

**Milestone:** M0 — Foundation
**Labels:** foundation, backend, release
**Depends on:** OT-001

Create the production application container and Compose stack that will serve API, PWA, and `/admin`, with PostgreSQL, health checks, persistent volumes, generated secrets, and reverse-proxy examples.

### Acceptance criteria

- `docker compose up --build` starts PostgreSQL and the application using documented defaults.
- Persistent database/application data survive container recreation; destructive volume removal is never automatic.
- Readiness, liveness, migration, trusted-proxy, and shutdown behavior are implemented and documented.
- A Caddy HTTPS example and generic reverse-proxy guidance are included.
- CI can build the application image and run a fresh-start migration/health smoke test.

---

## OT-003: Create the original design system and accessible application shells

**Milestone:** M0 — Foundation
**Labels:** foundation, ux, web, mobile
**Depends on:** OT-001

Define original OpenTrolley tokens, typography, spacing, icon treatment, responsive shells, system/light/dark themes, and browser UI primitives. Do not copy Bring! branding or detailed visual assets.

### Acceptance criteria

- Design tokens generate browser and native-consumable outputs from one source.
- Web/admin/mobile shells demonstrate responsive navigation, loading/empty/error states, and system/light/dark themes.
- Browser primitives have keyboard/focus/contrast checks and reduced-motion behavior.
- A short visual-style guide documents original-artwork and accessibility requirements.
- No proprietary Bring! assets, screenshots, or extracted catalog content are included.

---

## OT-004: Implement first-run setup, local accounts, and revocable sessions

**Milestone:** M0 — Foundation
**Labels:** auth, backend, web, security
**Depends on:** OT-001, OT-002

Implement atomic one-time owner/household setup, email/password login, Argon2id hashing, secure web sessions, mobile token flow, session/device listing, and revocation.

### Acceptance criteria

- Only the first setup request can claim a fresh server; concurrent attempts cannot create two owners.
- Password storage, session rotation, cookie/CSRF behavior, mobile secure storage contract, and login rate limits follow SPEC AUTH requirements.
- Users can list and revoke sessions; sign-out invalidates the current session.
- OpenAPI contracts and generated clients cover setup, login, refresh, logout, and session management.
- Integration tests cover expired/revoked sessions, CSRF, setup races, and password validation.

---

## OT-005: Add OIDC linking and administrator-only account recovery

**Milestone:** M0 — Foundation
**Labels:** auth, backend, web, security
**Depends on:** OT-004

Add configurable OIDC code flow, verified account linking, invitation-gated provisioning, and single-use administrator recovery links. SMTP is intentionally not required.

### Acceptance criteria

- New OIDC users cannot join without a valid invitation.
- Existing accounts never auto-link solely by matching email; explicit authenticated confirmation is required and tested.
- Admins can generate, revoke, and expire one-time recovery links and share them manually.
- Successful recovery resets the password and revokes existing sessions without exposing tokens in logs.
- OIDC state/nonce/PKCE, provider failure, disabled local-login, and secret-redaction tests pass.

---

## OT-006: Implement invitations, household membership, and role enforcement

**Milestone:** M0 — Foundation
**Labels:** auth, backend, web, security
**Depends on:** OT-004

Build owner/admin invitation management, single/multi-use expiring invites, membership lifecycle, ownership transfer, and centralized owner/admin/editor/viewer authorization.

### Acceptance criteria

- Admins can create/copy/revoke invite links and QR payloads without SMTP.
- Invite redemption supports local and configured OIDC account creation while preventing reuse after expiry/revocation.
- Every household resource uses centralized role checks; viewers cannot mutate through direct API calls.
- Ownership transfer, member disabling/removal, final-owner safeguards, and preserved activity attribution work.
- Authorization integration tests cover every role and cross-household/cross-resource identifiers.

---

## OT-007: Build the household shopping-list API and list overview

**Milestone:** M1 — Core lists
**Labels:** backend, web, ux
**Depends on:** OT-004, OT-006

Implement multiple named household lists with create, rename, reorder, archive, restore, delete/tombstone behavior and a responsive PWA list overview.

### Acceptance criteria

- Editors and above can manage lists; viewers have read-only access.
- All members see the same household lists with consistent ordering and archived/active filtering.
- List deletion requires confirmation and is recoverable until retention cleanup.
- Empty, loading, error, offline-unavailable, and permission states match the design system.
- API and web tests cover list lifecycle, validation, ordering, and authorization.

---

## OT-008: Author the versioned English/Dutch catalog and original SVG artwork

**Milestone:** M1 — Core lists
**Labels:** catalog, ux, docs
**Depends on:** OT-001, OT-003

Create the openly distributable catalog schema and initial English/Dutch groceries, aliases, units, categories, and consistent original SVG item icons. Include a review/contribution workflow and license provenance.

### Acceptance criteria

- Every launch catalog item has stable ID, English/Dutch names, aliases, category, icon key, and validation-clean artwork.
- Units/categories use stable language-neutral keys and complete English/Dutch labels.
- Catalog versions are deterministic, diffable, and cacheable by clients for offline search.
- Automated checks reject duplicate IDs, missing translations/icons, unsafe SVG content, and undocumented asset provenance.
- Documentation states catalog/artwork licenses and prohibits copied Bring! content.

---

## OT-009: Implement shopping items, quick add, and suggestion APIs

**Milestone:** M1 — Core lists
**Labels:** backend, catalog, testing
**Depends on:** OT-007, OT-008

Implement item fields and lifecycle plus English/Dutch natural quantity parsing, typo-tolerant catalog/custom search, recents/frequency data, favorites, and duplicate handling.

### Acceptance criteria

- Items support all SPEC ITEM fields and role-checked CRUD/check/restore/delete operations.
- Inputs such as `2 kg apples`, `6 x eieren`, and localized decimal quantities parse correctly while retaining original text.
- Suggestions rank catalog, aliases, favorites, and recents and remain usable with custom items.
- Favorite ownership and household recents follow the specification; notes are excluded from learned aggregates.
- Equivalent-active-item behavior is explicit, tested, and never silently loses a requested quantity.

---

## OT-010: Deliver the PWA planning and item-management experience

**Milestone:** M1 — Core lists
**Labels:** web, ux, catalog
**Depends on:** OT-003, OT-007, OT-009

Build list detail, icon-backed quick add, item editor, quantity controls, categories, flat/category views, custom ranks, favorites/recents, and completed-item management in the PWA.

### Acceptance criteria

- Common groceries can be added with one suggestion tap and adjusted without opening the full editor.
- Users can edit all item fields, undo destructive actions, restore checked items, and clear completed items.
- Household category defaults and per-list order render correctly; manual item ordering persists.
- Desktop keyboard and mobile one-handed flows meet accessibility requirements.
- PWA installation, cached application shell, responsive layouts, and theme preferences work without yet claiming full offline mutations.

---

## OT-011: Add household category administration and per-list ordering

**Milestone:** M1 — Core lists
**Labels:** backend, web, ux
**Depends on:** OT-009, OT-010

Allow owners/admins to manage category labels/icons/visibility/default order and editors to override category order per list using synchronization-friendly ranks.

### Acceptance criteria

- Admin category defaults apply to lists without explicit overrides.
- Per-list reordering never mutates household defaults or other lists.
- Hidden/custom categories handle existing items safely and never orphan content.
- Rank operations do not rewrite every sibling and produce deterministic ordering after ties.
- Tests cover category deletion/hiding, custom items, archived lists, and role restrictions.

---

## OT-012: Build focused shopping mode and the activity feed

**Milestone:** M1 — Core lists
**Labels:** web, ux, backend
**Depends on:** OT-010

Add the large-target unchecked-first shopping mode, wake-lock option, recent completed section, and role-appropriate household activity history.

### Acceptance criteria

- Checking/restoring items is immediate, accessible, and updates completed ordering correctly.
- Wake lock is optional and degrades gracefully when unsupported or denied.
- Activity shows actor, action, target, and server sequence/time for list/item changes without exposing unauthorized content.
- Rapid activity and large lists remain usable through pagination/virtualization as needed.
- There is no separate trip/finish workflow in this release.

---

## OT-013: Deliver the web administration interface and retention jobs

**Milestone:** M1 — Core lists
**Labels:** web, backend, auth, release
**Depends on:** OT-004, OT-005, OT-006, OT-008

Complete `/admin` for household/member/invite/recovery management, OIDC and push placeholders/configuration, category defaults, recents cleanup, retention, and operational status with environment overrides.

### Acceptance criteria

- All owner/admin capabilities in SPEC MEM/ADMIN are available with clear permission boundaries.
- Environment-locked settings are identifiable and secrets are write-only/redacted.
- Defaults retain completed items 30 days, activity 90 days, and tombstones at least 30 days; safe overrides persist.
- Cleanup is idempotent, observable, and preserves active data and required sync markers.
- Admins can clear recents without deleting items or favorites.

---

## OT-014: Specify and implement the server synchronization protocol

**Milestone:** M2 — Offline & realtime
**Labels:** sync, backend, testing
**Depends on:** OT-009

Implement versioned snapshot, mutation push, cursor pull, idempotency, field versions, tombstones, deterministic merge/rank behavior, and rejected-mutation responses.

### Acceptance criteria

- The OpenAPI/sync document defines entity/mutation IDs, base revisions, hybrid logical clocks, field merging, ranks, cursors, and stale-snapshot behavior.
- Retried mutations are idempotent and out-of-order/duplicate pulls do not duplicate entities or activity.
- Different-field edits merge; same-field and edit/delete races converge deterministically on all clients.
- Authorization and validation are rechecked when offline mutations arrive, with actionable rejection responses.
- Property/concurrency tests cover the scenarios in SYNC-14 and multi-year history pagination.

---

## OT-015: Add durable offline storage and mutation outbox to the PWA

**Milestone:** M2 — Offline & realtime
**Labels:** sync, web, testing
**Depends on:** OT-010, OT-014

Implement IndexedDB replicas, service-worker caching, persistent outbox, optimistic item mutations, reconnect/rebase, stale snapshot recovery, and clear sync status in the PWA.

### Acceptance criteria

- Users can view and perform all SYNC-02 item operations without connectivity and after browser/application restart.
- Pending changes replay exactly once after reconnect and rejected mutations remain visible with recovery actions.
- Signing out warns about unsynchronized work and clears local credentials/data only after confirmation.
- Catalog search and English/Dutch parsing remain available offline.
- Browser E2E tests simulate offline, restart, concurrent clients, expired cursors, and revoked membership.

---

## OT-016: Add authenticated WebSocket change notifications

**Milestone:** M2 — Offline & realtime
**Labels:** sync, backend, web, security
**Depends on:** OT-014

Implement browser-safe short-lived WebSocket authentication, authorized change-available events, reconnect/backoff, and REST pull integration.

### Acceptance criteria

- Online collaborators see changes without manual refresh or high-frequency polling.
- Long-lived credentials never appear in WebSocket URLs, logs, or metrics.
- Missed, duplicated, delayed, and disconnected WebSocket messages do not lose or corrupt changes.
- Role/session revocation closes or reauthorizes connections promptly.
- Load tests cover 50 concurrent devices without unbounded connections, memory, or event payloads.

---

## OT-017: Prove cross-client convergence and conflict behavior

**Milestone:** M2 — Offline & realtime
**Labels:** sync, testing, web
**Depends on:** OT-015, OT-016

Create a reusable synchronization test harness and user-visible conflict/rejection scenarios across multiple PWA clients and backend replicas.

### Acceptance criteria

- Automated scenarios cover concurrent add/edit/check/restore/delete/reorder, retries, stale cursors, and offline periods beyond tombstone retention.
- Independent items and fields never disappear because of whole-list last-write-wins behavior.
- All clients and a fresh snapshot converge to identical canonical state and ordering.
- Permission changes during offline work produce understandable, recoverable client outcomes.
- Failure-injection tests demonstrate no accepted mutation loss during WebSocket or push-provider outages.

---

## OT-018: Build the Expo foundation with secure multi-server profiles

**Milestone:** M3 — Mobile & notifications
**Labels:** mobile, auth, ux
**Depends on:** OT-003, OT-004

Create the Expo application, native design shell, manual server URL and setup QR onboarding, secure profile storage, authentication, and switching among multiple self-hosted servers.

### Acceptance criteria

- Users can add, validate, name, switch, and remove server profiles without mixing cached data or credentials.
- QR setup contains no unintended secrets and malformed/unreachable/incompatible servers show actionable errors.
- Sessions use platform secure storage and support listing/revocation consistent with the backend.
- Each profile maintains separate outbox, sync cursor, catalog cache, and push registration.
- iOS and Android critical onboarding/authentication flows pass on real devices.

---

## OT-019: Deliver mobile lists, quick add, and shopping interactions

**Milestone:** M3 — Mobile & notifications
**Labels:** mobile, ux, catalog
**Depends on:** OT-009, OT-018

Implement the list overview/detail, original icon catalog quick add, item editing, categories/order, favorites/recents, completed items, activity, and focused shopping mode on iOS/Android.

### Acceptance criteria

- Mobile users can complete all core planning/shopping flows without needing the PWA.
- Native layouts respect safe areas, dynamic text, screen readers, reduced motion, and system/light/dark themes.
- English/Dutch catalog search, parsing, quantity controls, and category behavior match the PWA.
- Shopping mode provides large targets and platform-appropriate optional wake lock.
- Viewer/editor restrictions and pending/error states are visible and consistent.

---

## OT-020: Add mobile offline synchronization and reconnect handling

**Milestone:** M3 — Mobile & notifications
**Labels:** mobile, sync, testing
**Depends on:** OT-014, OT-019

Implement SQLite replicas, persistent outbox, background/foreground reconnect, WebSocket lifecycle, stale snapshots, and multi-profile isolation for native apps.

### Acceptance criteria

- All SYNC-02 operations work in airplane mode and survive force-close/restart.
- Reconnection converges with PWA and other mobile devices using the shared protocol and deterministic conflict rules.
- Switching server profiles never sends one server's mutations or credentials to another.
- Users receive clear pending/rejected/resnapshot states and sign-out warnings for unsynced work.
- Real-device tests cover offline shopping, process death, revoked access, token expiry, and reconnect.

---

## OT-021: Implement notification preferences and self-hosted Web Push

**Milestone:** M3 — Mobile & notifications
**Labels:** notifications, backend, web, security
**Depends on:** OT-006, OT-009

Add per-user/per-event preferences, debouncing/collapsing, activity integration, VAPID Web Push subscriptions, delivery cleanup, and notification administration.

### Acceptance criteria

- Supported events are configurable and own actions never notify the actor.
- Rapid edits/reorders collapse rather than producing notification floods.
- VAPID keys/subscriptions are protected, invalid endpoints are removed, and push failures do not block list mutations.
- Payloads contain no credentials/recovery/invite secrets and follow minimum-content rules.
- PWA tests cover permission denial, unsupported browsers, unsubscribe, retention, and disabled notifications.

---

## OT-022: Integrate Expo Push Service for iOS and Android

**Milestone:** M3 — Mobile & notifications
**Labels:** notifications, mobile, backend, docs
**Depends on:** OT-020, OT-021

Register per-profile Expo push tokens, send native notifications through Expo Push Service, process receipts, handle token invalidation, and document the external dependency.

### Acceptance criteria

- A device has independent registration state for every server profile and receives only authorized household events.
- Expo push receipts/errors are processed idempotently and invalid tokens are disabled without affecting other devices.
- Native preferences/debouncing/own-action exclusion match Web Push behavior.
- Tapping a notification opens the correct server profile/list after authentication and handles deleted targets safely.
- Documentation discloses Expo/Apple/Google dependencies, payload behavior, setup, privacy, and troubleshooting.

---

## OT-023: Implement versioned full JSON backup and fresh-server restore

**Milestone:** M4 — Public release
**Labels:** backend, security, release, testing
**Depends on:** OT-013, OT-017

Implement owner-only export and transactional fresh-server restore for all non-secret household data, with documented schema versions and explicit credential reconfiguration.

### Acceptance criteria

- Export includes all DATA-01 content and excludes every DATA-02 secret, with tested log/error redaction.
- Restore prevalidates format/compatibility, cannot target a non-fresh server, and produces a summary without partial silent success.
- Restored local users require admin recovery; unexpected OIDC identities, sessions, push tokens, and recovery grants never gain access.
- Malformed/oversized/malicious JSON cannot execute code, fetch URLs, or exhaust resources without controlled failure.
- Round-trip tests compare canonical state and documentation includes PostgreSQL snapshots and restore drills.

---

## OT-024: Add production observability and retention operations

**Milestone:** M4 — Public release
**Labels:** release, backend, security
**Depends on:** OT-002, OT-014

Complete structured redacted logs, readiness/liveness, optional Prometheus metrics, cleanup/job monitoring, and operational dashboards/alerts documentation.

### Acceptance criteria

- Operators can diagnose API, migration, WebSocket, sync, cleanup, Web Push, and Expo Push health without item content or secrets in telemetry.
- Metrics use bounded-cardinality labels and are optional/configurable.
- Health checks distinguish live process from unavailable required dependencies and do not leak configuration.
- Retention and failed-job behavior expose counters/logs suitable for home-server troubleshooting.
- Documentation includes backup monitoring, disk growth, upgrade, rollback, and common failure procedures.

---

## OT-025: Perform authentication, authorization, and privacy hardening

**Milestone:** M4 — Public release
**Labels:** security, backend, web, mobile, testing
**Depends on:** OT-005, OT-015, OT-022

Threat-model and test the complete release, including setup/invite/recovery/OIDC, sync authorization, WebSocket tickets, storage, exports, dependencies, and external-service privacy.

### Acceptance criteria

- Role/tenant/object authorization tests cover REST, sync, exports, realtime, push, and admin routes.
- Security review verifies Argon2id parameters, token entropy/storage/expiry, session rotation, CSRF/CORS, rate limits, proxy headers, and security headers.
- Web/mobile local data and sign-out/profile removal behavior match documented guarantees.
- Dependency/container scanning and private vulnerability reporting are configured; release-blocking findings are resolved or explicitly risk-assessed.
- Privacy documentation accurately lists OIDC, browser push, Expo/Apple/Google, and all other outbound calls; no analytics exists.

---

## OT-026: Validate accessibility, localization, and release-profile performance

**Milestone:** M4 — Public release
**Labels:** ux, testing, web, mobile
**Depends on:** OT-012, OT-020

Audit critical flows against WCAG 2.2 AA-oriented criteria, complete English/Dutch coverage, and test the specified household scale on modest AMD64/ARM-compatible deployment targets.

### Acceptance criteria

- Keyboard, visible focus, contrast, touch targets, reduced motion, and screen-reader checks cover core PWA/mobile/admin flows.
- Automated checks are supplemented by manual VoiceOver/TalkBack and keyboard results with no release-blocking issues.
- English/Dutch UI, catalog, units, aliases, validation, and quantity/date formatting have completeness checks.
- The 25-member/100-list/1,000-item/50-device test profile meets documented responsiveness targets or has explicit resolved optimizations.
- Large lists, years of retained activity, offline startup, and low-memory mobile behavior remain usable.

---

## OT-027: Automate full release quality gates and migration testing

**Milestone:** M4 — Public release
**Labels:** testing, release, sync
**Depends on:** OT-017, OT-020

Consolidate backend/frontend/sync suites, OpenAPI checks, E2E, Docker smoke tests, migration tests, and real-device release checklists into a repeatable release candidate process.

### Acceptance criteria

- CI runs every SPEC section 10 automated gate and reports artifacts for failures.
- Previous-release database migration, rollback/recovery documentation, and fresh-install paths are both tested.
- Offline/conflict tests run deterministically and concurrency/failure-injection regressions block release.
- A documented real-device matrix verifies onboarding, server switching, offline restart/reconnect, shopping, and push.
- Release candidate results link to the exact commit and generated API/client/catalog versions.

---

## OT-028: Publish complete user, administrator, and developer documentation

**Milestone:** M4 — Public release
**Labels:** docs, release, catalog
**Depends on:** OT-002, OT-013, OT-023

Build the Docusaurus site covering installation, usage, security/privacy, push dependencies, backup/restore, API/sync, backup format, and catalog contributions.

### Acceptance criteria

- A new administrator can install, secure, invite, back up, restore, and upgrade using documentation alone.
- PWA/mobile users can follow server URL/QR/profile, offline, notification, and shopping guides.
- OIDC, admin recovery, Web Push, Expo Push, no-SMTP behavior, retention, and no-E2EE limitations are explicit.
- OpenAPI, sync invariants, backup schema, catalog/artwork licensing, and contribution guides are versioned with releases.
- Documentation builds in CI, has no broken internal links, and uses only original/properly licensed screenshots/assets.

---

## OT-029: Automate semantic releases and publish all client artifacts

**Milestone:** M4 — Public release
**Labels:** release, mobile, backend, docs
**Depends on:** OT-027, OT-028

Configure release-please, changelogs, semantic versions, multi-architecture GHCR images, App Store/Google Play delivery, and signed Android APK artifacts.

### Acceptance criteria

- A tagged release maps to immutable backend/web/mobile/docs/catalog/API versions and reproducible release notes.
- GHCR publishes tested `linux/amd64` and `linux/arm64` images; production guidance recommends stable version pins.
- App Store, Google Play, and release APK builds contain the correct server-selection behavior and privacy disclosures.
- Signing/store/Expo credentials remain outside the repository and release failures cannot publish partial unlabeled artifacts silently.
- Installation/upgrade/rollback instructions are verified against the published artifacts.

---

## OT-030: Add integrated offline-capable pantry inventory

**Milestone:** Later — Pantry & barcodes
**Labels:** post-mvp, backend, web, mobile, sync
**Depends on:** OT-029

Specify and implement pantry locations, stock quantities, optional low-stock thresholds, purchased-item transfer, and restocking through shopping lists using existing auth/sync/backup foundations.

### Acceptance criteria

- A pantry workflow specification defines locations, units, stock adjustments, optional transfer prompts, and low-stock rules before implementation.
- Pantry data uses the same role checks, deterministic offline sync, activity, retention choices, and versioned backup/restore guarantees as lists.
- Users can optionally move purchased items to stock and send low-stock items back without forced automation or duplicate loops.
- English/Dutch UI and PWA/iOS/Android accessibility/offline behavior match core lists.
- Expiry tracking remains excluded unless separately specified.

---

## OT-031: Add barcode scanning with optional Open Food Facts lookup

**Milestone:** Later — Pantry & barcodes
**Labels:** post-mvp, mobile, catalog, privacy
**Depends on:** OT-029

Implement native barcode scanning, local household barcode mappings, optional Open Food Facts lookup/cache, correction workflows, and list/pantry integration with license and privacy safeguards.

### Acceptance criteria

- Users can scan to prefill/correct a product and add it to a list or pantry without requiring external lookup.
- External lookup is optional, disclosed, failure-tolerant, and never blocks ordinary text/catalog entry.
- Cached results have source/version/attribution and do not silently relicense Open Food Facts-derived data under MIT.
- ODbL attribution/share-alike and product-image licensing receive documented review before release.
- Barcode data, corrections, offline behavior, permissions, and backups are tested across server profiles and clients.
