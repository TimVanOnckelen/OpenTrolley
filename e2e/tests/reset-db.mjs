// Recreates the default `ot_pwa` database so the first-run setup flow is available.
// Run by `npm run e2e` before Playwright starts the backend. Skipped when
// E2E_DATABASE_URL is set (then the caller provides an empty database).
import { execFileSync } from "node:child_process";

if (!process.env.E2E_DATABASE_URL) {
  const env = {
    ...process.env,
    PGPASSWORD: process.env.PGPASSWORD ?? "opentrolley",
  };
  const args = ["-h", "localhost", "-U", "opentrolley"];
  try {
    execFileSync("dropdb", [...args, "--if-exists", "--force", "ot_pwa"], {
      env,
    });
    execFileSync("createdb", [...args, "ot_pwa"], { env });
  } catch (error) {
    console.warn(
      "Could not recreate database ot_pwa (is the PostgreSQL client installed?):",
      error.message,
    );
  }
}
