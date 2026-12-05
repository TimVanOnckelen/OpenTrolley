import { isIP } from "node:net";
import { createHash, timingSafeEqual } from "node:crypto";

import type { FastifyInstance, FastifyRequest } from "fastify";

import { errors } from "../../errors.js";

/** Loopback, RFC 1918, link-local and unique-local addresses. */
export function isInternalAddress(address: string): boolean {
  const ip = address.startsWith("::ffff:") ? address.slice(7) : address;
  const kind = isIP(ip);
  if (kind === 4) {
    const [a = 0, b = 0] = ip.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254)
    );
  }
  if (kind === 6) {
    const lower = ip.toLowerCase();
    return (
      lower === "::1" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80")
    );
  }
  return false;
}

function bearer(request: FastifyRequest): string | undefined {
  const header = request.headers.authorization;
  if (typeof header !== "string") return undefined;
  const match = /^Bearer (.+)$/i.exec(header);
  return match?.[1];
}

function tokenMatches(given: string | undefined, expected: string): boolean {
  if (given === undefined) return false;
  // Compare fixed-length digests so neither content nor length leaks.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * `GET /metrics` in the Prometheus text format. Only registered when
 * METRICS_ENABLED=true. With METRICS_TOKEN set it needs `Authorization:
 * Bearer <token>`. Without a token it is limited to internal-network clients
 * that did not arrive through a reverse proxy (no forwarding headers), so a
 * public proxy never exposes it by accident.
 */
export async function metricsRoute(app: FastifyInstance): Promise<void> {
  const { enabled, token } = app.config.metrics;
  if (!enabled) return;
  app.get("/metrics", async (request, reply) => {
    if (token) {
      if (!tokenMatches(bearer(request), token)) {
        throw errors.unauthorized("Metrics token required.", "metrics_auth");
      }
    } else {
      const proxied =
        request.headers["x-forwarded-for"] !== undefined ||
        request.headers["x-real-ip"] !== undefined ||
        request.headers.forwarded !== undefined;
      if (proxied || !isInternalAddress(request.socket.remoteAddress ?? "")) {
        throw errors.forbidden(
          "Metrics are only available to internal clients unless METRICS_TOKEN is set.",
          "metrics_forbidden",
        );
      }
    }
    await app.metrics.collectDb();
    return reply
      .header("content-type", app.metrics.registry.contentType)
      .header("cache-control", "no-store")
      .send(await app.metrics.registry.metrics());
  });
}
