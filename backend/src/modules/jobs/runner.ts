import type { FastifyInstance } from "fastify";

import { errors } from "../../errors.js";
import { runAuthCleanup, runRetention, type JobCounts } from "./retention.js";

export const jobNames = ["retention-cleanup", "auth-cleanup"] as const;
export type JobName = (typeof jobNames)[number];

export const jobSchedules: Record<JobName, string> = {
  "retention-cleanup": "17 3 * * *",
  "auth-cleanup": "47 * * * *",
};

type JobFn = (app: FastifyInstance) => Promise<JobCounts>;

const jobs: Record<JobName, JobFn> = {
  "retention-cleanup": (app) => runRetention(app.prisma, app.config),
  "auth-cleanup": (app) => runAuthCleanup(app.prisma),
};

export function isJobName(name: string): name is JobName {
  return (jobNames as readonly string[]).includes(name);
}

const running = new Set<string>();

export type JobRunDto = {
  id: string;
  name: string;
  trigger: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  counts: Record<string, number>;
  error: string | null;
};

export function jobRunDto(row: {
  id: string;
  name: string;
  trigger: string;
  status: string;
  startedAt: Date;
  finishedAt: Date | null;
  counts: unknown;
  error: string | null;
}): JobRunDto {
  return {
    id: row.id,
    name: row.name,
    trigger: row.trigger,
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    counts: (row.counts ?? {}) as Record<string, number>,
    error: row.error,
  };
}

/**
 * Runs a job and records start/end/status/counts in `job_runs`. Concurrent
 * runs of the same job within this process are refused (409). Failures are
 * recorded with a generic message; details go to the structured log only.
 */
export async function runJob(
  app: FastifyInstance,
  name: JobName,
  trigger: "schedule" | "manual",
): Promise<JobRunDto> {
  if (running.has(name)) {
    throw errors.conflict("job_running", `Job "${name}" is already running.`);
  }
  running.add(name);
  const timer = process.hrtime.bigint();
  const observe = (result: "success" | "failed"): void => {
    app.metrics.jobRuns.inc({ job: name, result });
    app.metrics.jobDuration.observe(
      { job: name },
      Number(process.hrtime.bigint() - timer) / 1e9,
    );
    if (result === "success") {
      app.metrics.jobLastSuccess.set({ job: name }, Date.now() / 1000);
    }
  };
  const run = await app.prisma.jobRun.create({
    data: { name, trigger, status: "running" },
  });
  try {
    const counts = await jobs[name](app);
    const done = await app.prisma.jobRun.update({
      where: { id: run.id },
      data: { status: "success", finishedAt: new Date(), counts },
    });
    observe("success");
    app.log.info({ job: name, trigger, counts }, "job finished");
    return jobRunDto(done);
  } catch (error) {
    observe("failed");
    app.log.error({ err: error, job: name, trigger }, "job failed");
    const failed = await app.prisma.jobRun.update({
      where: { id: run.id },
      data: {
        status: "failed",
        finishedAt: new Date(),
        error: "The job failed; see the server log for details.",
      },
    });
    return jobRunDto(failed);
  } finally {
    running.delete(name);
  }
}

/** Marks runs left "running" by a crashed process as failed. */
export async function failStaleRuns(app: FastifyInstance): Promise<void> {
  await app.prisma.jobRun.updateMany({
    where: { status: "running" },
    data: {
      status: "failed",
      finishedAt: new Date(),
      error: "Interrupted by a server restart.",
    },
  });
}
