import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import fastifyStatic from "@fastify/static";
import type { FastifyInstance, FastifyReply } from "fastify";

import type { Config } from "../config.js";

const isDir = (path: string) =>
  existsSync(path) && statSync(path).isDirectory();

function cacheHeaders(res: FastifyReply, path: string) {
  if (/\/assets\//.test(path)) {
    res.header("Cache-Control", "public, max-age=31536000, immutable");
  } else {
    // index.html, service worker and manifest must always revalidate.
    res.header("Cache-Control", "no-cache");
  }
}

/**
 * Serves the built web PWA at `/` and the admin UI at `/admin` when their build
 * output exists. Missing directories are tolerated (API-only development).
 * Unknown non-API GET paths fall back to the SPA's index.html.
 */
export async function registerStatic(
  app: FastifyInstance,
  config: Config,
): Promise<void> {
  const hasBuild = (dir: string) =>
    isDir(dir) && existsSync(join(dir, "index.html"));
  const hasWeb = hasBuild(config.webDistDir);
  const hasAdmin = hasBuild(config.adminDistDir);

  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: config.webDistDir,
      prefix: "/",
      wildcard: true,
      index: ["index.html"],
      setHeaders: cacheHeaders,
    });
  } else {
    app.log.info(
      { dir: config.webDistDir },
      "web build not found; not serving the PWA",
    );
  }
  if (hasAdmin) {
    await app.register(fastifyStatic, {
      root: config.adminDistDir,
      prefix: "/admin/",
      decorateReply: !hasWeb,
      index: ["index.html"],
      setHeaders: cacheHeaders,
    });
  } else {
    app.log.info(
      { dir: config.adminDistDir },
      "admin build not found; not serving /admin",
    );
  }

  const sendIndex = async (reply: FastifyReply, dir: string) =>
    reply
      .header("Cache-Control", "no-cache")
      .type("text/html; charset=utf-8")
      .send(await readFile(join(dir, "index.html")));

  app.setNotFoundHandler(async (request, reply) => {
    const path = request.url.split("?")[0] ?? "/";
    const apiLike =
      path.startsWith("/api/") || path === "/healthz" || path === "/readyz";
    if (request.method === "GET" && !apiLike) {
      if (hasAdmin && (path === "/admin" || path.startsWith("/admin/"))) {
        return sendIndex(reply, config.adminDistDir);
      }
      if (hasWeb && !path.startsWith("/admin"))
        return sendIndex(reply, config.webDistDir);
    }
    return reply
      .code(404)
      .send({ error: { code: "not_found", message: "Not found." } });
  });
}
