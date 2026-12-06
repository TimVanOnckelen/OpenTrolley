# Releasing

Every release maps to one semantic version that is shared by the server image, web PWA, admin UI,
mobile apps, API client, catalog and docs. Releases are cut by
[release-please](https://github.com/googleapis/release-please) from Conventional Commits.

## How a release happens

1. Merge changes to `main` using Conventional Commits (`feat`, `fix`, ... ; `!` or a
   `BREAKING CHANGE:` footer for breaking changes).
2. release-please keeps an open **release PR** that bumps the version (pre-1.0: `feat` bumps the
   minor, `fix` the patch, breaking changes also the minor) in the root and every workspace
   `package.json` and the mobile app config (`.github/release-please-config.json`, state in
   `.release-please-manifest.json`) and updates `CHANGELOG.md`.
3. Merging the release PR creates the tag `vX.Y.Z` and a **draft** GitHub Release. The
   `release-please` workflow then, in the same run:
   - builds and pushes the multi-arch image `ghcr.io/timvanonckelen/opentrolley` with the tags
     `X.Y.Z`, `X.Y` and `latest` (`docker-publish.yml`; amd64 and arm64 build natively, then one
     manifest list is created from the two digests);
   - builds the Android APK with EAS and attaches it with a checksum (`mobile-build.yml`);
   - starts the App Store / Google Play production build and submission (not awaited);
   - attaches `docker-compose.yml` pinned to the version, `env.example`, the Caddy and Cloudflare
     Tunnel overlays, `Caddyfile`, `generate-env.sh` and `SHA256SUMS`, and appends the image
     digest and commit to the release notes;
   - **publishes the draft** only after all of the above that are required succeeded.
4. If any required job fails the release stays a draft and nothing is announced. Fix the cause and
   re-run the failed jobs; the publish job follows automatically.

Merges to `main` also publish the rolling `dev` image (`docker-dev.yml`). `dev` is for testing only.

## Credentials and settings (outside the repository)

| Setting                   | Where                             | Purpose                                                                                                        |
| ------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `EXPO_TOKEN`              | repository secret                 | EAS builds and store submission. Without it mobile jobs skip with a notice                                     |
| Store/signing credentials | stored in EAS (`eas credentials`) | App Store Connect API key, Google Play service account, Android keystore                                       |
| Workflow permissions      | Settings > Actions                | "Read and write permissions" and "Allow GitHub Actions to create and approve pull requests" for release-please |
| Package visibility        | GHCR package settings             | Make the `opentrolley` package public after the first publish                                                  |
| Required status check     | branch protection `main`          | `CI success` (aggregates every path-filtered CI job)                                                           |
| Dependency graph          | Settings > Security               | Needed by the dependency-review job                                                                            |

No credential is ever committed or printed to logs.

## Release candidate checklist (SPEC section 10)

CI (`ci.yml`) is the automated gate for every release: generated client freshness, format, lint,
typecheck, unit tests, PostgreSQL integration tests, migration upgrade from the previous release
plus drift check and backup round-trip (`scripts/test-migrations.sh`), OpenAPI breaking-change
check, Playwright end-to-end tests (including offline and convergence scenarios), Metro bundle
verification, multi-architecture Docker build with a fresh-start compose smoke test and
persistence check, dependency review, ShellCheck and the pinned-actions check.
Failure artifacts: Playwright traces (`e2e-report`) and compose logs in the job output.

The commit of the release tag identifies the exact generated API client, catalog and sync
protocol versions; the release notes link the image digest and commit.

### Manual real-device matrix

Run on a build from the release tag before the store submission is released to users:

| Flow                                                           | iOS | Android | PWA |
| -------------------------------------------------------------- | --- | ------- | --- |
| Onboarding: install, scan setup QR / enter server URL, sign in |     |         |     |
| Server switching between two servers                           |     |         |     |
| Offline edit, app restart, reconnect, convergence              |     |         |     |
| Shopping mode with a second device                             |     |         |     |
| Push registration and delivery (and disabling it)              |     |         |     |
| Privacy disclosures match the store listing                    |     |         |     |

## Upgrade and rollback verification

Before announcing a release, install the previous release's published compose files, create
data, switch `OPENTROLLEY_VERSION` to the new version, run `docker compose pull && docker compose up -d`
and confirm health, then follow the rollback procedure in [Operations](/admin/operations)
(restore the pre-upgrade backup; the downgrade guard refuses to start on a newer schema).
