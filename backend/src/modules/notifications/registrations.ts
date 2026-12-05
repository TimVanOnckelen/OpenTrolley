import type { Prisma } from "@prisma/client";

type Db = Pick<
  Prisma.TransactionClient,
  "webPushSubscription" | "expoPushRegistration"
>;

/**
 * AUTH-10: drops every push registration of a user or of one session.
 * `exceptSessionId` keeps the registrations of the caller's own session
 * (password change revokes all *other* sessions).
 */
export async function removePushRegistrations(
  db: Db,
  where: { userId: string; exceptSessionId?: string } | { sessionId: string },
): Promise<void> {
  const filter =
    "sessionId" in where
      ? where
      : {
          userId: where.userId,
          ...(where.exceptSessionId
            ? { sessionId: { not: where.exceptSessionId } }
            : {}),
        };
  await db.webPushSubscription.deleteMany({ where: filter });
  await db.expoPushRegistration.deleteMany({ where: filter });
}
