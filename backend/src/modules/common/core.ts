import type { Prisma, PrismaClient, Role } from "@prisma/client";
import { compareRanked, isValidRank, rankAtIndex } from "@opentrolley/sync";
import type { FastifyRequest } from "fastify";
import { z } from "zod";

import { AppError, errors } from "../../errors.js";

export type Tx = Prisma.TransactionClient;
export type Db = PrismaClient | Tx;

/** The authenticated caller, resolved to its household. */
export type Actor = {
  householdId: string;
  userId: string;
  name: string;
  role: Role;
};

export function actorOf(request: FastifyRequest): Actor {
  const auth = request.auth!;
  const membership = auth.membership!;
  return {
    householdId: membership.householdId,
    userId: auth.user.id,
    name: auth.user.displayName,
    role: membership.role,
  };
}

/**
 * Runs `fn` in a transaction that first takes the household's sequence row
 * lock. Every mutation therefore serializes per household (taking the lock
 * first also rules out lock-order deadlocks) and `serverSeq` order equals
 * commit order, which is what `changes since seq` needs.
 */
export async function mutate<T>(
  prisma: PrismaClient,
  householdId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`INSERT INTO household_seq ("householdId", "lastSeq") VALUES (${householdId}::uuid, 0) ON CONFLICT ("householdId") DO NOTHING`;
      await tx.$queryRaw`SELECT "lastSeq" FROM household_seq WHERE "householdId" = ${householdId}::uuid FOR UPDATE`;
      return fn(tx);
    },
    { timeout: 20_000 },
  );
}

/** Allocates the next household-wide server sequence number. */
export async function nextSeq(tx: Tx, householdId: string): Promise<bigint> {
  const rows = await tx.$queryRaw<{ lastSeq: bigint }[]>`
    INSERT INTO household_seq ("householdId", "lastSeq") VALUES (${householdId}::uuid, 1)
    ON CONFLICT ("householdId") DO UPDATE SET "lastSeq" = household_seq."lastSeq" + 1
    RETURNING "lastSeq"`;
  return rows[0]!.lastSeq;
}

export type ActivityInput = {
  action: string;
  targetType: "list" | "item" | "category";
  targetId: string;
  listId?: string | null;
  /** Safe metadata only: never notes. */
  summary?: Record<string, unknown>;
};

export async function recordActivity(
  tx: Tx,
  actor: Actor,
  input: ActivityInput,
): Promise<void> {
  await tx.activityEvent.create({
    data: {
      householdId: actor.householdId,
      serverSeq: await nextSeq(tx, actor.householdId),
      actorId: actor.userId,
      actorName: actor.name,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      listId: input.listId ?? null,
      summary: (input.summary ?? {}) as Prisma.InputJsonObject,
    },
  });
}

export const seqString = (seq: bigint): string => seq.toString();

// --- input helpers -------------------------------------------------------

export const uuidSchema = z.string().uuid();
export const idParams = z.object({ id: uuidSchema });

/** Where to put an entity among its siblings. Default: the end. */
export const placementSchema = z
  .object({
    rank: z.string().refine(isValidRank, "Not a valid rank.").optional(),
    beforeId: uuidSchema.optional(),
    afterId: uuidSchema.optional(),
  })
  .refine(
    (p) =>
      [p.rank, p.beforeId, p.afterId].filter((v) => v !== undefined).length <=
      1,
    "Give at most one of rank, beforeId and afterId.",
  );
export type Placement = z.infer<typeof placementSchema>;

/**
 * Computes the rank for a placement. `siblings` must exclude the entity being
 * placed. Only one new rank is produced; siblings are never rewritten. When
 * the neighbours already tie, the entity lands after the tied group.
 */
export function resolveRank(
  siblings: readonly { id: string; rank: string }[],
  placement: Placement,
): string {
  if (placement.rank !== undefined) return placement.rank;
  const sorted = [...siblings].sort(compareRanked);
  const ref = placement.beforeId ?? placement.afterId;
  if (ref === undefined) return rankAtIndex(sorted, sorted.length);
  const index = sorted.findIndex((s) => s.id === ref);
  if (index < 0) {
    throw new AppError(
      400,
      "invalid_reference",
      "The referenced sibling does not exist.",
      { field: placement.beforeId ? "beforeId" : "afterId" },
    );
  }
  return rankAtIndex(sorted, placement.beforeId ? index : index + 1);
}

export function invalidReference(field: string, message: string): AppError {
  return new AppError(400, "invalid_reference", message, { field });
}

export function versionConflict(current: number): AppError {
  return new AppError(
    409,
    "version_conflict",
    "The entity was changed by someone else.",
    { currentVersion: current },
  );
}

export function checkVersion(
  expected: number | undefined,
  current: number,
): void {
  if (expected !== undefined && expected !== current)
    throw versionConflict(current);
}

export function idExists(): AppError {
  return errors.conflict("id_exists", "An entity with this id already exists.");
}
