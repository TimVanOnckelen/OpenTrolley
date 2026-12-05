import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";

import {
  TEST_DATABASE_URL,
  createTestApp,
  json,
  migrateTestDatabase,
} from "./helpers.js";

describe.skipIf(!TEST_DATABASE_URL)("static serving (integration)", () => {
  let app: FastifyInstance;
  let bare: FastifyInstance;

  beforeAll(async () => {
    migrateTestDatabase();
    const root = mkdtempSync(join(tmpdir(), "ot-static-"));
    mkdirSync(join(root, "web/assets"), { recursive: true });
    mkdirSync(join(root, "admin"), { recursive: true });
    writeFileSync(join(root, "web/index.html"), "<html>web</html>");
    writeFileSync(join(root, "web/assets/a.js"), "1");
    writeFileSync(join(root, "admin/index.html"), "<html>admin</html>");
    app = await createTestApp({
      WEB_DIST_DIR: join(root, "web"),
      ADMIN_DIST_DIR: join(root, "admin"),
    });
    bare = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
    await bare.close();
  });

  it("serves the PWA, admin UI, SPA fallbacks and JSON API 404s", async () => {
    expect((await app.inject("/")).body).toContain("web");
    expect((await app.inject("/lists/123")).body).toContain("web");
    expect((await app.inject("/admin/")).body).toContain("admin");
    expect((await app.inject("/admin/users")).body).toContain("admin");
    expect(
      (await app.inject("/assets/a.js")).headers["cache-control"],
    ).toContain("immutable");
    const api = await app.inject("/api/v1/nope");
    expect(api.statusCode).toBe(404);
    expect(json(api).error.code).toBe("not_found");
  });

  it("tolerates missing build directories", async () => {
    const response = await bare.inject("/");
    expect(response.statusCode).toBe(404);
    expect((await bare.inject("/healthz")).statusCode).toBe(200);
  });
});
