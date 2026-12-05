import type { Prisma } from "@prisma/client";

type Db = Pick<
  Prisma.TransactionClient,
  "webPushSubscription" | "expoPushRegistration"
>;

/** AUTH-10: drops every push registration of a user or of one session. */
export async function removePushRegistrations(
  db: Db,
  where: { userId: string } | { sessionId: string },
): Promise<void> {
  await db.webPushSubscription.deleteMany({ where });
  await db.expoPushRegistration.deleteMany({ where });
}
