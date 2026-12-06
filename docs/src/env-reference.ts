import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Environment variable reference generator (OT-028).
 *
 * Extracts every variable from the sources of truth (backend/src/config.ts zod
 * schema, the runtime-setting registry and docker-compose.yml), joins them with
 * the human descriptions below and renders the table that lives in
 * website/docs/admin/environment.md between the generated markers. A unit test
 * fails when a variable has no description or the page is stale.
 */

export type EnvVar = {
  name: string;
  group: string;
  /** Rendered default value (already formatted for display). */
  defaultValue: string;
  description: string;
};

export const START_MARKER =
  "<!-- env-table:start (generated: npm run docs:env) -->";
export const END_MARKER = "<!-- env-table:end -->";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const GROUPS = [
  "Docker Compose",
  "Server",
  "Sessions and cookies",
  "Sign-in and OIDC",
  "Realtime (WebSocket)",
  "Notifications and push",
  "Retention",
  "Backup",
  "Observability",
  "Operator CLI",
] as const;

type Meta = {
  group: (typeof GROUPS)[number];
  description: string;
  defaultValue?: string;
};

/** Human descriptions (and display-default overrides) for every variable. */
const META: Record<string, Meta> = {
  OPENTROLLEY_VERSION: {
    group: "Docker Compose",
    description:
      "Image tag of `ghcr.io/timvanonckelen/opentrolley`. Pin a released version (for example `0.3.1`) in production.",
  },
  POSTGRES_PASSWORD: {
    group: "Docker Compose",
    description:
      "PostgreSQL password used by the bundled database. Set a random value (`deploy/generate-env.sh` does). Changing it later also requires changing it inside PostgreSQL.",
  },
  OPENTROLLEY_PORT: {
    group: "Docker Compose",
    description: "Host port the app container is published on.",
  },
  OPENTROLLEY_BIND: {
    group: "Docker Compose",
    description:
      "Host address the app is published on. Loopback by default; keep it that way when a reverse proxy runs on the same host.",
  },
  NODE_ENV: {
    group: "Server",
    description:
      "`production` in the image. Controls secure-cookie defaults and logging.",
  },
  HOST: {
    group: "Server",
    description: "Address the HTTP server binds to inside the container.",
  },
  PORT: {
    group: "Server",
    description: "Port the HTTP server listens on inside the container.",
  },
  DATABASE_URL: {
    group: "Server",
    description:
      "PostgreSQL connection string. Required. Set by the Compose file for the bundled database.",
    defaultValue: "(required)",
  },
  PUBLIC_URL: {
    group: "Server",
    description:
      "Public base URL users reach the server on, for example `https://lists.example.com`. An `https://` URL turns on secure cookies, is the WebSocket origin and the default OIDC redirect base.",
    defaultValue: "(unset; `http://localhost:3000` in the Compose file)",
  },
  TRUST_PROXY: {
    group: "Server",
    description:
      "`false`, `true`, a number of proxy hops, or a comma separated list of proxy IPs/CIDRs whose `X-Forwarded-*` headers are trusted. See [Reverse proxy](./reverse-proxy.md#trusted-proxies).",
  },
  DATA_DIR: {
    group: "Server",
    description:
      "Application data directory (generated secrets in `secrets.json`). Mounted as the `app-data` volume in Compose.",
    defaultValue: "`./data` (`/data` in the image)",
  },
  RUN_MIGRATIONS: {
    group: "Server",
    description:
      "Apply pending database migrations on start. Set `false` only when you run migrations yourself.",
  },
  WEB_DIST_DIR: {
    group: "Server",
    description:
      "Directory of the built PWA. Already set correctly in the image.",
    defaultValue: "(bundled `web/dist`)",
  },
  ADMIN_DIST_DIR: {
    group: "Server",
    description:
      "Directory of the built admin UI served at `/admin`. Already set in the image.",
    defaultValue: "(bundled `backend/admin/dist`)",
  },
  SHUTDOWN_TIMEOUT_MS: {
    group: "Server",
    description:
      "Maximum time to drain in-flight requests after SIGTERM before exiting.",
  },
  DB_CONNECT_MAX_WAIT_SECONDS: {
    group: "Server",
    description:
      "How long to wait for PostgreSQL at start (exponential backoff) before giving up.",
  },
  JOBS_ENABLED: {
    group: "Server",
    description:
      "Run the in-process scheduler (retention cleanup, notification worker). Only disable for debugging.",
  },
  LOG_LEVEL: {
    group: "Observability",
    description:
      "Log level: `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. Secrets, tokens and cookies are always redacted.",
  },
  LOG_CLIENT_IP: {
    group: "Observability",
    description:
      "Include client IP addresses in request logs. Off by default because they are personal data.",
  },
  METRICS_ENABLED: {
    group: "Observability",
    description: "Expose Prometheus metrics at `/metrics`.",
  },
  METRICS_TOKEN: {
    group: "Observability",
    description:
      "Bearer token (at least 16 characters) required to scrape `/metrics`. Without it only internal clients may scrape.",
    defaultValue: "(unset)",
  },
  COOKIE_SECURE: {
    group: "Sessions and cookies",
    description:
      "Force the cookie `Secure` flag on or off. Derived from `PUBLIC_URL` (https) or `NODE_ENV=production` when unset.",
    defaultValue: "(derived)",
  },
  SESSION_SECRET: {
    group: "Sessions and cookies",
    description:
      "HMAC secret for CSRF tokens, at least 32 characters. Generated into `DATA_DIR/secrets.json` on first start when unset.",
    defaultValue: "(generated)",
  },
  WEB_SESSION_TTL_HOURS: {
    group: "Sessions and cookies",
    description:
      "Absolute lifetime of a web session, in hours (720 = 30 days).",
  },
  WEB_SESSION_IDLE_HOURS: {
    group: "Sessions and cookies",
    description: "Idle timeout of a web session, in hours (336 = 14 days).",
  },
  ACCESS_TOKEN_TTL_MINUTES: {
    group: "Sessions and cookies",
    description: "Lifetime of a mobile access token, in minutes.",
  },
  REFRESH_TOKEN_TTL_DAYS: {
    group: "Sessions and cookies",
    description: "Lifetime of a mobile refresh token, in days.",
  },
  LOGIN_RATE_LIMIT_MAX: {
    group: "Sign-in and OIDC",
    description:
      "Maximum login, setup and refresh attempts per client within the window.",
  },
  LOGIN_RATE_LIMIT_WINDOW_SECONDS: {
    group: "Sign-in and OIDC",
    description: "Length of the login rate-limit window, in seconds.",
  },
  LOCAL_LOGIN_ENABLED: {
    group: "Sign-in and OIDC",
    description:
      "Set `false` to disable password sign-in. Requires OIDC to be configured, otherwise the server refuses to start.",
  },
  OIDC_ISSUER: {
    group: "Sign-in and OIDC",
    description:
      "OIDC issuer URL (discovery document at `/.well-known/openid-configuration`). `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` must be set together. See [OIDC](./oidc.md).",
    defaultValue: "(unset)",
  },
  OIDC_CLIENT_ID: {
    group: "Sign-in and OIDC",
    description: "OIDC client ID.",
    defaultValue: "(unset)",
  },
  OIDC_CLIENT_SECRET: {
    group: "Sign-in and OIDC",
    description:
      "OIDC client secret. Write-only: never shown again after entry.",
    defaultValue: "(unset)",
  },
  OIDC_REDIRECT_URI: {
    group: "Sign-in and OIDC",
    description: "Redirect URI registered at the provider.",
    defaultValue: "`${PUBLIC_URL}/api/v1/auth/oidc/callback`",
  },
  OIDC_BUTTON_LABEL: {
    group: "Sign-in and OIDC",
    description:
      "Text of the SSO button on the sign-in screen (1 to 60 characters).",
  },
  OIDC_SCOPES: {
    group: "Sign-in and OIDC",
    description: "Space separated scopes requested from the provider.",
  },
  WS_ALLOWED_ORIGINS: {
    group: "Realtime (WebSocket)",
    description:
      "Extra comma separated origins allowed to open the WebSocket, besides the `PUBLIC_URL` origin.",
    defaultValue: "(empty)",
  },
  WS_MAX_CONNECTIONS_PER_USER: {
    group: "Realtime (WebSocket)",
    description:
      "Maximum concurrent sockets per user; opening another evicts the oldest.",
  },
  WS_HEARTBEAT_SECONDS: {
    group: "Realtime (WebSocket)",
    description:
      "Interval of protocol-level pings; sockets that miss a pong are terminated.",
  },
  WS_REVALIDATE_SECONDS: {
    group: "Realtime (WebSocket)",
    description: "How often live sockets are re-authenticated as a safety net.",
  },
  WS_AUTH_TIMEOUT_SECONDS: {
    group: "Realtime (WebSocket)",
    description:
      "Time a client has to authenticate after opening a socket without credentials.",
  },
  WS_MESSAGE_LIMIT: {
    group: "Realtime (WebSocket)",
    description:
      "Maximum inbound client messages per connection per 10 seconds.",
  },
  BACKUP_MAX_BYTES: {
    group: "Backup",
    description:
      "Largest backup upload accepted by the restore endpoint, in bytes (128 MiB).",
  },
  NOTIFICATIONS_ENABLED: {
    group: "Notifications and push",
    description:
      "Master switch for the notification pipeline and all push sending.",
  },
  NOTIFY_DEBOUNCE_SECONDS: {
    group: "Notifications and push",
    description:
      "Related changes to one list collapse into one notification within this window.",
  },
  NOTIFY_WORKER_INTERVAL_SECONDS: {
    group: "Notifications and push",
    description: "Poll interval of the delivery worker.",
  },
  NOTIFY_MAX_ATTEMPTS: {
    group: "Notifications and push",
    description: "Delivery attempts before a notification is marked failed.",
  },
  PUSH_MAX_REGISTRATIONS_PER_USER: {
    group: "Notifications and push",
    description: "Cap on Web Push subscriptions and Expo devices per user.",
  },
  PUSH_ENDPOINT_ALLOWLIST: {
    group: "Notifications and push",
    description:
      "Comma separated hosts (`*.example.com` wildcards, optional `:port`) that Web Push subscription endpoints may use. Empty means the built-in list of browser push services (SSRF guard).",
    defaultValue: "(built-in list)",
  },
  VAPID_PUBLIC_KEY: {
    group: "Notifications and push",
    description:
      "Web Push VAPID public key. A key pair is generated once on first start when unset; setting it locks the value. See [Notifications and push](./notifications.md).",
    defaultValue: "(generated)",
  },
  VAPID_PRIVATE_KEY: {
    group: "Notifications and push",
    description:
      "Web Push VAPID private key. Write-only secret, never returned by the API.",
    defaultValue: "(generated)",
  },
  VAPID_SUBJECT: {
    group: "Notifications and push",
    description:
      "VAPID contact: a `mailto:` or https URL. Defaults to `PUBLIC_URL` when that is https.",
    defaultValue: "(`PUBLIC_URL` when https)",
  },
  EXPO_ACCESS_TOKEN: {
    group: "Notifications and push",
    description:
      "Optional Expo access token for enhanced push security of your own EAS project. Write-only secret.",
    defaultValue: "(unset)",
  },
  RETENTION_COMPLETED_ITEMS_DAYS: {
    group: "Retention",
    description:
      "Days completed (checked) items are kept before cleanup. Also editable in `/admin`.",
  },
  RETENTION_ACTIVITY_DAYS: {
    group: "Retention",
    description: "Days activity history is kept. Also editable in `/admin`.",
  },
  RETENTION_TOMBSTONE_DAYS: {
    group: "Retention",
    description:
      "Days deletion tombstones are kept (minimum 30). Devices offline longer than this resynchronize from a fresh snapshot. Also editable in `/admin`.",
  },
  BACKUP_PASSPHRASE: {
    group: "Operator CLI",
    description:
      "Passphrase for encrypted JSON backups (AES-256-GCM) in the `backup`/`restore` CLI. Pass it through the environment, never as an argument.",
    defaultValue: "(unset)",
  },
  RESTORE_OWNER_PASSWORD: {
    group: "Operator CLI",
    description:
      "Temporary owner password set by the `restore` CLI on a fresh server (change it after first sign-in).",
    defaultValue: "(unset)",
  },
};

/** Variables used only by the operator CLI; not present in config.ts. */
const CLI_ONLY = ["BACKUP_PASSPHRASE", "RESTORE_OWNER_PASSWORD"];

function read(rel: string): string {
  return readFileSync(resolve(repoRoot, rel), "utf8");
}

/** Returns the text inside the balanced parentheses starting at `open`. */
function balanced(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "(") depth++;
    if (text[i] === ")") {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return "";
}

function formatDefault(raw: string): string {
  const value = raw.trim();
  if (/^-?[\d_]+(\s*\*\s*[\d_]+)*$/.test(value)) {
    const product = value
      .split("*")
      .map((part) => Number(part.replace(/_/g, "")))
      .reduce((a, b) => a * b, 1);
    return `\`${product}\``;
  }
  const quoted = /^"(.*)"$/.exec(value);
  if (quoted) return quoted[1] === "" ? "(empty)" : `\`${quoted[1]}\``;
  return `\`${value}\``;
}

/** Variables declared in the zod env schema of backend/src/config.ts. */
function fromConfig(): { name: string; defaultValue: string | undefined }[] {
  const source = read("backend/src/config.ts");
  const start = source.indexOf("const envSchema = z.object({");
  const end = source.indexOf("\n});", start);
  const block = source.slice(start, end);
  const keys = [...block.matchAll(/^ {2}([A-Z][A-Z0-9_]*):/gm)];
  return keys.map((match, i) => {
    const body = block.slice(match.index, keys[i + 1]?.index ?? block.length);
    const at = body.indexOf(".default(");
    const defaultValue =
      at === -1
        ? undefined
        : formatDefault(balanced(body, at + ".default".length));
    return { name: match[1] as string, defaultValue };
  });
}

/** Variables of the runtime-setting registry (retention, push, OIDC). */
function fromSettingRegistry(): {
  name: string;
  defaultValue: string | undefined;
}[] {
  const source = read("backend/src/modules/settings/registry.ts");
  const result: { name: string; defaultValue: string | undefined }[] = [];
  for (const block of source.split(/\n {2}\{\n/).slice(1)) {
    const name = /env: "([A-Z0-9_]+)"/.exec(block)?.[1];
    if (!name) continue;
    const raw = /default: ([^,\n]+),/.exec(block)?.[1];
    let defaultValue: string | undefined;
    if (raw && raw !== "null")
      defaultValue = raw === "MIN_TOMBSTONE_DAYS" ? "`30`" : formatDefault(raw);
    result.push({ name, defaultValue });
  }
  return result;
}

/** `${NAME:-default}` substitutions of docker-compose.yml. */
function fromCompose(): { name: string; defaultValue: string | undefined }[] {
  const source = read("docker-compose.yml");
  const seen = new Map<string, string>();
  for (const match of source.matchAll(/\$\{([A-Z][A-Z0-9_]*):-([^}]*)\}/g)) {
    seen.set(match[1] as string, match[2] as string);
  }
  return [...seen].map(([name, value]) => ({
    name,
    defaultValue: `\`${value}\``,
  }));
}

const COMPOSE_ONLY = [
  "OPENTROLLEY_VERSION",
  "POSTGRES_PASSWORD",
  "OPENTROLLEY_PORT",
  "OPENTROLLEY_BIND",
];

/** Every documented environment variable, grouped and ordered for the reference page. */
export function extractEnvVars(): EnvVar[] {
  const all = new Map<string, string | undefined>();
  for (const { name, defaultValue } of [
    ...fromConfig(),
    ...fromSettingRegistry(),
  ]) {
    if (!all.has(name) || all.get(name) === undefined)
      all.set(name, defaultValue);
  }
  for (const { name, defaultValue } of fromCompose()) {
    if (COMPOSE_ONLY.includes(name)) all.set(name, defaultValue);
  }
  for (const name of CLI_ONLY) all.set(name, undefined);

  const vars: EnvVar[] = [];
  for (const [name, extracted] of all) {
    const meta = META[name];
    if (!meta) {
      throw new Error(
        `Environment variable ${name} has no description: add it to META in docs/src/env-reference.ts`,
      );
    }
    vars.push({
      name,
      group: meta.group,
      defaultValue: meta.defaultValue ?? extracted ?? "(unset)",
      description: meta.description,
    });
  }
  return vars.sort(
    (a, b) =>
      GROUPS.indexOf(a.group as (typeof GROUPS)[number]) -
        GROUPS.indexOf(b.group as (typeof GROUPS)[number]) ||
      a.name.localeCompare(b.name),
  );
}

const esc = (value: string): string => value.replace(/\|/g, "\\|");

/** Renders the markdown (one table per group) placed between the generated markers. */
export function renderEnvTables(vars: EnvVar[] = extractEnvVars()): string {
  const out: string[] = [];
  for (const group of GROUPS) {
    const rows = vars.filter((v) => v.group === group);
    if (rows.length === 0) continue;
    out.push(
      `### ${group}`,
      "",
      "| Variable | Default | Description |",
      "| --- | --- | --- |",
    );
    for (const v of rows) {
      out.push(
        `| \`${v.name}\` | ${esc(v.defaultValue)} | ${esc(v.description)} |`,
      );
    }
    out.push("");
  }
  return out.join("\n");
}

/** Replaces the generated block of the page content. */
export function injectEnvTables(
  page: string,
  tables: string = renderEnvTables(),
): string {
  const start = page.indexOf(START_MARKER);
  const end = page.indexOf(END_MARKER);
  if (start === -1 || end === -1 || end < start) {
    throw new Error("environment.md is missing the env-table markers");
  }
  return `${page.slice(0, start + START_MARKER.length)}\n\n${tables}\n${page.slice(end)}`;
}

export const ENV_PAGE = "website/docs/admin/environment.md";

export function readEnvPage(): string {
  return read(ENV_PAGE);
}

export function envPagePath(): string {
  return resolve(repoRoot, ENV_PAGE);
}
