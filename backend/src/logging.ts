import type { LoggerOptions } from "pino";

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
  };
}
