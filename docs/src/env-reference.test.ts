import { describe, expect, it } from "vitest";

import {
  END_MARKER,
  START_MARKER,
  extractEnvVars,
  injectEnvTables,
  readEnvPage,
} from "./env-reference.js";

/** Parses the markdown table rows of the generated block, ignoring column padding. */
function rows(markdown: string): string[][] {
  return markdown
    .split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) =>
      line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim()),
    );
}

describe("environment variable reference", () => {
  const vars = extractEnvVars();

  it("finds the variables of config.ts, the setting registry and Compose", () => {
    const names = vars.map((v) => v.name);
    for (const expected of [
      "DATABASE_URL",
      "PUBLIC_URL",
      "TRUST_PROXY",
      "OIDC_ISSUER",
      "VAPID_PRIVATE_KEY",
      "RETENTION_TOMBSTONE_DAYS",
      "OPENTROLLEY_VERSION",
      "METRICS_ENABLED",
    ]) {
      expect(names).toContain(expected);
    }
    expect(new Set(names).size).toBe(names.length);
  });

  it("extracts defaults from the source", () => {
    const byName = Object.fromEntries(
      vars.map((v) => [v.name, v.defaultValue]),
    );
    expect(byName.PORT).toBe("`3000`");
    expect(byName.WEB_SESSION_TTL_HOURS).toBe("`720`");
    expect(byName.BACKUP_MAX_BYTES).toBe("`134217728`");
    expect(byName.NOTIFICATIONS_ENABLED).toBe("`true`");
  });

  it("lists every variable, with its default, on the administrator page", () => {
    const page = readEnvPage();
    const start = page.indexOf(START_MARKER);
    const end = page.indexOf(END_MARKER);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const documented = new Map(
      rows(page.slice(start, end)).map((r) => [r[0], r]),
    );
    for (const v of vars) {
      const row = documented.get(`\`${v.name}\``);
      expect(
        row,
        `${v.name} is missing from website/docs/admin/environment.md; run npm run docs:env`,
      ).toBeDefined();
      expect(row?.[1]).toBe(v.defaultValue.replace(/\|/g, "\\|"));
    }
    expect(documented.size).toBe(vars.length);
  });

  it("injects into a page idempotently", () => {
    const page = `a\n${START_MARKER}\nold\n${END_MARKER}\nb`;
    const once = injectEnvTables(page);
    expect(injectEnvTables(once)).toBe(once);
    expect(once).toContain("| `PORT` |");
  });
});
