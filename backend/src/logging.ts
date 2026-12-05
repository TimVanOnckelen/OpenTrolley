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
  "*.accessToken",
  "*.refreshToken",
  "*.csrfToken",
  "*.sessionSecret",
  "*.databaseUrl",
  "password",
  "refreshToken",
  "accessToken",
  "token",
];

export function buildLoggerOptions(level: string): LoggerOptions {
  return {
    level,
    redact: { paths: redactPaths, censor: "[REDACTED]" },
    serializers: {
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
