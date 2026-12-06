import type { FastifyInstance, FastifyRequest } from "fastify";

import { AppError } from "../../errors.js";

/**
 * Per-user rate limit for authenticated, expensive or write-heavy endpoints.
 * Runs as a preHandler AFTER authentication (the plugin's own keyGenerator
 * runs in onRequest, before the caller is known, so it can only key by IP).
 * Keyed by user id, so one noisy account on a shared NAT/proxy cannot starve
 * the rest of the household and a stolen session cannot be used to hammer
 * expensive endpoints.
 */
export function perUserLimit(
  app: FastifyInstance,
  name: string,
  max: number,
  windowMs = 60_000,
) {
  const check = app.createRateLimit({
    max,
    timeWindow: windowMs,
    keyGenerator: (request: FastifyRequest) =>
      `${name}:${request.auth?.user.id ?? request.ip}`,
  });
  return async function perUserLimitHandler(
    request: FastifyRequest,
  ): Promise<void> {
    const result = await check(request);
    // `isAllowed: false` only means "not on the allow list"; the verdict is
    // `isExceeded`.
    if (result.isAllowed || !result.isExceeded) return;
    const seconds = Math.max(1, Math.ceil(result.ttl / 1000));
    throw new AppError(
      429,
      "rate_limited",
      "Too many requests. Try again later.",
      { retryAfterSeconds: seconds },
      { "retry-after": String(seconds) },
    );
  };
}
