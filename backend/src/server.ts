import { DatabaseNewerError, preflight } from "./boot.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { runMigrations } from "./migrate.js";
import { startScheduler } from "./modules/jobs/scheduler.js";

async function main(): Promise<void> {
  const config = loadConfig();

  const log = (msg: string, fields: Record<string, unknown> = {}): void =>
    console.log(
      JSON.stringify({ level: "info", msg, component: "boot", ...fields }),
    );
  // Wait for PostgreSQL (backoff), then refuse to run against a schema that is
  // newer than this build (downgrade guard) before anything is migrated.
  await preflight(config.databaseUrl, config.dbConnectMaxWaitMs, log);

  if (config.runMigrations) {
    // Plain stdout: the structured logger needs the app to exist first.
    console.log(
      JSON.stringify({ level: "info", msg: "running database migrations" }),
    );
    await runMigrations(config.databaseUrl, (line) =>
      console.log(
        JSON.stringify({ level: "info", msg: line, component: "migrate" }),
      ),
    );
  }

  const app = await buildApp({ config });

  const stopScheduler = config.jobsEnabled
    ? await startScheduler(app)
    : () => undefined;

  await app.notifications.start();

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, "shutting down");
    const timer = setTimeout(() => {
      app.log.error("graceful shutdown timed out; forcing exit");
      process.exit(1);
    }, config.shutdownTimeoutMs);
    timer.unref();
    try {
      stopScheduler();
      await app.close(); // stops accepting, drains in-flight requests, disconnects Prisma
      process.exit(0);
    } catch (error) {
      app.log.error({ err: error }, "error during shutdown");
      process.exit(1);
    }
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  await app.listen({ host: config.host, port: config.port });
}

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      level: "fatal",
      msg: error instanceof Error ? error.message : String(error),
      ...(error instanceof DatabaseNewerError
        ? { unknownMigrations: error.unknownMigrations }
        : {}),
    }),
  );
  process.exit(1);
});
