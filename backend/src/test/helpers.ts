import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { PrismaClient } from "@prisma/client";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";

import { buildApp } from "../app.js";
import type { PushProviders } from "../modules/notifications/providers.js";
import { loadConfig, type Config } from "../config.js";

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

export const SESSION_SECRET = "test-secret-test-secret-test-secret-1234";
export const GOOD_PASSWORD = "correct horse battery staple";

export function migrateTestDatabase(): void {
  const schema = fileURLToPath(
    new URL("../../prisma/schema.prisma", import.meta.url),
  );
  const prismaCli = fileURLToPath(
    new URL("../../../node_modules/prisma/build/index.js", import.meta.url),
  );
  execFileSync(
    process.execPath,
    [prismaCli, "migrate", "deploy", "--schema", schema],
    {
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
      stdio: "pipe",
    },
  );
}

export function assertTestDatabase(url: string | undefined): void {
  let name = "";
  try {
    name = decodeURIComponent(new URL(url ?? "").pathname.slice(1));
  } catch {
    // fall through to refusal
  }
  if (!name.includes("test") && !name.startsWith("ot_")) {
    throw new Error(
      `Refusing to reset database "${name}": its name must contain "test" or start with "ot_".`,
    );
  }
}

export async function resetDatabase(): Promise<void> {
  assertTestDatabase(TEST_DATABASE_URL);
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL! } },
  });
  try {
    // Truncate every table (feature tables have no foreign keys to households).
    const tables = await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    const list = tables.map((t) => `"${t.tablename}"`).join(", ");
    await prisma.$executeRawUnsafe(
      `TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

export function testConfig(overrides: Record<string, string> = {}): Config {
  return loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: TEST_DATABASE_URL,
    SESSION_SECRET,
    DATA_DIR: mkdtempSync(join(tmpdir(), "ot-test-")),
    WEB_DIST_DIR: "/nonexistent/web",
    ADMIN_DIST_DIR: "/nonexistent/admin",
    LOGIN_RATE_LIMIT_MAX: "1000",
    ...overrides,
  });
}

export async function createTestApp(
  overrides: Record<string, string> = {},
  logStream?: NodeJS.WritableStream,
  pushProviders?: PushProviders,
): Promise<FastifyInstance> {
  const app = await buildApp({
    config: testConfig(overrides),
    ...(pushProviders ? { pushProviders } : {}),
    logger: logStream ? true : false,
    ...(logStream ? { logStream } : {}),
  });
  await app.ready();
  return app;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function json(response: LightMyRequestResponse): any {
  return response.json();
}

export function cookieFrom(
  response: LightMyRequestResponse,
  name = "ot_session",
): string | undefined {
  const raw = response.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const entry = list.find((value) => value.startsWith(`${name}=`));
  return entry?.split(";")[0]?.slice(name.length + 1);
}

export const setupBody = (overrides: Record<string, unknown> = {}) => ({
  email: "owner@example.com",
  password: GOOD_PASSWORD,
  displayName: "Olivia Owner",
  householdName: "The Household",
  ...overrides,
});

/** Config parsing without a database (for pure config tests). */
export function loadConfigForTest(env: Record<string, string> = {}): Config {
  return loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://unused:unused@localhost:5432/unused",
    SESSION_SECRET,
    ...env,
  });
}
