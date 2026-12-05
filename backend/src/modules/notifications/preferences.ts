import type { PrismaClient } from "@prisma/client";
import { z } from "zod";

import { eventTypes, type NotificationEventType } from "./payload.js";

export type Preferences = {
  enabled: boolean;
  includeNames: boolean;
  events: Record<NotificationEventType, boolean>;
};

export const preferencesInput = z
  .object({
    enabled: z.boolean().optional(),
    includeNames: z.boolean().optional(),
    events: z
      .object(
        Object.fromEntries(eventTypes.map((t) => [t, z.boolean().optional()])),
      )
      .strict()
      .optional(),
  })
  .strict();

export function resolvePreferences(
  row: { enabled: boolean; includeNames: boolean; events: unknown } | null,
): Preferences {
  const stored =
    row && row.events && typeof row.events === "object"
      ? (row.events as Record<string, unknown>)
      : {};
  return {
    enabled: row?.enabled ?? true,
    includeNames: row?.includeNames ?? false,
    events: Object.fromEntries(
      eventTypes.map((t) => [t, stored[t] !== false]),
    ) as Preferences["events"],
  };
}

export async function getPreferences(
  prisma: PrismaClient,
  userId: string,
): Promise<Preferences> {
  return resolvePreferences(
    await prisma.notificationPreference.findUnique({ where: { userId } }),
  );
}

export async function updatePreferences(
  prisma: PrismaClient,
  userId: string,
  input: z.infer<typeof preferencesInput>,
): Promise<Preferences> {
  const current = await getPreferences(prisma, userId);
  const next: Preferences = {
    enabled: input.enabled ?? current.enabled,
    includeNames: input.includeNames ?? current.includeNames,
    events: { ...current.events, ...(input.events as object) },
  };
  const row = await prisma.notificationPreference.upsert({
    where: { userId },
    create: { userId, ...next },
    update: next,
  });
  return resolvePreferences(row);
}
