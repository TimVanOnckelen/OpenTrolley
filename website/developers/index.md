---
id: index
title: Developer guide
slug: /
description: Architecture, contracts and contribution guides for OpenTrolley.
---

# Developer guide

OpenTrolley is an npm-workspaces TypeScript monorepo. These pages explain how it fits together and how to contribute.

| Start with                                            | If you want to...                                           |
| ----------------------------------------------------- | ----------------------------------------------------------- |
| [Architecture](./architecture.md)                     | understand the components and data flow                     |
| [Local development](./local-development.md)           | run the stack and the checks on your machine                |
| [Repository conventions](./repository-conventions.md) | follow the rules in `AGENTS.md` (commits, docs, migrations) |
| [API contract](./api.md)                              | use the REST API or the generated TypeScript client         |
| [Sync protocol](./sync-protocol.md)                   | implement or debug offline synchronization and WebSockets   |
| [Backup format](./backup-format.md)                   | inspect or migrate your own data                            |
| [Catalog](./catalog.md)                               | contribute grocery vocabulary or artwork                    |
| [Testing](./testing.md)                               | write or run unit, integration, e2e and performance tests   |
| [Releasing](./releasing.md)                           | cut a release                                               |

The product requirements are in the [specification](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/docs/SPEC.md) and the
[backlog](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/docs/BACKLOG.md), which stay in the repository.
