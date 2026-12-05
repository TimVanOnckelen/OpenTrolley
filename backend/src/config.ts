import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

const boolString = z
  .enum(["true", "false", "1", "0"])
  .transform((value) => value === "true" || value === "1");

/** Parses the TRUST_PROXY env var into the value Fastify's `trustProxy` expects. */
export function parseTrustProxy(value: string): boolean | number | string[] {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "false" || trimmed === "0") return false;
  if (trimmed === "true") return true;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  return trimmed
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  /** "false" (default), "true", a hop count, or comma separated IPs/CIDRs. */
  TRUST_PROXY: z.string().default("false"),
  /** Public base URL, e.g. https://lists.example.com. Informational + cookie security default. */
  PUBLIC_URL: z.string().url().optional(),
  /** Defaults to true in production and when PUBLIC_URL is https. */
  COOKIE_SECURE: boolString.optional(),
  DATA_DIR: z.string().default("./data"),
  /** HMAC secret for CSRF tokens. Generated into DATA_DIR on first start when unset. */
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET must be at least 32 characters")
    .optional(),
  RUN_MIGRATIONS: boolString.default(true),
  WEB_DIST_DIR: z.string().default(resolve(repoRoot, "web/dist")),
  ADMIN_DIST_DIR: z.string().default(resolve(repoRoot, "backend/admin/dist")),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(100).default(10_000),
  WEB_SESSION_TTL_HOURS: z.coerce
    .number()
    .positive()
    .default(24 * 30),
  WEB_SESSION_IDLE_HOURS: z.coerce
    .number()
    .positive()
    .default(24 * 14),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().positive().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().positive().default(90),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  LOGIN_RATE_LIMIT_WINDOW_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(60),
});

export type Config = {
  nodeEnv: "development" | "test" | "production";
  host: string;
  port: number;
  databaseUrl: string;
  logLevel: string;
  trustProxy: boolean | number | string[];
  publicUrl: string | undefined;
  cookieSecure: boolean;
  dataDir: string;
  sessionSecret: string | undefined;
  runMigrations: boolean;
  webDistDir: string;
  adminDistDir: string;
  shutdownTimeoutMs: number;
  webSessionTtlMs: number;
  webSessionIdleMs: number;
  accessTokenTtlMs: number;
  refreshTokenTtlMs: number;
  loginRateLimit: { max: number; windowMs: number };
};

export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): Config {
  // Empty values (e.g. `SESSION_SECRET=` from a compose file) mean "unset".
  const cleaned = Object.fromEntries(
    Object.entries(env).filter(([, value]) => value !== ""),
  );
  const parsed = envSchema.safeParse(cleaned);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  ${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid configuration:\n${problems}`);
  }
  const e = parsed.data;
  const hour = 3_600_000;
  return {
    nodeEnv: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    logLevel: e.LOG_LEVEL,
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    publicUrl: e.PUBLIC_URL,
    cookieSecure:
      e.COOKIE_SECURE ??
      (e.PUBLIC_URL
        ? e.PUBLIC_URL.startsWith("https://")
        : e.NODE_ENV === "production"),
    dataDir: resolve(e.DATA_DIR),
    sessionSecret: e.SESSION_SECRET,
    runMigrations: e.RUN_MIGRATIONS,
    webDistDir: resolve(e.WEB_DIST_DIR),
    adminDistDir: resolve(e.ADMIN_DIST_DIR),
    shutdownTimeoutMs: e.SHUTDOWN_TIMEOUT_MS,
    webSessionTtlMs: e.WEB_SESSION_TTL_HOURS * hour,
    webSessionIdleMs: e.WEB_SESSION_IDLE_HOURS * hour,
    accessTokenTtlMs: e.ACCESS_TOKEN_TTL_MINUTES * 60_000,
    refreshTokenTtlMs: e.REFRESH_TOKEN_TTL_DAYS * 24 * hour,
    loginRateLimit: {
      max: e.LOGIN_RATE_LIMIT_MAX,
      windowMs: e.LOGIN_RATE_LIMIT_WINDOW_SECONDS * 1000,
    },
  };
}
