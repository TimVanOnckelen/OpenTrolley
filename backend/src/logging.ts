import type { FastifyRequest } from "fastify";
import { stdSerializers, type LoggerOptions } from "pino";

/** Paths whose values must never reach the logs. */
export const redactPaths = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  "*.password",
  "*.currentPassword",
  "*.newPassword",
  "*.passwordHash",
  "*.token",
  "*.inviteToken",
  "*.code",
  "*.clientSecret",
  "*.codeVerifier",
  "*.accessToken",
  "*.refreshToken",
  "*.csrfToken",
  "*.sessionSecret",
  "*.databaseUrl",
  "*.privateKey",
  "*.vapidPrivateKey",
  "*.endpoint",
  "*.p256dh",
  "*.auth",
  "password",
  "refreshToken",
  "accessToken",
  "token",
  "inviteToken",
  "clientSecret",
];

/** Our opaque tokens: `ots_`/`otr_` (sessions), `oti_` (invites), `otx_` (recovery)... */
const TOKEN_IN_PATH = /\bot[a-z]{1,2}_[A-Za-z0-9_-]{16,}/g;

/**
 * Request URLs may carry OIDC `code`/`state` query values and, for the SPA
 * deep links `/invite/<token>` and `/recover/<token>`, a secret in the path:
 * log only the path, with any token-shaped segment masked.
 */
export function safeUrl(url: string | undefined): string | undefined {
  return url?.split("?")[0]?.replace(TOKEN_IN_PATH, "[REDACTED]");
}

export function buildLoggerOptions(
  level: string,
  options: { clientIp?: boolean } = {},
): LoggerOptions {
  return {
    level,
    redact: { paths: redactPaths, censor: "[REDACTED]" },
    serializers: {
      req: (request: FastifyRequest) => ({
        method: request.method,
        url: safeUrl(request.url),
        // Client IPs are personal data: opt in with LOG_CLIENT_IP=true.
        ...(options.clientIp ? { remoteAddress: request.ip } : {}),
      }),
      // Prisma error messages embed the failing call including its argument
      // values (emails, password hashes); keep only the first line.
      err: (error: Error) => {
        const serialized = stdSerializers.err(error);
        if (error.name.startsWith("PrismaClient")) {
          const firstLine = error.message.trim().split("\n")[0] ?? "";
          serialized.message = `${error.name}: ${firstLine}`;
          serialized.stack = "";
        }
        return serialized;
      },
    },
  };
}
