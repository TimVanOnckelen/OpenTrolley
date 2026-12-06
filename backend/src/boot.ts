import { readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { PrismaClient } from "@prisma/client";

import { serverVersion } from "./version.js";

/** This build's own migrations (backend/prisma/migrations, shipped in the image). */
export const MIGRATIONS_DIR = fileURLToPath(
  new URL("../prisma/migrations", import.meta.url),
);

type Raw = Pick<PrismaClient, "$queryRaw">;

export async function readLocalMigrations(
  dir: string = MIGRATIONS_DIR,
): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory()).map((e) => e.name);
}

/** Applied (finished, not rolled back) migrations, or null for a never-migrated database. */
export async function readAppliedMigrations(db: Raw): Promise<string[] | null> {
  const [row] = await db.$queryRaw<{ present: boolean }[]>`
    SELECT to_regclass('_prisma_migrations') IS NOT NULL AS present`;
  if (!row?.present) return null;
  const rows = await db.$queryRaw<{ migration_name: string }[]>`
    SELECT migration_name FROM _prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
  return rows.map((r) => r.migration_name);
}

/** Applied migrations this build does not ship: the database is newer than the code. */
export function findUnknownMigrations(
  applied: string[] | null,
  local: string[],
): string[] {
  if (!applied) return [];
  const known = new Set(local);
  return applied.filter((name) => !known.has(name)).sort();
}

export class DatabaseNewerError extends Error {
  constructor(
    message: string,
    readonly unknownMigrations: string[],
  ) {
    super(message);
    this.name = "DatabaseNewerError";
  }
}

/**
 * Downgrade guard: refuses to start when the database was migrated by a newer
 * release (older code on a newer schema can corrupt data, even on reads).
 * Must run before `prisma migrate deploy`, which does not treat it as an error.
 */
export async function assertDatabaseNotNewer(
  db: Raw,
  version: string = serverVersion,
  migrationsDir: string = MIGRATIONS_DIR,
): Promise<void> {
  const unknown = findUnknownMigrations(
    await readAppliedMigrations(db),
    await readLocalMigrations(migrationsDir),
  );
  if (unknown.length === 0) return;
  throw new DatabaseNewerError(
    `Refusing to start: the database was upgraded by a newer OpenTrolley than this one (${version}). ` +
      `It has migration(s) this version does not know about: ${unknown.join(", ")}. ` +
      `Nothing was migrated or started. Run the newer image again, or restore a database backup taken before the upgrade (website/docs/admin/operations.md, "Upgrades and downgrades").`,
    unknown,
  );
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Waits for the database to accept connections, with exponential backoff
 * (0.5 s doubling up to 5 s) for at most `maxWaitMs`, so `docker compose up`
 * works while PostgreSQL is still starting. Returns a connected client.
 */
export async function connectWithBackoff(
  databaseUrl: string,
  maxWaitMs: number,
  log: (message: string, fields?: Record<string, unknown>) => void,
): Promise<PrismaClient> {
  const deadline = Date.now() + maxWaitMs;
  let delay = 500;
  for (let attempt = 1; ; attempt++) {
    const prisma = new PrismaClient({
      datasources: { db: { url: databaseUrl } },
    });
    try {
      await prisma.$queryRaw`SELECT 1`;
      return prisma;
    } catch (error) {
      await prisma.$disconnect().catch(() => undefined);
      if (Date.now() + delay > deadline) {
        throw new Error(
          `The database is not reachable after ${attempt} attempts (${error instanceof Error ? error.name : "error"}). Check DATABASE_URL and that PostgreSQL is running.`,
          { cause: error },
        );
      }
      log("database not ready; retrying", { attempt, retryInMs: delay });
      await sleep(delay);
      delay = Math.min(delay * 2, 5000);
    }
  }
}

/** Startup checks shared by the server entry point: reachability, then the downgrade guard. */
export async function preflight(
  databaseUrl: string,
  maxWaitMs: number,
  log: (message: string, fields?: Record<string, unknown>) => void,
): Promise<void> {
  const prisma = await connectWithBackoff(databaseUrl, maxWaitMs, log);
  try {
    await assertDatabaseNotNewer(prisma);
  } finally {
    await prisma.$disconnect();
  }
}
