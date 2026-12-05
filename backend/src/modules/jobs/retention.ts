import type { PrismaClient } from "@prisma/client";

import type { Config } from "../../config.js";
import { mutate, nextSeq } from "../common/core.js";
import { getRetention } from "../settings/service.js";

export type JobCounts = Record<string, number>;

const DAY_MS = 86_400_000;
const days = (n: number, now: Date) => new Date(now.getTime() - n * DAY_MS);

/**
 * Retention cleanup (SPEC ADMIN-03..05). Idempotent: each step only touches
 * rows past their cutoff, so a second run finds nothing.
 *
 * 1. Completed items older than `completedItemsDays` are tombstoned (soft
 *    delete with a new serverSeq so clients learn about it). Unchecked items
 *    are never touched.
 * 2. Activity events older than `activityDays` are deleted.
 * 3. Tombstones (deletedAt) older than `tombstoneDays` are physically deleted,
 *    and the household's `purgedThroughSeq` is raised to the highest serverSeq
 *    removed, so the sync layer answers `resync_required` to cursors below it.
 *    Rows that were never tombstoned (active data) are never deleted, except
 *    children cascading from a purged list/category.
 * 4. `sync_mutations` idempotency records older than the tombstone retention
 *    are deleted.
 */
export async function runRetention(
  prisma: PrismaClient,
  config: Config,
  now = new Date(),
): Promise<JobCounts> {
  const retention = await getRetention(prisma, config);
  const counts: JobCounts = {
    completedItemsTombstoned: 0,
    activityDeleted: 0,
    itemsPurged: 0,
    listsPurged: 0,
    categoriesPurged: 0,
    categoryOrdersPurged: 0,
    syncMutationsDeleted: 0,
  };

  // 1. Completed items -> tombstones, per household (serializes with writers).
  const completedCutoff = days(retention.completedItemsDays, now);
  const completedWhere = {
    deletedAt: null,
    checkedAt: { not: null, lt: completedCutoff },
  };
  const completedHouseholds = await prisma.shoppingItem.findMany({
    where: completedWhere,
    distinct: ["householdId"],
    select: { householdId: true },
  });
  const BATCH = 500;
  for (const { householdId } of completedHouseholds) {
    // Bounded transactions: a large backlog is processed in batches so no
    // single transaction holds the household lock for long.
    for (;;) {
      const done = await mutate(prisma, householdId, async (tx) => {
        const items = await tx.shoppingItem.findMany({
          where: { ...completedWhere, householdId },
          orderBy: { id: "asc" },
          take: BATCH,
          select: { id: true },
        });
        for (const { id } of items) {
          await tx.shoppingItem.update({
            where: { id },
            data: {
              deletedAt: now,
              version: { increment: 1 },
              serverSeq: await nextSeq(tx, householdId),
            },
          });
        }
        return items.length;
      });
      counts.completedItemsTombstoned! += done;
      if (done < BATCH) break;
    }
  }

  // 2. Activity.
  counts.activityDeleted = (
    await prisma.activityEvent.deleteMany({
      where: { createdAt: { lt: days(retention.activityDays, now) } },
    })
  ).count;

  // 3. Tombstone purge.
  const cutoff = days(retention.tombstoneDays, now);
  const tombstoned = { deletedAt: { lt: cutoff } };
  const sources = await Promise.all([
    prisma.shoppingItem.findMany({
      where: tombstoned,
      distinct: ["householdId"],
      select: { householdId: true },
    }),
    prisma.shoppingList.findMany({
      where: tombstoned,
      distinct: ["householdId"],
      select: { householdId: true },
    }),
    prisma.category.findMany({
      where: tombstoned,
      distinct: ["householdId"],
      select: { householdId: true },
    }),
    prisma.listCategoryOrder.findMany({
      where: tombstoned,
      distinct: ["householdId"],
      select: { householdId: true },
    }),
  ]);
  const purgeHouseholds = new Set(sources.flat().map((r) => r.householdId));
  for (const householdId of purgeHouseholds) {
    const purged = await mutate(prisma, householdId, async (tx) => {
      const where = { householdId, ...tombstoned };
      let horizon = 0n;
      const track = (rows: { serverSeq: bigint }[]) => {
        for (const r of rows) if (r.serverSeq > horizon) horizon = r.serverSeq;
      };
      const lists = await tx.shoppingList.findMany({
        where,
        select: { id: true, serverSeq: true },
      });
      const cats = await tx.category.findMany({
        where,
        select: { id: true, serverSeq: true },
      });
      const listIds = lists.map((x) => x.id);
      const catIds = cats.map((x) => x.id);
      // Items of purged lists go with them (FK cascade): include them in the horizon.
      const items = await tx.shoppingItem.findMany({
        where: { householdId, OR: [tombstoned, { listId: { in: listIds } }] },
        select: { id: true, serverSeq: true },
      });
      const orders = await tx.listCategoryOrder.findMany({
        where: {
          householdId,
          OR: [
            tombstoned,
            { listId: { in: listIds } },
            { categoryId: { in: catIds } },
          ],
        },
        select: { listId: true, categoryId: true, serverSeq: true },
      });
      track(lists);
      track(cats);
      track(items);
      track(orders);
      await tx.shoppingItem.deleteMany({
        where: { id: { in: items.map((x) => x.id) } },
      });
      for (const o of orders) {
        await tx.listCategoryOrder.deleteMany({
          where: { listId: o.listId, categoryId: o.categoryId },
        });
      }
      await tx.shoppingList.deleteMany({ where: { id: { in: listIds } } });
      await tx.category.deleteMany({ where: { id: { in: catIds } } });
      if (horizon > 0n) {
        await tx.$executeRaw`UPDATE household_seq SET "purgedThroughSeq" = GREATEST("purgedThroughSeq", ${horizon}) WHERE "householdId" = ${householdId}::uuid`;
      }
      return {
        items: items.length,
        lists: lists.length,
        cats: cats.length,
        orders: orders.length,
      };
    });
    counts.itemsPurged! += purged.items;
    counts.listsPurged! += purged.lists;
    counts.categoriesPurged! += purged.cats;
    counts.categoryOrdersPurged! += purged.orders;
  }

  // 4. Sync mutation idempotency records: a client replaying a mutation older
  // than the tombstone retention is forced to resync anyway, so they can go.
  counts.syncMutationsDeleted = (
    await prisma.syncMutation.deleteMany({
      where: { createdAt: { lt: cutoff } },
    })
  ).count;
  return counts;
}

/** Removes expired transient authentication data and old job history. */
export async function runAuthCleanup(
  prisma: PrismaClient,
  now = new Date(),
): Promise<JobCounts> {
  const old = days(30, now);
  const [states, sessions, jobRuns, deliveries, tickets] = await Promise.all([
    prisma.oidcLoginState.deleteMany({ where: { expiresAt: { lt: now } } }),
    prisma.session.deleteMany({
      where: {
        OR: [
          { revokedAt: { lt: old } },
          {
            expiresAt: { lt: old },
            OR: [{ refreshExpiresAt: null }, { refreshExpiresAt: { lt: old } }],
          },
        ],
      },
    }),
    prisma.jobRun.deleteMany({
      where: { startedAt: { lt: days(90, now) }, status: { not: "running" } },
    }),
    // Push outbox: finished deliveries and unreadable Expo tickets do not live forever.
    prisma.notificationDelivery.deleteMany({
      where: {
        status: { in: ["sent", "failed", "skipped"] },
        createdAt: { lt: days(7, now) },
      },
    }),
    prisma.expoPushTicket.deleteMany({
      where: { createdAt: { lt: days(2, now) } },
    }),
  ]);
  return {
    notificationDeliveriesDeleted: deliveries.count,
    expoTicketsDeleted: tickets.count,
    oidcStatesDeleted: states.count,
    sessionsDeleted: sessions.count,
    jobRunsDeleted: jobRuns.count,
  };
}
