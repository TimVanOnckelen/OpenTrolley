---
title: Repository conventions
description: The rules in AGENTS.md that every contributor and AI agent follows.
---

# Repository conventions

[`AGENTS.md`](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/AGENTS.md) is the single source of rules for humans and AI agents (`CLAUDE.md` only imports it). The most important ones:

- **Conventional Commits** (`feat`, `fix`, `docs`, `refactor`, `test`, `build`, `ci`, `chore`, `perf`). Mark breaking changes with `!` or a `BREAKING CHANGE:` footer; release-please builds the changelog and version bump from them.
- **The OpenAPI contract is the source of truth**; regenerate and commit the client schema with every contract change. CI fails on unmarked breaking changes.
- **Migrations are append-only**; the server refuses to start on a database migrated by a newer version.
- **Authorization on every mutation**, tested for each role.
- **No `err.message` leaks** to clients; use the error envelope with a stable `code`.
- **Every UI string exists in English and Dutch.**
- **Documentation is mandatory for every `feat`** in the same pull request. CI's `docs-required` job maps changed code to the page below; override only with the `docs-not-needed` label or a `Docs-not-needed: <reason>` line.
- **Secrets** live only in GitHub secrets, never in the repository. GitHub Actions are pinned to full commit SHAs.

## Which page to update

| Change                                                      | Page                                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Sync protocol, WebSocket messages, conflict rules           | [Sync protocol](./sync-protocol.md)                                                                           |
| Backup/export format, restore behavior                      | [Backup format](./backup-format.md) and [Operations](/admin/operations)                                       |
| Database schema or migrations                               | [Operations](/admin/operations), [Upgrades](/admin/upgrades)                                                  |
| Environment variable, config, image, Compose or deploy step | [Environment reference](/admin/environment) (run `npm run docs:env`) and [Stack reference](/admin/deployment) |
| Push, notification channels or preferences                  | [Notifications and push](/admin/notifications)                                                                |
| Mobile app behavior, server switching, EAS configuration    | [Mobile app](./mobile.md)                                                                                     |
| Catalog content, licensing or format                        | [Catalog](./catalog.md)                                                                                       |
| Test tooling, e2e, CI gates                                 | [Testing](./testing.md)                                                                                       |
| Release process, workflows, secrets, device matrix          | [Releasing](./releasing.md)                                                                                   |
| Design tokens, shared UI                                    | [Style guide](./design-style-guide.md)                                                                        |
| User-visible behavior                                       | the matching page of the [user guide](/user/getting-started)                                                  |

See also [CONTRIBUTING.md](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/CONTRIBUTING.md) and
[AI-GUIDELINES.md](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/AI-GUIDELINES.md).
