import { readFileSync, statSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { PrismaClient } from "@prisma/client";

import { loadConfig } from "./config.js";
import { AppError } from "./errors.js";
import { createBackupFile } from "./modules/backup/export.js";
import { restoreBackup } from "./modules/backup/restore.js";

const usage = `OpenTrolley operator CLI

  backup  [--out <file>|-] [--include-oidc-links]
  restore --file <file>|- [--restore-oidc-links] [--dry-run]

Environment (secrets are never accepted as arguments):
  DATABASE_URL            database to read/write (same as the server)
  BACKUP_PASSPHRASE       encrypt on backup / decrypt on restore (optional)
  RESTORE_OWNER_PASSWORD  password for the restored owner (required by restore
                          unless the owner's OIDC link is restored)

Examples (Docker Compose):
  docker compose exec -T app node backend/dist/cli.js backup > backup.json
  docker compose exec -T app node backend/dist/cli.js restore --file - < backup.json
`;

function log(message: string): void {
  // stdout may carry the backup itself; diagnostics go to stderr.
  process.stderr.write(`${message}\n`);
}

function readStdin(): Buffer {
  return readFileSync(0);
}

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2);
  if (command !== "backup" && command !== "restore") {
    process.stderr.write(usage);
    return command === undefined || command === "help" ? 0 : 2;
  }
  const { values } = parseArgs({
    args: rest,
    options: {
      out: { type: "string" },
      file: { type: "string" },
      "include-oidc-links": { type: "boolean", default: false },
      "restore-oidc-links": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
    },
  });
  const config = loadConfig();
  const prisma = new PrismaClient({
    datasources: { db: { url: config.databaseUrl } },
  });
  try {
    if (command === "backup") {
      const file = await createBackupFile(prisma, {
        includeOidcLinks: values["include-oidc-links"] === true,
        passphrase: process.env.BACKUP_PASSPHRASE || undefined,
      });
      if (values.out && values.out !== "-") {
        writeFileSync(values.out, file.body, { mode: 0o600 });
        log(
          `Backup written to ${values.out} (${file.encrypted ? "encrypted" : "NOT encrypted"}).`,
        );
      } else {
        process.stdout.write(file.body);
      }
      return 0;
    }
    if (!values.file) {
      process.stderr.write(usage);
      return 2;
    }
    let bytes: Buffer;
    if (values.file === "-") bytes = readStdin();
    else {
      if (statSync(values.file).size > config.backupMaxBytes) {
        log("Backup file exceeds BACKUP_MAX_BYTES.");
        return 1;
      }
      bytes = readFileSync(values.file);
    }
    if (bytes.length > config.backupMaxBytes) {
      log("Backup exceeds BACKUP_MAX_BYTES.");
      return 1;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(bytes.toString("utf8"));
    } catch {
      log("The file is not valid JSON.");
      return 1;
    }
    const summary = await restoreBackup(prisma, config, parsed, {
      passphrase: process.env.BACKUP_PASSPHRASE || undefined,
      ownerPassword: process.env.RESTORE_OWNER_PASSWORD || undefined,
      restoreOidcLinks: values["restore-oidc-links"] === true,
      dryRun: values["dry-run"] === true,
    });
    log(summary.dryRun ? "Dry run OK; nothing was written." : "Restore OK.");
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    return 0;
  } catch (error) {
    if (error instanceof AppError) {
      log(`${error.code}: ${error.message}`);
      if (error.details) log(JSON.stringify(error.details));
    } else {
      log(
        error instanceof Error ? `${error.name}: ${error.message}` : "Failed.",
      );
    }
    return 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().then((code) => process.exit(code));
