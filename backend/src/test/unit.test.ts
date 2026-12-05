import { Writable } from "node:stream";

import type { Role } from "@prisma/client";
import pino from "pino";
import { describe, expect, it } from "vitest";

import { loadConfig, parseTrustProxy } from "../config.js";
import { buildLoggerOptions } from "../logging.js";
import { validatePassword } from "../modules/auth/password.js";
import {
  type Action,
  can,
  canManageMember,
  grantableRoles,
} from "../modules/auth/policy.js";
import { hasRole } from "../modules/auth/roles.js";
import { csrfTokenFor, hashToken } from "../modules/auth/tokens.js";

describe("config", () => {
  it("requires DATABASE_URL and applies defaults", () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    const config = loadConfig({ DATABASE_URL: "postgresql://x/y" });
    expect(config.port).toBe(3000);
    expect(config.trustProxy).toBe(false);
    expect(config.cookieSecure).toBe(false);
    expect(
      loadConfig({ DATABASE_URL: "postgresql://x/y", NODE_ENV: "production" })
        .cookieSecure,
    ).toBe(true);
    expect(() =>
      loadConfig({ DATABASE_URL: "x", SESSION_SECRET: "short" }),
    ).toThrow(/SESSION_SECRET/);
  });

  it("parses TRUST_PROXY", () => {
    expect(parseTrustProxy("false")).toBe(false);
    expect(parseTrustProxy("true")).toBe(true);
    expect(parseTrustProxy("2")).toBe(2);
    expect(parseTrustProxy("10.0.0.0/8, 172.16.0.0/12")).toEqual([
      "10.0.0.0/8",
      "172.16.0.0/12",
    ]);
  });
});

describe("password policy", () => {
  it("accepts long passphrases and rejects weak ones", () => {
    expect(validatePassword("correct horse battery staple")).toEqual([]);
    expect(validatePassword("short").map((i) => i.code)).toContain(
      "password_too_short",
    );
    expect(validatePassword("password123").map((i) => i.code)).toContain(
      "password_too_common",
    );
    expect(
      validatePassword("janedoe-secret", { email: "janedoe@example.com" }).map(
        (i) => i.code,
      ),
    ).toContain("password_contains_identity");
  });
});

describe("tokens and roles", () => {
  it("hashes tokens and binds csrf tokens to sessions", () => {
    expect(hashToken("a")).toMatch(/^[0-9a-f]{64}$/);
    expect(csrfTokenFor("s".repeat(32), "1")).not.toBe(
      csrfTokenFor("s".repeat(32), "2"),
    );
  });
  it("orders roles", () => {
    expect(hasRole("owner", "admin")).toBe(true);
    expect(hasRole("editor", "admin")).toBe(false);
    expect(hasRole("viewer", "viewer")).toBe(true);
  });
});

describe("log redaction", () => {
  it("redacts secrets, tokens and cookies", () => {
    let output = "";
    const stream = new Writable({
      write(chunk, _enc, done) {
        output += String(chunk);
        done();
      },
    });
    const logger = pino(buildLoggerOptions("info"), stream);
    logger.info({
      req: {
        headers: {
          authorization: "Bearer SECRET1",
          cookie: "ot_session=SECRET2",
        },
      },
      body: { password: "SECRET3", refreshToken: "SECRET4" },
      password: "SECRET5",
    });
    expect(output).not.toMatch(/SECRET/);
    expect(output).toContain("[REDACTED]");
  });
});

describe("authorization policy (SPEC 5.3 capability table)", () => {
  const table: [Action, Record<Role, boolean>][] = [
    ["list.read", { owner: true, admin: true, editor: true, viewer: true }],
    ["activity.read", { owner: true, admin: true, editor: true, viewer: true }],
    [
      "session.manage-own",
      { owner: true, admin: true, editor: true, viewer: true },
    ],
    ["list.write", { owner: true, admin: true, editor: true, viewer: false }],
    ["item.write", { owner: true, admin: true, editor: true, viewer: false }],
    [
      "category.manage",
      { owner: true, admin: true, editor: false, viewer: false },
    ],
    [
      "invitation.manage",
      { owner: true, admin: true, editor: false, viewer: false },
    ],
    [
      "member.manage",
      { owner: true, admin: true, editor: false, viewer: false },
    ],
    [
      "oidc.configure",
      { owner: true, admin: true, editor: false, viewer: false },
    ],
    [
      "backup.export",
      { owner: true, admin: false, editor: false, viewer: false },
    ],
    [
      "ownership.transfer",
      { owner: true, admin: false, editor: false, viewer: false },
    ],
  ];
  it.each(table)("%s", (action, expected) => {
    for (const role of ["owner", "admin", "editor", "viewer"] as const) {
      expect(can(role, action), `${role} ${action}`).toBe(expected[role]);
    }
    expect(can(null, action)).toBe(false);
  });

  it("limits who may grant and manage which roles", () => {
    expect(grantableRoles("owner")).toEqual(["admin", "editor", "viewer"]);
    expect(grantableRoles("admin")).toEqual(["editor", "viewer"]);
    expect(grantableRoles("editor")).toEqual([]);
    expect(canManageMember("owner", "admin")).toBe(true);
    expect(canManageMember("owner", "owner")).toBe(false);
    expect(canManageMember("admin", "admin")).toBe(false);
    expect(canManageMember("admin", "editor")).toBe(true);
    expect(canManageMember("editor", "viewer")).toBe(false);
  });
});
