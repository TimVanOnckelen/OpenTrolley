import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * "No tracking, analytics or phone-home" (SPEC 8, OT-025) as an executable
 * check: no telemetry/crash-reporting dependency anywhere in the lockfile,
 * no third-party hosts hardcoded in shipped source, telemetry of our own
 * toolchain switched off.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

const TELEMETRY =
  /sentry|posthog|segment|analytics|amplitude|mixpanel|datadog|dd-trace|newrelic|bugsnag|firebase|rollbar|logrocket|hotjar|plausible|matomo|appcenter|expo-updates$|device-info|crashlytics|instabug|countly|fullstory|rudder|telemetry|applicationinsights|(^|[-/])gtag/i;

/**
 * Reviewed transitive entries that never send data:
 * - @opentelemetry/api: API-only shim pulled by @prisma/client, no exporter.
 * - expo-updates-interface: types for expo-dev-client, no OTA update client.
 * - workbox-google-analytics: part of workbox-build (dev), never bundled.
 */
const REVIEWED = new Set([
  "@opentelemetry/api",
  "expo-updates-interface",
  "workbox-google-analytics",
]);

const workspaces = [
  ".",
  "backend",
  "backend/admin",
  "web",
  "mobile",
  "e2e",
  "docs",
  ...readdirSync(join(root, "packages")).map((name) => `packages/${name}`),
].filter((dir) => existsSync(join(root, dir, "package.json")));

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (["node_modules", "dist", ".expo", "build", "assets"].includes(entry))
      continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* sourceFiles(path);
    else if (/\.(ts|tsx|js|mjs|html)$/.test(entry) && !/\.test\./.test(entry))
      yield path;
  }
}

describe("privacy: no analytics, telemetry or phone-home", () => {
  it("has no telemetry packages in the lockfile (prod or dev)", () => {
    const lock = JSON.parse(read("package-lock.json")) as {
      packages: Record<string, unknown>;
    };
    const hits = Object.keys(lock.packages)
      .map((key) => key.split("node_modules/").pop()!)
      .filter((name) => name && TELEMETRY.test(name) && !REVIEWED.has(name));
    expect(hits).toEqual([]);
  });

  it("declares no telemetry dependency in any workspace", () => {
    for (const dir of workspaces) {
      const manifest = JSON.parse(read(`${dir}/package.json`)) as Record<
        string,
        Record<string, string> | undefined
      >;
      const names = ["dependencies", "devDependencies", "optionalDependencies"]
        .flatMap((field) => Object.keys(manifest[field] ?? {}))
        .filter((name) => TELEMETRY.test(name) && !REVIEWED.has(name));
      expect(names, dir).toEqual([]);
    }
  });

  it("hardcodes no third-party host in shipped source", () => {
    const allowed =
      /^https?:\/\/(www\.w3\.org|127\.0\.0\.1|localhost|lists\.example\.com|example\.(com|org)|opentrolley\.invalid)/;
    const offenders: string[] = [];
    for (const dir of [
      "backend/src",
      "backend/admin/src",
      "backend/admin/index.html",
      "web/src",
      "web/index.html",
      "mobile/app",
      "packages/api-client/src",
      "packages/sync/src",
      "packages/ui/src",
      "packages/catalog/src",
    ]) {
      const path = join(root, dir);
      if (!existsSync(path)) continue;
      const files = statSync(path).isDirectory()
        ? [...sourceFiles(path)]
        : [path];
      for (const file of files) {
        if (/[\\/]test[\\/]/.test(file) || file.endsWith("openapi.d.ts"))
          continue;
        for (const match of readFileSync(file, "utf8").matchAll(
          /https?:\/\/[^\s"'`)<>]+/g,
        )) {
          if (!allowed.test(match[0]))
            offenders.push(`${relative(root, file)}: ${match[0]}`);
        }
      }
    }
    // Known, documented outbound targets are configured at runtime (OIDC
    // issuer, Web Push endpoints, Expo push API); none is hardcoded here
    // except the Expo push service library, which is not matched (it lives in
    // node_modules).
    expect(offenders).toEqual([]);
  });

  it("switches off toolchain telemetry (Expo, Prisma)", () => {
    const mobile = JSON.parse(read("mobile/package.json")) as {
      scripts: Record<string, string>;
    };
    for (const [name, command] of Object.entries(mobile.scripts)) {
      if (/\bexpo (start|run)/.test(command)) {
        expect(command, `mobile script ${name}`).toContain(
          "EXPO_NO_TELEMETRY=1",
        );
      }
    }
    const backend = JSON.parse(read("backend/package.json")) as {
      scripts: Record<string, string>;
    };
    for (const [name, command] of Object.entries(backend.scripts)) {
      if (/\bprisma (generate|migrate)/.test(command)) {
        expect(command, `backend script ${name}`).toContain(
          "CHECKPOINT_DISABLE=1",
        );
      }
    }
    expect(read("Dockerfile")).toContain("CHECKPOINT_DISABLE=1");
    expect(read("backend/src/migrate.ts")).toContain("CHECKPOINT_DISABLE");
    const ci = read(".github/workflows/ci.yml");
    expect(ci).toContain('EXPO_NO_TELEMETRY: "1"');
  });
});
