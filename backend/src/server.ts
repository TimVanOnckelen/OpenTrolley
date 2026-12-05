import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { runMigrations } from "./migrate.js";
import { startScheduler } from "./modules/jobs/scheduler.js";

async function main(): Promise<void> {
  const config = loadConfig();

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
    }),
  );
  process.exit(1);
});
