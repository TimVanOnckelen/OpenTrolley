import { createHash } from "node:crypto";

import {
  type ConflictInfo,
  type ItemState,
  type ListState,
  type Mutation,
  type MutationResult,
  type PullResponse,
  type PushResponse,
  type RejectCode,
  type SnapshotResponse,
  type SyncChange,
  DEFAULT_PULL_LIMIT,
  REJECT_CODES,
  isRetryable,
  parseFieldMeta,
  planItemMutation,
  planListMutation,
  validateMutation,
} from "@opentrolley/sync";
import {
  Prisma,
  type PrismaClient,
  type ShoppingItem,
  type ShoppingList,
  type Category,
  type ListCategoryOrder,
} from "@prisma/client";

import { AppError, errors } from "../../errors.js";
import { parseInput } from "../../http.js";
import { can, type Action } from "../auth/policy.js";
import {
  type CategoryResolver,
  categoryDto,
  categoryResolver,
} from "../categories/service.js";
import {
  type Actor,
  type Tx,
  NESTED,
  mutate,
  seqString,
  stampedMeta,
  withStamp,
} from "../common/core.js";
import { itemSchemas } from "../items/routes.js";
import {
  formatQuantity,
  getItem,
  itemDto,
  createItem,
  moveItem,
  transitionItem,
  updateItem,
} from "../items/service.js";
import { listSchemas } from "../lists/routes.js";
import {
  createList,
  listDto,
  moveList,
  renameList,
  requireList,
  transitionList,
} from "../lists/service.js";

/** A device clock this far ahead of the server is clamped (never wins forever). */
export const MAX_FUTURE_SKEW_MS = 5 * 60_000;

// --- canonical entity representations ---------------------------------------

export const itemChange = (
  item: ShoppingItem,
  resolver: CategoryResolver,
): SyncChange => ({
  entity: "item",
  id: item.id,
  serverSeq: seqString(item.serverSeq),
  deleted: item.deletedAt !== null,
  data: itemDto(item, resolver),
});

export const listChange = (list: ShoppingList): SyncChange => ({
  entity: "list",
  id: list.id,
  serverSeq: seqString(list.serverSeq),
  deleted: list.deletedAt !== null,
  data: listDto(list),
});

export const categoryChange = (category: Category): SyncChange => ({
  entity: "category",
  id: category.id,
  serverSeq: seqString(category.serverSeq),
  deleted: category.deletedAt !== null,
  data: {
    ...categoryDto(category),
    deletedAt: category.deletedAt?.toISOString() ?? null,
  },
});

export const orderChange = (order: ListCategoryOrder): SyncChange => ({
  entity: "listCategoryOrder",
  id: `${order.listId}:${order.categoryId}`,
  serverSeq: seqString(order.serverSeq),
  deleted: order.deletedAt !== null,
  data: {
    listId: order.listId,
    categoryId: order.categoryId,
    rank: order.rank,
    version: order.version,
    serverSeq: seqString(order.serverSeq),
    deletedAt: order.deletedAt?.toISOString() ?? null,
  },
});

// --- push ---------------------------------------------------------------------

const ACTION_FOR: Record<Mutation["entity"], Action> = {
  item: "item.write",
  list: "list.write",
};

class Rejection extends Error {
  constructor(
    readonly code: RejectCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

const asRejectCode = (code: string): RejectCode | undefined =>
  (REJECT_CODES as readonly string[]).includes(code)
    ? (code as RejectCode)
    : undefined;

const CODE_ALIASES: Record<string, RejectCode> = {
  item_not_found: "entity_not_found",
  not_found: "entity_not_found",
};

function toRejection(error: unknown): Rejection {
  if (error instanceof Rejection) return error;
  if (error instanceof AppError) {
    const code =
      CODE_ALIASES[error.code] ??
      asRejectCode(error.code) ??
      "validation_error";
    return new Rejection(code, error.message, error.details);
  }
  if ((error as { code?: string }).code === "P2002")
    return new Rejection("id_exists", "An entity with this id already exists.");
  return new Rejection(
    "internal_error",
    "The mutation could not be processed.",
  );
}

/** Stable JSON: object keys sorted, so equal mutations hash equally. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export const hashMutation = (m: Mutation): string =>
  createHash("sha256")
    .update(
      canonical({
        deviceId: m.deviceId,
        entity: m.entity,
        entityId: m.entityId,
        op: m.op,
        payload: m.payload,
        baseVersion: m.baseVersion,
        clientTime: m.clientTime,
      }),
    )
    .digest("hex");

/**
 * Pseudo-client that lets the existing services (which open their own
 * `mutate` transaction) run inside the push transaction: `$transaction`
 * simply runs the callback on the outer transaction.
 */
function nestedClient(tx: Tx): PrismaClient {
  return new Proxy(tx as object, {
    get(target, prop) {
      if (prop === "$transaction")
        return (fn: (t: Tx) => Promise<unknown>) => fn(tx);
      const value = (target as Record<PropertyKey, unknown>)[prop];
      return typeof value === "function"
        ? (value as (...a: unknown[]) => unknown).bind(target)
        : value;
    },
    has(target, prop) {
      return prop === NESTED || prop in target;
    },
  }) as unknown as PrismaClient;
}

type Applied = {
  change: SyncChange;
  conflicts: ConflictInfo[];
};

const itemState = (row: ShoppingItem): ItemState => ({
  name: row.name,
  catalogId: row.catalogId,
  iconKey: row.iconKey,
  quantity: formatQuantity(row.quantity),
  unit: row.unit,
  note: row.note,
  categoryId: row.categoryId,
  rank: row.rank,
  checked: row.checkedAt !== null,
  deleted: row.deletedAt !== null,
  version: row.version,
  meta: parseFieldMeta(row.fieldMeta),
});

const listState = (row: ShoppingList): ListState => ({
  name: row.name,
  rank: row.rank,
  archived: row.archivedAt !== null,
  deleted: row.deletedAt !== null,
  version: row.version,
  meta: parseFieldMeta(row.fieldMeta),
});

const placementOf = (payload: Record<string, unknown>) => {
  const { rank, beforeId, afterId } = payload as Record<
    string,
    string | undefined
  >;
  return {
    ...(rank === undefined ? {} : { rank }),
    ...(beforeId === undefined ? {} : { beforeId }),
    ...(afterId === undefined ? {} : { afterId }),
  };
};

async function applyItem(
  db: PrismaClient,
  tx: Tx,
  actor: Actor,
  m: Mutation,
  resolver: CategoryResolver,
): Promise<Applied> {
  if (m.op === "create") {
    const { listId, ...rest } = m.payload as { listId: string };
    const {
      id,
      name,
      catalogId,
      originalText,
      iconKey,
      quantity,
      unit,
      note,
      categoryId,
      onDuplicate,
      ...placement
    } = parseInput(itemSchemas.create, {
      ...rest,
      id: m.entityId,
      onDuplicate:
        (rest as { onDuplicate?: string }).onDuplicate ?? "duplicate",
    });
    const result = await createItem(
      db,
      actor,
      listId,
      {
        id,
        name,
        catalogId,
        originalText,
        iconKey,
        quantity,
        unit,
        note,
        categoryId,
        onDuplicate,
        placement,
      },
      resolver,
    );
    return {
      change: itemChange(result.item, resolver),
      // A merge into an equivalent item changes the canonical id.
      conflicts: [],
    };
  }

  const row = await getItem(tx, actor.householdId, m.entityId).catch(() => {
    throw new Rejection("entity_not_found", "Item not found.");
  });
  let payload = m.payload;
  if (m.op === "update") {
    const patchFields: Record<string, unknown> = parseInput(
      itemSchemas.patch,
      payload,
    );
    delete patchFields.expectedVersion;
    if (typeof patchFields.quantity === "string")
      patchFields.quantity = new Prisma.Decimal(
        patchFields.quantity,
      ).toString();
    payload = patchFields;
  }
  const plan = planItemMutation(itemState(row), {
    op: m.op,
    payload,
    ...(m.baseVersion === undefined ? {} : { baseVersion: m.baseVersion }),
    clientTime: m.clientTime,
    deviceId: m.deviceId,
  });

  if (plan.kind === "noop") {
    let current = row;
    if (plan.restamp.length > 0) {
      current = await tx.shoppingItem.update({
        where: { id: row.id },
        data: {
          fieldMeta: stampedMeta(row.fieldMeta, plan.restamp, row.version),
          updatedAt: row.updatedAt,
        },
      });
    }
    return { change: itemChange(current, resolver), conflicts: plan.conflicts };
  }

  const { patch } = plan;
  if (patch.transition) {
    await transitionItem(db, actor, row.id, patch.transition);
  } else if (patch.move) {
    await moveItem(db, actor, row.id, placementOf(m.payload));
  } else {
    const fields = patch.fields as Record<string, unknown>;
    await updateItem(db, actor, row.id, fields);
  }
  const fresh = await getItem(tx, actor.householdId, row.id);
  return { change: itemChange(fresh, resolver), conflicts: plan.conflicts };
}

async function applyList(
  db: PrismaClient,
  tx: Tx,
  actor: Actor,
  m: Mutation,
): Promise<Applied> {
  if (m.op === "create") {
    const { id, name, ...placement } = parseInput(listSchemas.create, {
      ...m.payload,
      id: m.entityId,
    });
    const list = await createList(db, actor, { id, name, placement });
    return { change: listChange(list), conflicts: [] };
  }
  const row = await requireList(tx, actor.householdId, m.entityId, {
    includeDeleted: true,
  }).catch(() => {
    throw new Rejection("entity_not_found", "List not found.");
  });
  let payload = m.payload;
  if (m.op === "rename") {
    const parsed = parseInput(listSchemas.rename, payload);
    payload = { name: parsed.name };
  }
  const plan = planListMutation(listState(row), {
    op: m.op,
    payload,
    ...(m.baseVersion === undefined ? {} : { baseVersion: m.baseVersion }),
    clientTime: m.clientTime,
    deviceId: m.deviceId,
  });
  if (plan.kind === "noop") {
    let current = row;
    if (plan.restamp.length > 0) {
      current = await tx.shoppingList.update({
        where: { id: row.id },
        data: {
          fieldMeta: stampedMeta(row.fieldMeta, plan.restamp, row.version),
          updatedAt: row.updatedAt,
        },
      });
    }
    return { change: listChange(current), conflicts: plan.conflicts };
  }
  const { patch } = plan;
  if (patch.transition) {
    await transitionList(db, actor, row.id, patch.transition);
  } else if (patch.move) {
    await moveList(db, actor, row.id, placementOf(m.payload));
  } else if (patch.fields.name !== undefined) {
    await renameList(db, actor, row.id, { name: patch.fields.name });
  }
  const fresh = await requireList(tx, actor.householdId, row.id, {
    includeDeleted: true,
  });
  return { change: listChange(fresh), conflicts: plan.conflicts };
}

type StoredResult = {
  status: "accepted" | "conflict_resolved";
  conflicts: ConflictInfo[];
  entity: SyncChange["entity"];
  entityId: string;
};

async function loadChange(
  tx: Tx,
  householdId: string,
  stored: Pick<StoredResult, "entity" | "entityId">,
  resolver: CategoryResolver,
): Promise<SyncChange | undefined> {
  if (stored.entity === "item") {
    const row = await tx.shoppingItem.findFirst({
      where: { id: stored.entityId, householdId },
    });
    return row ? itemChange(row, resolver) : undefined;
  }
  const row = await tx.shoppingList.findFirst({
    where: { id: stored.entityId, householdId },
  });
  return row ? listChange(row) : undefined;
}

function rejected(
  mutationId: string,
  rejection: Rejection,
  change?: SyncChange,
): MutationResult {
  return {
    mutationId,
    status: "rejected",
    code: rejection.code,
    message: rejection.message,
    retryable: isRetryable(rejection.code),
    ...(change ? { change } : {}),
  };
}

async function processOne(
  prisma: PrismaClient,
  actor: Actor,
  m: Mutation,
  resolver: CategoryResolver,
  now: number,
  clamped: Map<string, number>,
): Promise<MutationResult> {
  if (!can(actor.role, ACTION_FOR[m.entity])) {
    return rejected(
      m.mutationId,
      new Rejection(
        "insufficient_role",
        "Your role no longer allows this change.",
      ),
    );
  }
  const requestHash = hashMutation(m);
  const cap = now + MAX_FUTURE_SKEW_MS;
  let t = Math.min(m.clientTime, cap);
  if (m.clientTime > cap) {
    // A far-future device would otherwise stamp all its writes of this batch
    // with the same time, and the later ones would lose against the earlier
    // (equal stamps never overwrite). Keep them strictly increasing.
    t = Math.max(t, (clamped.get(m.deviceId) ?? 0) + 1);
    clamped.set(m.deviceId, t);
  }
  const stamp = { t, d: m.deviceId };
  const effective: Mutation = { ...m, clientTime: stamp.t };

  return mutate(prisma, actor.householdId, async (tx) => {
    const existing = await tx.syncMutation.findUnique({
      where: {
        householdId_mutationId: {
          householdId: actor.householdId,
          mutationId: m.mutationId,
        },
      },
    });
    if (existing) {
      if (existing.requestHash !== requestHash) {
        return rejected(
          m.mutationId,
          new Rejection(
            "mutation_id_reuse",
            "This mutation id was already used for a different mutation.",
          ),
        );
      }
      const stored = existing.result as unknown as StoredResult;
      const change = await loadChange(tx, actor.householdId, stored, resolver);
      return {
        mutationId: m.mutationId,
        status: stored.status,
        duplicate: true,
        ...(stored.conflicts.length > 0 ? { conflicts: stored.conflicts } : {}),
        ...(change ? { change } : {}),
      } satisfies MutationResult;
    }

    await tx.$executeRawUnsafe("SAVEPOINT sync_mutation");
    try {
      const db = nestedClient(tx);
      const applied = await withStamp(stamp, () =>
        m.entity === "item"
          ? applyItem(db, tx, actor, effective, resolver)
          : applyList(db, tx, actor, effective),
      );
      const status =
        applied.conflicts.length > 0 || applied.change.id !== m.entityId
          ? ("conflict_resolved" as const)
          : ("accepted" as const);
      const stored: StoredResult = {
        status,
        conflicts: applied.conflicts,
        entity: applied.change.entity,
        entityId: applied.change.id,
      };
      await tx.syncMutation.create({
        data: {
          householdId: actor.householdId,
          mutationId: m.mutationId,
          deviceId: m.deviceId,
          userId: actor.userId,
          entity: m.entity,
          entityId: m.entityId,
          op: m.op,
          requestHash,
          status,
          result: stored as unknown as Prisma.InputJsonObject,
        },
      });
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT sync_mutation");
      return {
        mutationId: m.mutationId,
        status,
        ...(applied.conflicts.length > 0
          ? { conflicts: applied.conflicts }
          : {}),
        change: applied.change,
      } satisfies MutationResult;
    } catch (error) {
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT sync_mutation");
      throw error;
    }
  }).catch((error: unknown) => {
    const rejection = toRejection(error);
    if (rejection.code === "internal_error") throw error;
    return rejected(m.mutationId, rejection);
  });
}

export async function currentHead(
  db: PrismaClient | Tx,
  householdId: string,
): Promise<bigint> {
  const row = await db.householdSeq.findUnique({ where: { householdId } });
  return row?.lastSeq ?? 0n;
}

/**
 * Processes a batch in order. Each mutation commits on its own (so a failure
 * never rolls back its neighbours) and is recorded for idempotent replay.
 * Rejections are returned to the client, never swallowed.
 */
export async function pushMutations(
  prisma: PrismaClient,
  actor: Actor,
  rawMutations: unknown[],
): Promise<PushResponse> {
  const resolver = await categoryResolver(prisma, actor.householdId);
  const results: MutationResult[] = [];
  const now = Date.now();
  const clamped = new Map<string, number>();
  for (const raw of rawMutations) {
    const checked = validateMutation(raw);
    if (!checked.ok) {
      const id = (raw as { mutationId?: unknown } | null)?.mutationId;
      if (typeof id !== "string")
        throw errors.validation("A mutation has no valid mutationId.", {
          issues: checked.issues,
        });
      results.push({
        mutationId: id,
        status: "rejected",
        code: "validation_error",
        message: checked.issues
          .map((i) => `${i.path}: ${i.message}`)
          .join("; "),
        retryable: false,
      });
      continue;
    }
    try {
      results.push(
        await processOne(prisma, actor, checked.value, resolver, now, clamped),
      );
    } catch {
      // Unexpected failure: reported as retryable, nothing was recorded.
      results.push(
        rejected(
          checked.value.mutationId,
          new Rejection(
            "internal_error",
            "The mutation could not be processed.",
          ),
        ),
      );
    }
  }
  return {
    results,
    cursor: seqString(await currentHead(prisma, actor.householdId)),
    serverTime: Date.now(),
  };
}

// --- pull / snapshot -----------------------------------------------------------

/** Highest serverSeq of any purged tombstone (retention bumps this, monotonically). */
export async function getPurgeHorizon(
  db: PrismaClient | Tx,
  householdId: string,
): Promise<bigint> {
  const row = await db.householdSeq.findUnique({ where: { householdId } });
  return row?.purgedThroughSeq ?? 0n;
}

export function resyncRequired(reason: string): AppError {
  return new AppError(410, "resync_required", reason, {
    snapshot: "/api/v1/sync/snapshot",
  });
}

export async function pullChanges(
  prisma: PrismaClient,
  householdId: string,
  cursor: bigint,
  limit: number = DEFAULT_PULL_LIMIT,
): Promise<PullResponse> {
  const resolver = await categoryResolver(prisma, householdId);
  // One snapshot across all four tables: otherwise a transaction committing
  // between two reads could make the cursor skip a change.
  return prisma.$transaction(
    async (tx) => {
      const seq = await tx.householdSeq.findUnique({ where: { householdId } });
      const head = seq?.lastSeq ?? 0n;
      const purged = await getPurgeHorizon(tx, householdId);
      if (cursor > head)
        throw resyncRequired("The cursor is ahead of the server history.");
      if (cursor !== 0n && cursor < purged)
        throw resyncRequired(
          "The cursor is older than the retained deletion history.",
        );
      const where = { householdId, serverSeq: { gt: cursor } };
      const args = {
        where,
        orderBy: { serverSeq: "asc" as const },
        take: limit + 1,
      };
      const [lists, items, categories, orders] = await Promise.all([
        tx.shoppingList.findMany(args),
        tx.shoppingItem.findMany(args),
        tx.category.findMany(args),
        tx.listCategoryOrder.findMany(args),
      ]);
      const all: SyncChange[] = [
        ...lists.map(listChange),
        ...items.map((i) => itemChange(i, resolver)),
        ...categories.map(categoryChange),
        ...orders.map(orderChange),
      ].sort((a, b) => compareBig(a.serverSeq, b.serverSeq));
      const hasMore = all.length > limit;
      const changes = all.slice(0, limit);
      const last = changes[changes.length - 1];
      return {
        changes,
        hasMore,
        // Only advance to a seq we fully delivered; at the end, to the head.
        cursor: hasMore && last ? last.serverSeq : seqString(head),
        serverTime: Date.now(),
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}

const compareBig = (a: string, b: string): number => {
  const x = BigInt(a);
  const y = BigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

export async function snapshot(
  prisma: PrismaClient,
  householdId: string,
): Promise<SnapshotResponse> {
  const resolver = await categoryResolver(prisma, householdId);
  return prisma.$transaction(
    async (tx) => {
      const head = await currentHead(tx, householdId);
      const live = { householdId, deletedAt: null };
      const [lists, items, categories, orders] = await Promise.all([
        tx.shoppingList.findMany({ where: live, orderBy: { id: "asc" } }),
        tx.shoppingItem.findMany({ where: live, orderBy: { id: "asc" } }),
        tx.category.findMany({ where: live, orderBy: { id: "asc" } }),
        tx.listCategoryOrder.findMany({
          where: live,
          orderBy: [{ listId: "asc" }, { categoryId: "asc" }],
        }),
      ]);
      const listIds = new Set(lists.map((l) => l.id));
      return {
        cursor: seqString(head),
        serverTime: Date.now(),
        lists: lists.map(listChange),
        items: items
          .filter((i) => listIds.has(i.listId))
          .map((i) => itemChange(i, resolver)),
        categories: categories.map(categoryChange),
        listCategoryOrders: orders
          .filter((o) => listIds.has(o.listId))
          .map(orderChange),
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 30_000,
    },
  );
}
