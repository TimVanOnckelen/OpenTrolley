# AI-assisted development guidelines

How to use AI tools responsibly when contributing to OpenTrolley. The rules for agents and humans alike live in [AGENTS.md](AGENTS.md); this file adds guidance on working with AI.

## When to use AI

- **Good fits:** scaffolding, tests and fixtures, documentation drafts, refactoring, repetitive edits, exploring unfamiliar code.
- **Exercise caution:** business logic, authentication and authorization, database migrations (data loss is irreversible), sync/conflict rules, breaking API changes, performance-critical code. AI drafts; a human understands and decides.
- **Not recommended:** privacy and data-collection policy decisions, product and UX direction, writing commit messages that must reflect the author's real intent.

## Before starting

1. Read [AGENTS.md](AGENTS.md) and the relevant section of [docs/SPEC.md](docs/SPEC.md).
2. Look at existing patterns (folder structure, naming, tests) and follow them.
3. Know the constraints: ESM, TypeScript strict, the OpenAPI contract is the source of truth, English and Dutch strings, no tracking or phone-home, no Bring! assets.

## Working with AI

- Be specific: name the file, function and behavior; point at an existing pattern to copy; say what is out of scope.
- Review everything. Read the full diff, check it against the spec, and run `npm run check`. Generated tests can pass without proving anything.
- For backend changes run the integration tests against a real PostgreSQL (`TEST_DATABASE_URL`).
- Never paste secrets, tokens, customer data or production backups into an AI tool.

## Code quality

- No `any`; keep strict TypeScript. Validate input at boundaries with zod.
- Do not leak internal error messages to clients; use the standard error envelope with a stable `code`.
- Every mutation needs an authorization check and a test for the role boundary.
- Default to no comments; add one only when the reason is not obvious.
- Do not abstract before the third repetition.
- Commit generated files (`packages/api-client/src/generated`) only through `npm run generate`.

## Common pitfalls

- Changing a response shape without checking the web and mobile clients and the sync protocol.
- Editing an already-applied Prisma migration instead of adding a new one.
- Updating code but not the docs listed in the AGENTS.md "Documentation" table (CI's `docs-required` job will fail).
- Adding native dependencies to `mobile/` by hand instead of `npx expo install`.
- Trusting AI-written code because it looks plausible.

## Attribution

You are responsible for every line you submit, regardless of how it was produced. Disclose significant AI assistance in the PR description when asked by a maintainer.
