## Summary

<!-- What does this PR change, and why? Link the issue (e.g. "Closes #123"). -->

## Checklist

- [ ] `npm run check` passes locally (generate:check, format, lint, typecheck, tests, build)
- [ ] Commit/PR title follows Conventional Commits; breaking changes are marked with `!` or a `BREAKING CHANGE:` footer
- [ ] Changed the REST contract? Updated `packages/api-client/openapi/openapi.yaml`, ran `npm run generate` and committed the generated schema
- [ ] Changed the database schema? Added a committed Prisma migration (never edit applied migrations)
- [ ] UI strings added in both English and Dutch
- [ ] Updated the docs required by the "Documentation" table in [AGENTS.md](../AGENTS.md#documentation), or added the `docs-not-needed` label / a `Docs-not-needed: <reason>` line
- [ ] Tested manually (describe below)

## How was this tested?

<!-- Steps you took to verify the change -->
