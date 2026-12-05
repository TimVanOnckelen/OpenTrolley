import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { parseEndpointAllowlist } from "./modules/notifications/endpoint.js";
import { pickSettingEnv } from "./modules/settings/registry.js";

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
  /** "false" disables password sign-in (requires OIDC to be configured). */
  LOCAL_LOGIN_ENABLED: boolString.default(true),
  OIDC_ISSUER: z.string().url().optional(),
  OIDC_CLIENT_ID: z.string().min(1).optional(),
  OIDC_CLIENT_SECRET: z.string().min(1).optional(),
  /** Defaults to `${PUBLIC_URL}/api/v1/auth/oidc/callback`. */
  OIDC_REDIRECT_URI: z.string().url().optional(),
  OIDC_BUTTON_LABEL: z.string().min(1).max(60).default("Sign in with SSO"),
  OIDC_SCOPES: z.string().default("openid email profile"),
  /** Extra comma separated origins allowed to open the WebSocket (besides PUBLIC_URL). */
  WS_ALLOWED_ORIGINS: z.string().default(""),
  WS_MAX_CONNECTIONS_PER_USER: z.coerce.number().int().min(1).default(8),
  WS_HEARTBEAT_SECONDS: z.coerce.number().positive().default(30),
  /** How often live sockets are re-authenticated as a safety net. */
  WS_REVALIDATE_SECONDS: z.coerce.number().positive().default(60),
  WS_AUTH_TIMEOUT_SECONDS: z.coerce.number().positive().default(10),
  /** Max inbound client messages per connection per 10 seconds. */
  WS_MESSAGE_LIMIT: z.coerce.number().int().min(1).default(30),
  /** Largest accepted backup upload (bytes) on the restore endpoint. */
  BACKUP_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(1024 * 1024)
    .default(128 * 1024 * 1024),
  /** Expose Prometheus metrics at /metrics (off by default). */
  METRICS_ENABLED: boolString.default(false),
  /** Bearer token for /metrics; without it only internal clients may scrape. */
  METRICS_TOKEN: z.string().min(16).optional(),
  /** Include client IP addresses in request logs (off by default: personal data). */
  LOG_CLIENT_IP: boolString.default(false),
  /** How long to wait for the database at startup (exponential backoff). */
  DB_CONNECT_MAX_WAIT_SECONDS: z.coerce.number().min(0).default(60),
  JOBS_ENABLED: boolString.default(true),
  /** "false" turns the whole notification pipeline and push sending off. */
  NOTIFICATIONS_ENABLED: boolString.default(true),
  /** Related changes to one list collapse into one notification per window. */
  NOTIFY_DEBOUNCE_SECONDS: z.coerce.number().min(0).max(3600).default(60),
  NOTIFY_WORKER_INTERVAL_SECONDS: z.coerce.number().positive().default(5),
  NOTIFY_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  PUSH_MAX_REGISTRATIONS_PER_USER: z.coerce.number().int().min(1).default(10),
  /** Comma separated hosts (`*.example.com` wildcards, optional `:port`) Web Push endpoints may use. Empty = built-in list of browser push services. */
  PUSH_ENDPOINT_ALLOWLIST: z.string().default(""),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  LOGIN_RATE_LIMIT_WINDOW_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(60),
});

export type OidcConfig = {
  issuer: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  buttonLabel: string;
  scopes: string;
};

export type Config = {
  /** Registered runtime-setting overrides from the environment (lock settings). Never logged. */
  settingEnv: Record<string, string>;
  /** Whether to start the in-process job scheduler (server bootstrap only). */
  jobsEnabled: boolean;
  backupMaxBytes: number;
  metrics: { enabled: boolean; token: string | undefined };
  logClientIp: boolean;
  dbConnectMaxWaitMs: number;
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
  localLoginEnabled: boolean;
  ws: {
    allowedOrigins: string[];
    maxConnectionsPerUser: number;
    heartbeatMs: number;
    revalidateMs: number;
    authTimeoutMs: number;
    messageLimit: number;
  };
  notifications: {
    enabled: boolean;
    debounceMs: number;
    workerIntervalMs: number;
    maxAttempts: number;
    maxRegistrationsPerUser: number;
    /** Allowed Web Push endpoint host patterns (SSRF guard); never empty. */
    endpointAllowlist: string[];
  };
  /** Present only when OIDC is fully configured. */
  oidc: OidcConfig | undefined;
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
  const oidcParts = [e.OIDC_ISSUER, e.OIDC_CLIENT_ID, e.OIDC_CLIENT_SECRET];
  if (oidcParts.some(Boolean) && !oidcParts.every(Boolean)) {
    throw new Error(
      "Invalid configuration:\n  OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET must be set together",
    );
  }
  let oidc: OidcConfig | undefined;
  if (e.OIDC_ISSUER && e.OIDC_CLIENT_ID && e.OIDC_CLIENT_SECRET) {
    const redirectUri =
      e.OIDC_REDIRECT_URI ??
      (e.PUBLIC_URL
        ? `${e.PUBLIC_URL.replace(/\/+$/, "")}/api/v1/auth/oidc/callback`
        : undefined);
    if (!redirectUri) {
      throw new Error(
        "Invalid configuration:\n  OIDC_REDIRECT_URI (or PUBLIC_URL) is required when OIDC is configured",
      );
    }
    oidc = {
      issuer: e.OIDC_ISSUER,
      clientId: e.OIDC_CLIENT_ID,
      clientSecret: e.OIDC_CLIENT_SECRET,
      redirectUri,
      buttonLabel: e.OIDC_BUTTON_LABEL,
      scopes: e.OIDC_SCOPES,
    };
  }
  if (!e.LOCAL_LOGIN_ENABLED && !oidc) {
    throw new Error(
      "Invalid configuration:\n  LOCAL_LOGIN_ENABLED=false requires OIDC to be configured",
    );
  }
  const hour = 3_600_000;
  return {
    settingEnv: pickSettingEnv(cleaned),
    jobsEnabled: e.JOBS_ENABLED,
    backupMaxBytes: e.BACKUP_MAX_BYTES,
    metrics: { enabled: e.METRICS_ENABLED, token: e.METRICS_TOKEN },
    logClientIp: e.LOG_CLIENT_IP,
    dbConnectMaxWaitMs: e.DB_CONNECT_MAX_WAIT_SECONDS * 1000,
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
    localLoginEnabled: e.LOCAL_LOGIN_ENABLED,
    ws: {
      allowedOrigins: [
        ...(e.PUBLIC_URL ? [new URL(e.PUBLIC_URL).origin] : []),
        ...e.WS_ALLOWED_ORIGINS.split(",")
          .map((o) => o.trim().replace(/\/+$/, ""))
          .filter(Boolean),
      ],
      maxConnectionsPerUser: e.WS_MAX_CONNECTIONS_PER_USER,
      heartbeatMs: e.WS_HEARTBEAT_SECONDS * 1000,
      revalidateMs: e.WS_REVALIDATE_SECONDS * 1000,
      authTimeoutMs: e.WS_AUTH_TIMEOUT_SECONDS * 1000,
      messageLimit: e.WS_MESSAGE_LIMIT,
    },
    notifications: {
      enabled: e.NOTIFICATIONS_ENABLED,
      debounceMs: e.NOTIFY_DEBOUNCE_SECONDS * 1000,
      workerIntervalMs: e.NOTIFY_WORKER_INTERVAL_SECONDS * 1000,
      maxAttempts: e.NOTIFY_MAX_ATTEMPTS,
      maxRegistrationsPerUser: e.PUSH_MAX_REGISTRATIONS_PER_USER,
      endpointAllowlist: parseEndpointAllowlist(e.PUSH_ENDPOINT_ALLOWLIST),
    },
    oidc,
  };
}
