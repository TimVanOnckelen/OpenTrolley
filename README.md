# OpenTrolley

OpenTrolley is a private, self-hosted alternative to Bring! for collaborative household shopping lists. It is designed for fast item entry, pleasant shared shopping, reliable offline editing, and full control over your data.

> **Status:** specification and planning. The application has not been implemented yet.

## Product direction

- One private household per server, with multiple named shopping lists
- Installable web app plus official iOS and Android apps
- Fast catalog-backed entry with English and Dutch support
- Real-time collaboration and full offline item editing
- Categories, custom ordering, favorites, recents, and a focused shopping mode
- Local passwords and optional OIDC, with admin-controlled invitations
- Web Push and native push through Expo Push Service
- Versioned full JSON backup and restore
- Docker Compose deployment with PostgreSQL
- No ads, tracking, analytics, or phone-home behavior

Pantry inventory and barcode scanning with Open Food Facts are planned after the first public release. Recipes and meal planning are intentionally outside the current product direction.

## Planning documents

- [Product and technical specification](docs/SPEC.md)
- [Implementation backlog and milestones](docs/BACKLOG.md)

## Technology direction

The project follows the broad architecture of [Famlin](https://github.com/TimVanOnckelen/famlin): Fastify, Prisma, PostgreSQL, React, Vite, Expo/React Native, a shared typed API client, and Docker Compose.

## License

OpenTrolley is intended to be released under the [MIT License](LICENSE). Catalog data and artwork must have documented, redistribution-compatible licenses and must not copy Bring! assets.
