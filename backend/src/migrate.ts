import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

/** Applies pending Prisma migrations with `prisma migrate deploy` (never destructive). */
export function runMigrations(
  databaseUrl: string,
  log: (line: string) => void,
): Promise<void> {
  const prismaCli = require.resolve("prisma/build/index.js");
  const schema = fileURLToPath(
    new URL("../prisma/schema.prisma", import.meta.url),
  );
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      [prismaCli, "migrate", "deploy", "--schema", schema],
      {
        env: {
          ...process.env,
          DATABASE_URL: databaseUrl,
          // No telemetry / update checks (privacy: no phone-home).
          CHECKPOINT_DISABLE: "1",
          PRISMA_HIDE_UPDATE_MESSAGE: "1",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      // Output never contains the database URL password (Prisma prints host/db only).
      for (const line of output.split("\n").filter(Boolean)) log(line);
      if (code === 0) resolvePromise();
      else reject(new Error(`prisma migrate deploy exited with code ${code}`));
    });
  });
}
