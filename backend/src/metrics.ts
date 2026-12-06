import {
  Counter,
  Gauge,
  Histogram,
  Registry,
  collectDefaultMetrics,
} from "prom-client";
import type { FastifyInstance } from "fastify";

declare module "fastify" {
  interface FastifyInstance {
    metrics: Metrics;
  }
  interface FastifyRequest {
    metricsStart?: bigint;
  }
}

/**
 * Prometheus metrics (SPEC 8). Every label has a small fixed domain: route
 * *patterns* (never raw URLs), HTTP status codes, job names, enum results.
 * No item names, notes, emails, URLs with secrets or push tokens, ever.
 * The registry is created per app instance (no global state), updated
 * unconditionally (cheap) and only *exposed* when METRICS_ENABLED=true.
 */
export type Metrics = ReturnType<typeof createMetrics>;

export function createMetrics(app: () => FastifyInstance) {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry, prefix: "ot_" });

  const httpDuration = new Histogram({
    name: "ot_http_request_duration_seconds",
    help: "HTTP request duration by route pattern and status code.",
    labelNames: ["method", "route", "status"] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [registry],
  });
  const syncPushMutations = new Counter({
    name: "ot_sync_push_mutations_total",
    help: "Sync mutations processed, by result.",
    labelNames: ["result"] as const,
    registers: [registry],
  });
  const syncPull = new Counter({
    name: "ot_sync_pull_requests_total",
    help: "Sync pull requests, by result (ok, resync_required).",
    labelNames: ["result"] as const,
    registers: [registry],
  });
  const wsOpened = new Counter({
    name: "ot_ws_connections_opened_total",
    help: "Authenticated WebSocket connections opened.",
    registers: [registry],
  });
  new Gauge({
    name: "ot_ws_connections",
    help: "Currently open authenticated WebSocket connections.",
    registers: [registry],
    collect() {
      this.set(app().wsGateway?.connectionCount() ?? 0);
    },
  });
  const jobRuns = new Counter({
    name: "ot_job_runs_total",
    help: "Maintenance job runs by job and result.",
    labelNames: ["job", "result"] as const,
    registers: [registry],
  });
  const jobDuration = new Histogram({
    name: "ot_job_duration_seconds",
    help: "Maintenance job duration.",
    labelNames: ["job"] as const,
    buckets: [0.05, 0.25, 1, 5, 30, 120, 600],
    registers: [registry],
  });
  const jobLastSuccess = new Gauge({
    name: "ot_job_last_success_timestamp_seconds",
    help: "Unix time of the last successful run of a job.",
    labelNames: ["job"] as const,
    registers: [registry],
  });
  const notificationDeliveries = new Counter({
    name: "ot_notification_deliveries_total",
    help: "Notification delivery outcomes (sent, skipped, retry, failed).",
    labelNames: ["result"] as const,
    registers: [registry],
  });
  const pushProvider = new Counter({
    name: "ot_push_provider_results_total",
    help: "Push provider send outcomes per target (web, expo).",
    labelNames: ["provider", "result"] as const,
    registers: [registry],
  });
  const dbUp = new Gauge({
    name: "ot_db_up",
    help: "1 when the database answered a ping during the scrape.",
    registers: [registry],
  });
  const dbPing = new Gauge({
    name: "ot_db_ping_seconds",
    help: "Duration of the database ping during the scrape.",
    registers: [registry],
  });
  const dbConnections = new Gauge({
    name: "ot_db_connections",
    help: "Database connections of this database by state (pg_stat_activity).",
    labelNames: ["state"] as const,
    registers: [registry],
  });

  /** Refreshes the database gauges; called at scrape time. */
  async function collectDb(): Promise<void> {
    const prisma = app().prisma;
    const started = process.hrtime.bigint();
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbPing.set(Number(process.hrtime.bigint() - started) / 1e9);
      dbUp.set(1);
      const rows = await prisma.$queryRaw<{ state: string; n: bigint }[]>`
        SELECT COALESCE(state, 'unknown') AS state, count(*) AS n
        FROM pg_stat_activity WHERE datname = current_database()
        GROUP BY 1`;
      dbConnections.reset();
      for (const state of ["active", "idle", "idle in transaction"]) {
        dbConnections.set({ state }, 0);
      }
      for (const row of rows) {
        const state = ["active", "idle", "idle in transaction"].includes(
          row.state,
        )
          ? row.state
          : "other";
        dbConnections.inc({ state }, Number(row.n));
      }
    } catch {
      dbUp.set(0);
    }
  }

  return {
    registry,
    httpDuration,
    syncPushMutations,
    syncPull,
    wsOpened,
    jobRuns,
    jobDuration,
    jobLastSuccess,
    notificationDeliveries,
    pushProvider,
    collectDb,
  };
}
