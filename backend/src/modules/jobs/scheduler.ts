import type { FastifyInstance } from "fastify";
import cron, { type ScheduledTask } from "node-cron";

import { failStaleRuns, jobNames, jobSchedules, runJob } from "./runner.js";

/**
 * Registers the cron schedules. Called from the server bootstrap only (never
 * from `buildApp`), so tests and tooling never start timers. Returns a stop
 * function used on shutdown.
 */
export async function startScheduler(
  app: FastifyInstance,
): Promise<() => void> {
  await failStaleRuns(app);
  const tasks: ScheduledTask[] = jobNames.map((name) =>
    cron.schedule(jobSchedules[name], () => {
      runJob(app, name, "schedule").catch((error: unknown) =>
        app.log.warn({ err: error, job: name }, "scheduled job skipped"),
      );
    }),
  );
  app.log.info({ jobs: jobNames }, "job scheduler started");
  return () => {
    for (const task of tasks) void task.stop();
  };
}
