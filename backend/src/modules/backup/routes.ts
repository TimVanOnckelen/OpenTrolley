import { Readable } from "node:stream";

import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { errors } from "../../errors.js";
import { parseInput } from "../../http.js";
import { requireAction } from "../auth/guards.js";
import { rateLimitFor } from "../auth/routes.js";
import { createBackupFile } from "./export.js";
import { restoreBackup } from "./restore.js";
import { perUserLimit } from "../auth/limits.js";

const exportBody = z.object({
  /** Encrypt the download with AES-256-GCM (key from scrypt(passphrase)). */
  passphrase: z.string().min(8).max(1024).optional(),
  /** Include OIDC subject mappings (explicit, warned option; DATA-03). */
  includeOidcLinks: z.boolean().default(false),
});

const restoreBody = z.object({
  backup: z.record(z.string(), z.unknown()),
  passphrase: z.string().min(1).max(1024).optional(),
  ownerPassword: z.string().min(1).max(1024).optional(),
  restoreOidcLinks: z.boolean().default(false),
  dryRun: z.boolean().default(false),
});

function* slices(body: Buffer, size = 64 * 1024): Generator<Buffer> {
  for (let offset = 0; offset < body.length; offset += size) {
    yield body.subarray(offset, offset + size);
  }
}

// At most one restore (scrypt + big transaction) at a time per process.
let restoreInFlight = false;

export async function backupRoutes(app: FastifyInstance): Promise<void> {
  // Owner-only, authenticated (and CSRF-checked) download. POST so the
  // passphrase never appears in a URL or access log; never a public file.
  app.post(
    "/api/v1/admin/backup/export",
    {
      preHandler: [
        requireAction("backup.export"),
        perUserLimit(app, "backup-export", 10),
      ],
    },
    async (request, reply) => {
      const body = parseInput(exportBody, request.body ?? {});
      const file = await createBackupFile(app.prisma, {
        includeOidcLinks: body.includeOidcLinks,
        passphrase: body.passphrase,
      });
      const bytes = Buffer.from(file.body, "utf8");
      request.log.info(
        {
          event: "backup_exported",
          bytes: bytes.length,
          encrypted: file.encrypted,
          includeOidcLinks: body.includeOidcLinks,
        },
        "backup exported",
      );
      return reply
        .header("content-type", "application/json; charset=utf-8")
        .header(
          "content-disposition",
          `attachment; filename="${file.filename}"`,
        )
        .header("content-length", String(bytes.length))
        .header("cache-control", "no-store")
        .send(Readable.from(slices(bytes)));
    },
  );

  // Fresh-server restore, reachable from the setup screen. Unauthenticated by
  // necessity (no user exists yet), so it is rate limited and refuses as soon
  // as the server has been set up (409 restore_requires_fresh_server).
  app.post(
    "/api/v1/setup/restore",
    {
      config: rateLimitFor(app, "restore"),
      bodyLimit: app.config.backupMaxBytes,
    },
    async (request) => {
      const body = parseInput(restoreBody, request.body);
      if (restoreInFlight) {
        throw errors.conflict(
          "restore_in_progress",
          "Another restore is already running.",
        );
      }
      restoreInFlight = true;
      let summary;
      try {
        summary = await restoreBackup(app.prisma, app.config, body.backup, {
          passphrase: body.passphrase,
          ownerPassword: body.ownerPassword,
          restoreOidcLinks: body.restoreOidcLinks,
          dryRun: body.dryRun,
        });
      } finally {
        restoreInFlight = false;
      }
      request.log.info(
        {
          event: "backup_restored",
          dryRun: summary.dryRun,
          counts: summary.counts,
        },
        "backup restore finished",
      );
      return summary;
    },
  );
}
