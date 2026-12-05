import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  DatabaseNewerError,
  assertDatabaseNotNewer,
  connectWithBackoff,
  findUnknownMigrations,
} from "../boot.js";
import { isInternalAddress } from "../modules/health/metrics.js";
import { call, setupOwner, type Actor } from "./actors.js";
import {
  TEST_DATABASE_URL,
  createTestApp,
  loadConfigForTest,
  migrateTestDatabase,
  resetDatabase,
} from "./helpers.js";

const TOKEN = "metrics-token-0123456789";

describe("observability configuration (unit)", () => {
  it("defaults to metrics off, no client IPs in logs", () => {
    const config = loadConfigForTest();
    expect(config.metrics).toEqual({ enabled: false, token: undefined });
    expect(config.logClientIp).toBe(false);
    expect(
      loadConfigForTest({ METRICS_ENABLED: "true", METRICS_TOKEN: TOKEN })
        .metrics,
    ).toEqual({ enabled: true, token: TOKEN });
    expect(() => loadConfigForTest({ METRICS_TOKEN: "short" })).toThrow(
      /METRICS_TOKEN/,
    );
  });

  it("recognizes internal addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "::1",
      "10.1.2.3",
      "192.168.1.5",
      "172.20.0.2",
    ])
      expect(isInternalAddress(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "2001:db8::1", "nonsense"])
      expect(isInternalAddress(ip)).toBe(false);
  });
});

describe("migration downgrade guard (unit)", () => {
  const dbWith = (applied: string[] | null) =>
    ({
      $queryRaw: async (strings: TemplateStringsArray) =>
        strings.join("").includes("to_regclass")
          ? [{ present: applied !== null }]
          : (applied ?? []).map((migration_name) => ({ migration_name })),
    }) as never;
  const dirWith = (names: string[]) => {
    const dir = mkdtempSync(join(tmpdir(), "ot-migs-"));
    for (const name of names) mkdirSync(join(dir, name));
    return dir;
  };

  it("finds migrations the build does not know", () => {
    expect(findUnknownMigrations(null, ["a"])).toEqual([]);
    expect(findUnknownMigrations(["a", "b"], ["a", "b", "c"])).toEqual([]);
    expect(findUnknownMigrations(["a", "z", "y"], ["a"])).toEqual(["y", "z"]);
  });

  it("refuses to start on a newer database, allows equal/older/fresh", async () => {
    const dir = dirWith(["001_a", "002_b"]);
    await expect(
      assertDatabaseNotNewer(dbWith(["001_a", "002_b", "003_c"]), "1.0.0", dir),
    ).rejects.toThrow(DatabaseNewerError);
    await expect(
      assertDatabaseNotNewer(dbWith(["001_a", "002_b", "003_c"]), "1.0.0", dir),
    ).rejects.toThrow(/003_c/);
    await expect(
      assertDatabaseNotNewer(dbWith(["001_a"]), "1.0.0", dir),
    ).resolves.toBeUndefined();
    await expect(
      assertDatabaseNotNewer(dbWith(null), "1.0.0", dir),
    ).resolves.toBeUndefined();
  });

  it("gives up connecting to an unreachable database after the backoff window", async () => {
    const lines: string[] = [];
    await expect(
      connectWithBackoff(
        "postgresql://nobody:nothing@127.0.0.1:1/none",
        1200,
        (message) => lines.push(message),
      ),
    ).rejects.toThrow(/not reachable/);
    expect(lines.length).toBeGreaterThanOrEqual(1);
  }, 15_000);
});

describe.skipIf(!TEST_DATABASE_URL)(
  "request ids, logs and metrics (integration, PostgreSQL)",
  () => {
    let app: FastifyInstance;
    let owner: Actor;
    const logs: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _enc, done) {
        logs.push(chunk.toString());
        done();
      },
    });

    beforeAll(async () => {
      migrateTestDatabase();
      await resetDatabase();
      app = await createTestApp(
        { METRICS_ENABLED: "true", METRICS_TOKEN: TOKEN },
        stream,
      );
      owner = await setupOwner(app);
    });
    afterAll(async () => {
      await app.close();
    });

    it("propagates a valid x-request-id and replaces malformed ones", async () => {
      const ok = await app.inject({
        method: "GET",
        url: "/healthz",
        headers: { "x-request-id": "trace-abc-12345" },
      });
      expect(ok.headers["x-request-id"]).toBe("trace-abc-12345");
      const bad = await app.inject({
        method: "GET",
        url: "/healthz",
        headers: { "x-request-id": "bad id with spaces\n<script>" },
      });
      expect(bad.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
      expect(logs.join("")).toContain('"reqId":"trace-abc-12345"');
    });

    it("keeps client IPs, cookies and query strings out of default logs", async () => {
      logs.length = 0;
      await app.inject({
        method: "GET",
        url: "/api/v1/setup/status?code=SECRETCODE&state=SECRETSTATE",
        headers: { cookie: "ot_session=SECRETCOOKIE" },
      });
      const text = logs.join("");
      expect(text).toContain("setup/status");
      expect(text).not.toContain("SECRET");
      expect(text).not.toContain("remoteAddress");
      expect(text).not.toContain("127.0.0.1");
    });

    it("requires the bearer token for /metrics", async () => {
      expect((await app.inject({ url: "/metrics" })).statusCode).toBe(401);
      expect(
        (
          await app.inject({
            url: "/metrics",
            headers: { authorization: "Bearer wrong-token-0123456789" },
          })
        ).statusCode,
      ).toBe(401);
    });

    it("exposes bounded metrics without identifiers or content", async () => {
      const list = await call(app, owner, "POST", "/api/v1/lists", {
        name: "PrivateListName",
      });
      const listId = list.json().id as string;
      await call(app, owner, "GET", `/api/v1/lists/${listId}/items`);
      await app.inject({ url: "/no/such/path/with/ids/123456" });
      await call(app, owner, "GET", "/api/v1/sync/pull?cursor=0");
      await call(app, owner, "GET", "/api/v1/sync/pull?cursor=999999");
      await call(app, owner, "POST", "/api/v1/sync/push", { mutations: [] });
      await call(app, owner, "POST", "/api/v1/admin/jobs/auth-cleanup/run");

      const response = await app.inject({
        url: "/metrics",
        headers: { authorization: `Bearer ${TOKEN}` },
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers["content-type"]).toContain("text/plain");
      const text = response.body;
      for (const name of [
        "ot_http_request_duration_seconds_bucket",
        "ot_sync_pull_requests_total",
        "ot_ws_connections ",
        "ot_ws_connections_opened_total",
        "ot_job_runs_total",
        "ot_job_last_success_timestamp_seconds",
        "ot_notification_deliveries_total",
        "ot_db_up 1",
        "ot_db_connections",
        "ot_process_cpu_user_seconds_total",
      ]) {
        expect(text).toContain(name);
      }
      expect(text).toContain('route="/api/v1/lists/:listId/items"');
      expect(text).toContain('route="unmatched"');
      expect(text).toContain('ot_sync_pull_requests_total{result="ok"}');
      expect(text).toContain(
        'ot_sync_pull_requests_total{result="resync_required"}',
      );
      expect(text).toContain(
        'ot_job_runs_total{job="auth-cleanup",result="success"} 1',
      );
      for (const leak of [
        listId,
        "PrivateListName",
        "owner@example.com",
        "123456",
      ]) {
        expect(text).not.toContain(leak);
      }
    });

    it("is not exposed unless enabled, and internal-only without a token", async () => {
      const off = await createTestApp();
      expect((await off.inject({ url: "/metrics" })).statusCode).toBe(404);
      await off.close();
      const open = await createTestApp({ METRICS_ENABLED: "true" });
      expect((await open.inject({ url: "/metrics" })).statusCode).toBe(200);
      expect(
        (
          await open.inject({
            url: "/metrics",
            headers: { "x-forwarded-for": "203.0.113.9" },
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (await open.inject({ url: "/metrics", remoteAddress: "203.0.113.9" }))
          .statusCode,
      ).toBe(403);
      await open.close();
    });

    it("keeps liveness up and reports readiness without leaking details", async () => {
      expect((await app.inject({ url: "/healthz" })).json()).toEqual({
        status: "ok",
      });
      const ready = await app.inject({ url: "/readyz" });
      expect(ready.statusCode).toBe(200);
      expect(ready.json()).toEqual({ status: "ready" });
    });
  },
);
