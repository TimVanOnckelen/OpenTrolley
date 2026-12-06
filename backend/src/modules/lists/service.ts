import { compareRanked } from "@opentrolley/sync";
import type { PrismaClient, ShoppingList } from "@prisma/client";

import { errors } from "../../errors.js";
import {
  type Actor,
  type Db,
  type Placement,
  checkVersion,
  idExists,
  mutate,
  nextSeq,
  recordActivity,
  resolveRank,
  seqString,
  stampedMeta,
} from "../common/core.js";

export const MAX_LISTS = 500;

export type ListStatus = "active" | "archived" | "deleted" | "all";

export type ListCounts = { itemCount: number; checkedCount: number };

export function listDto(list: ShoppingList, counts?: ListCounts) {
  return {
    id: list.id,
    name: list.name,
    rank: list.rank,
    archivedAt: list.archivedAt?.toISOString() ?? null,
    deletedAt: list.deletedAt?.toISOString() ?? null,
    createdBy: list.createdBy,
    createdAt: list.createdAt.toISOString(),
    updatedAt: list.updatedAt.toISOString(),
    version: list.version,
    serverSeq: seqString(list.serverSeq),
    ...(counts ?? {}),
  };
}

export async function listCounts(
  db: Db,
  householdId: string,
  listIds: string[],
): Promise<Map<string, ListCounts>> {
  const where = { householdId, listId: { in: listIds }, deletedAt: null };
  const [all, checked] = await Promise.all([
    db.shoppingItem.groupBy({ by: ["listId"], where, _count: { _all: true } }),
    db.shoppingItem.groupBy({
      by: ["listId"],
      where: { ...where, checkedAt: { not: null } },
      _count: { _all: true },
    }),
  ]);
  const result = new Map<string, ListCounts>();
  for (const id of listIds) result.set(id, { itemCount: 0, checkedCount: 0 });
  for (const row of all) result.get(row.listId)!.itemCount = row._count._all;
  for (const row of checked)
    result.get(row.listId)!.checkedCount = row._count._all;
  return result;
}

export async function findLists(
  db: Db,
  householdId: string,
  status: ListStatus,
): Promise<ShoppingList[]> {
  const where =
    status === "active"
      ? { deletedAt: null, archivedAt: null }
      : status === "archived"
        ? { deletedAt: null, archivedAt: { not: null } }
        : status === "deleted"
          ? { deletedAt: { not: null } }
          : {};
  const lists = await db.shoppingList.findMany({
    where: { householdId, ...where },
  });
  return lists.sort(compareRanked);
}

export async function requireList(
  db: Db,
  householdId: string,
  id: string,
  options: { includeDeleted?: boolean } = {},
): Promise<ShoppingList> {
  const list = await db.shoppingList.findFirst({
    where: {
      id,
      householdId,
      ...(options.includeDeleted ? {} : { deletedAt: null }),
    },
  });
  if (!list) throw errors.notFound("List not found.", "list_not_found");
  return list;
}

async function bump(
  tx: Parameters<Parameters<typeof mutate>[2]>[0],
  actor: Actor,
  list: ShoppingList,
  groups: string[],
  data: Record<string, unknown>,
): Promise<ShoppingList> {
  return tx.shoppingList.update({
    where: { id: list.id },
    data: {
      ...data,
      fieldMeta: stampedMeta(list.fieldMeta, groups, list.version + 1),
      version: { increment: 1 },
      serverSeq: await nextSeq(tx, actor.householdId),
    },
  });
}

export async function createList(
  prisma: PrismaClient,
  actor: Actor,
  input: { id?: string | undefined; name: string; placement: Placement },
): Promise<ShoppingList> {
  return mutate(prisma, actor.householdId, async (tx) => {
    if (
      input.id &&
      (await tx.shoppingList.findUnique({
        where: { id: input.id },
        select: { id: true },
      }))
    ) {
      throw idExists();
    }
    const siblings = await findLists(tx, actor.householdId, "all");
    if (siblings.filter((l) => !l.deletedAt).length >= MAX_LISTS) {
      throw errors.conflict(
        "limit_reached",
        "Too many lists in this household.",
      );
    }
    const rank = resolveRank(
      siblings.filter((l) => !l.deletedAt),
      input.placement,
    );
    const list = await tx.shoppingList.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        householdId: actor.householdId,
        name: input.name,
        rank,
        createdBy: actor.userId,
        serverSeq: await nextSeq(tx, actor.householdId),
      },
    });
    await recordActivity(tx, actor, {
      action: "list.created",
      targetType: "list",
      targetId: list.id,
      listId: list.id,
      summary: { name: list.name },
    });
    return list;
  });
}

export async function renameList(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
  input: { name: string; expectedVersion?: number | undefined },
): Promise<ShoppingList> {
  return mutate(prisma, actor.householdId, async (tx) => {
    const list = await requireList(tx, actor.householdId, id);
    checkVersion(input.expectedVersion, list.version);
    if (list.name === input.name) return list;
    const updated = await bump(tx, actor, list, ["name"], { name: input.name });
    await recordActivity(tx, actor, {
      action: "list.renamed",
      targetType: "list",
      targetId: id,
      listId: id,
      summary: { name: input.name, from: list.name, to: input.name },
    });
    return updated;
  });
}

export async function moveList(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
  placement: Placement,
): Promise<ShoppingList> {
  return mutate(prisma, actor.householdId, async (tx) => {
    const list = await requireList(tx, actor.householdId, id);
    const siblings = (await findLists(tx, actor.householdId, "all")).filter(
      (l) => !l.deletedAt && l.id !== id,
    );
    const rank = resolveRank(siblings, placement);
    const updated = await bump(tx, actor, list, ["rank"], { rank });
    await recordActivity(tx, actor, {
      action: "list.moved",
      targetType: "list",
      targetId: id,
      listId: id,
      summary: { name: list.name },
    });
    return updated;
  });
}

type Transition = "archive" | "unarchive" | "delete" | "restore";

const transitions: Record<
  Transition,
  { action: string; group: string; data: () => Record<string, unknown> }
> = {
  archive: {
    action: "list.archived",
    group: "archive",
    data: () => ({ archivedAt: new Date() }),
  },
  unarchive: {
    action: "list.unarchived",
    group: "archive",
    data: () => ({ archivedAt: null }),
  },
  delete: {
    action: "list.deleted",
    group: "deleted",
    data: () => ({ deletedAt: new Date() }),
  },
  restore: {
    action: "list.restored",
    group: "deleted",
    data: () => ({ deletedAt: null }),
  },
};

/** Archive/unarchive/delete/restore; repeating a transition is a no-op. */
export async function transitionList(
  prisma: PrismaClient,
  actor: Actor,
  id: string,
  transition: Transition,
): Promise<ShoppingList> {
  return mutate(prisma, actor.householdId, async (tx) => {
    const list = await requireList(tx, actor.householdId, id, {
      includeDeleted: transition === "restore" || transition === "delete",
    });
    const already =
      (transition === "archive" && list.archivedAt) ||
      (transition === "unarchive" && !list.archivedAt) ||
      (transition === "delete" && list.deletedAt) ||
      (transition === "restore" && !list.deletedAt);
    if (already) return list;
    const spec = transitions[transition];
    const updated = await bump(tx, actor, list, [spec.group], spec.data());
    await recordActivity(tx, actor, {
      action: spec.action,
      targetType: "list",
      targetId: id,
      listId: id,
      summary: { name: list.name },
    });
    return updated;
  });
}
