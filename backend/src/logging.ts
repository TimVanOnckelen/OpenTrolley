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

/** Request URLs may carry OIDC `code`/`state` query values: log only the path. */
function safeUrl(url: string | undefined): string | undefined {
  return url?.split("?")[0];
}

export function buildLoggerOptions(level: string): LoggerOptions {
  return {
    level,
    redact: { paths: redactPaths, censor: "[REDACTED]" },
    serializers: {
      req: (request: FastifyRequest) => ({
        method: request.method,
        url: safeUrl(request.url),
        host: request.host,
        remoteAddress: request.ip,
        remotePort: request.socket?.remotePort,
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
