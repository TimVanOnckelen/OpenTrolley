import { readFileSync } from "node:fs";

import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { errors } from "../../errors.js";
import { parseInput } from "../../http.js";
import { requireAction } from "../auth/guards.js";
import { can } from "../auth/policy.js";
import {
  isJobName,
  jobNames,
  jobRunDto,
  jobSchedules,
  runJob,
} from "../jobs/runner.js";
import { findSetting } from "../settings/registry.js";
import {
  getRetention,
  isConfigured,
  listSettings,
  updateSettings,
} from "../settings/service.js";

const serverVersion: string = (() => {
  try {
    const pkg = JSON.parse(
      readFileSync(new URL("../../../package.json", import.meta.url), "utf8"),
    ) as { version?: string };
    return pkg.version ?? "unknown";
  } catch {
    return "unknown";
  }
})();

const updateBody = z.object({
  householdName: z.string().trim().min(1).max(100).optional(),
  settings: z
    .record(z.string(), z.union([z.string(), z.number(), z.null()]))
    .optional(),
});
const jobParams = z.object({ name: z.string().min(1).max(64) });

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  const prisma = app.prisma;

  app.get(
    "/api/v1/admin/settings",
    { preHandler: requireAction("retention.configure") },
    async (request) => {
      const householdId = request.auth!.membership!.householdId;
      const household = await prisma.household.findUniqueOrThrow({
        where: { id: householdId },
      });
      return {
        household: { id: household.id, name: household.name },
        settings: await listSettings(prisma, app.config),
        retention: await getRetention(prisma, app.config),
      };
    },
  );

  app.put(
    "/api/v1/admin/settings",
    { preHandler: requireAction("retention.configure") },
    async (request, reply) => {
      const auth = request.auth!;
      const body = parseInput(updateBody, request.body);
      const role = auth.membership!.role;
      // Each key is authorized by its own action (all admin+ today).
      for (const key of Object.keys(body.settings ?? {})) {
        const def = findSetting(key);
        if (def && !can(role, def.action)) {
          throw errors.forbidden(
            "Your role does not allow this action.",
            "insufficient_role",
          );
        }
      }
      if (body.householdName !== undefined && !can(role, "household.manage")) {
        throw errors.forbidden(
          "Your role does not allow this action.",
          "insufficient_role",
        );
      }
      if (body.settings) {
        await updateSettings(prisma, app.config, auth.user.id, body.settings);
      }
      if (body.householdName !== undefined) {
        await prisma.household.update({
          where: { id: auth.membership!.householdId },
          data: { name: body.householdName },
        });
      }
      return reply.code(204).send();
    },
  );

  app.get(
    "/api/v1/admin/status",
    { preHandler: requireAction("admin.status") },
    async (request) => {
      const householdId = request.auth!.membership!.householdId;
      let databaseOk = true;
      try {
        await prisma.$queryRaw`SELECT 1`;
      } catch {
        databaseOk = false;
      }
      const migrations = await prisma.$queryRaw<
        { migration_name: string; finished_at: Date | null }[]
      >`SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY started_at DESC`.catch(
        () => [],
      );
      const [
        members,
        lists,
        activeItems,
        completedItems,
        tombstones,
        activityEvents,
        recents,
        runs,
        seq,
      ] = await Promise.all([
        prisma.membership.count({ where: { householdId } }),
        prisma.shoppingList.count({ where: { householdId, deletedAt: null } }),
        prisma.shoppingItem.count({
          where: { householdId, deletedAt: null, checkedAt: null },
        }),
        prisma.shoppingItem.count({
          where: { householdId, deletedAt: null, checkedAt: { not: null } },
        }),
        prisma.shoppingItem.count({
          where: { householdId, deletedAt: { not: null } },
        }),
        prisma.activityEvent.count({ where: { householdId } }),
        prisma.recentItem.count({ where: { householdId } }),
        prisma.jobRun.findMany({ orderBy: { startedAt: "desc" }, take: 30 }),
        prisma.householdSeq.findUnique({ where: { householdId } }),
      ]);
      const settings = await listSettings(prisma, app.config);
      const isSet = (key: string) =>
        settings.find((s) => s.key === key)?.isSet === true;
      return {
        version: serverVersion,
        database: { ok: databaseOk },
        migrations: {
          applied: migrations.filter((m) => m.finished_at).length,
          pending: migrations.filter((m) => !m.finished_at).length,
          latest: migrations[0]?.migration_name ?? null,
        },
        jobs: jobNames.map((name) => ({
          name,
          schedule: jobSchedules[name],
          enabled: app.config.jobsEnabled,
          lastRun: runs.find((r) => r.name === name)
            ? jobRunDto(runs.find((r) => r.name === name)!)
            : null,
        })),
        jobRuns: runs.map(jobRunDto),
        counts: {
          members,
          lists,
          activeItems,
          completedItems,
          tombstones,
          activityEvents,
          recents,
        },
        sync: { purgedThroughSeq: (seq?.purgedThroughSeq ?? 0n).toString() },
        oidc: {
          configured: app.config.oidc !== undefined,
          localLoginEnabled: app.config.localLoginEnabled,
        },
        push: {
          webPushConfigured: await isConfigured(prisma, app.config, [
            "push.vapidPublicKey",
            "push.vapidPrivateKey",
          ]),
          expoConfigured: isSet("push.expoAccessToken"),
          enabled: app.config.notifications.enabled,
          webSubscriptions: await prisma.webPushSubscription.count(),
          expoRegistrations: await prisma.expoPushRegistration.count(),
          pendingDeliveries: await prisma.notificationDelivery.count({
            where: { status: { in: ["pending", "sending"] } },
          }),
          failedDeliveries: await prisma.notificationDelivery.count({
            where: { status: "failed" },
          }),
        },
        retention: await getRetention(prisma, app.config),
      };
    },
  );

  app.post(
    "/api/v1/admin/jobs/:name/run",
    { preHandler: requireAction("jobs.run") },
    async (request) => {
      const { name } = parseInput(jobParams, request.params);
      if (!isJobName(name))
        throw errors.notFound("Unknown job.", "job_unknown");
      return { run: await runJob(app, name, "manual") };
    },
  );
}
