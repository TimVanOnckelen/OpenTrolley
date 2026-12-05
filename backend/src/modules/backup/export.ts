import { CATALOG_VERSION } from "@opentrolley/catalog";
import type { PrismaClient } from "@prisma/client";

import { serverVersion } from "../../version.js";
import { settingDefs } from "../settings/registry.js";
import { encryptBackup } from "./crypto.js";
import {
  BACKUP_FORMAT,
  CURRENT_FORMAT_VERSION,
  canonicalJson,
  computeChecksum,
  type BackupData,
  type BackupMeta,
} from "./format.js";

const iso = (date: Date): string => date.toISOString();
const isoOrNull = (date: Date | null): string | null =>
  date ? date.toISOString() : null;

/** Settings that are safe and meaningful to carry over (non-secret, retention). */
export const exportableSettingKeys: ReadonlySet<string> = new Set(
  settingDefs
    .filter((def) => !def.secret && !def.envOnly && def.group === "retention")
    .map((def) => def.key),
);

export async function latestMigrationName(
  prisma: Pick<PrismaClient, "$queryRaw">,
): Promise<string> {
  const rows = await prisma.$queryRaw<{ migration_name: string }[]>`
    SELECT migration_name FROM _prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
    ORDER BY migration_name DESC LIMIT 1`;
  return rows[0]?.migration_name ?? "unknown";
}

export type ExportOptions = {
  /** Include OIDC subject mappings (explicit, warned option; DATA-03). */
  includeOidcLinks?: boolean;
  now?: Date;
};

/**
 * Reads the whole household into the backup data shape. Runs in one
 * repeatable-read transaction so the snapshot is internally consistent.
 * Excludes: password hashes, sessions, invitation/recovery tokens, OIDC login
 * state, push subscriptions/tokens/tickets, deliveries, secret settings,
 * sync idempotency records and job history (SPEC DATA-02).
 */
export async function collectBackup(
  prisma: PrismaClient,
  options: ExportOptions = {},
): Promise<{ meta: BackupMeta; data: BackupData }> {
  const includeOidc = options.includeOidcLinks === true;
  const { data, schemaMigration } = await prisma.$transaction(
    async (tx) => {
      const household = await tx.household.findFirst({
        orderBy: { createdAt: "asc" },
      });
      if (!household) throw new Error("No household to export.");
      const householdId = household.id;
      const memberships = await tx.membership.findMany({
        where: { householdId },
        include: { user: true },
        orderBy: { userId: "asc" },
      });
      const userIds = memberships.map((m) => m.userId);
      const [
        identities,
        categories,
        lists,
        orders,
        items,
        favorites,
        recents,
        activity,
        preferences,
        settings,
        seq,
        migration,
      ] = await Promise.all([
        includeOidc
          ? tx.externalIdentity.findMany({
              where: { userId: { in: userIds } },
              orderBy: { id: "asc" },
            })
          : Promise.resolve([]),
        tx.category.findMany({
          where: { householdId },
          orderBy: { id: "asc" },
        }),
        tx.shoppingList.findMany({
          where: { householdId },
          orderBy: { id: "asc" },
        }),
        tx.listCategoryOrder.findMany({
          where: { householdId },
          orderBy: [{ listId: "asc" }, { categoryId: "asc" }],
        }),
        tx.shoppingItem.findMany({
          where: { householdId },
          orderBy: { id: "asc" },
        }),
        tx.favorite.findMany({
          where: { householdId },
          orderBy: { id: "asc" },
        }),
        tx.recentItem.findMany({
          where: { householdId },
          orderBy: { id: "asc" },
        }),
        tx.activityEvent.findMany({
          where: { householdId },
          orderBy: { serverSeq: "asc" },
        }),
        tx.notificationPreference.findMany({
          where: { userId: { in: userIds } },
          orderBy: { userId: "asc" },
        }),
        tx.setting.findMany({
          where: { key: { in: [...exportableSettingKeys] } },
          orderBy: { key: "asc" },
        }),
        tx.householdSeq.findUnique({ where: { householdId } }),
        latestMigrationName(tx),
      ]);

      const data: BackupData = {
        household: {
          id: household.id,
          name: household.name,
          createdAt: iso(household.createdAt),
          updatedAt: iso(household.updatedAt),
        },
        users: memberships.map((m) => ({
          id: m.user.id,
          email: m.user.email,
          displayName: m.user.displayName,
          role: m.role,
          disabledAt: isoOrNull(m.user.disabledAt),
          createdAt: iso(m.user.createdAt),
          updatedAt: iso(m.user.updatedAt),
        })),
        externalIdentities: identities.map((e) => ({
          id: e.id,
          userId: e.userId,
          issuer: e.issuer,
          subject: e.subject,
          email: e.email,
          createdAt: iso(e.createdAt),
        })),
        categories: categories.map((c) => ({
          id: c.id,
          catalogKey: c.catalogKey,
          label: c.label,
          iconKey: c.iconKey,
          hidden: c.hidden,
          rank: c.rank,
          deletedAt: isoOrNull(c.deletedAt),
          createdAt: iso(c.createdAt),
          updatedAt: iso(c.updatedAt),
          version: c.version,
          serverSeq: c.serverSeq.toString(),
        })),
        lists: lists.map((l) => ({
          id: l.id,
          name: l.name,
          rank: l.rank,
          archivedAt: isoOrNull(l.archivedAt),
          deletedAt: isoOrNull(l.deletedAt),
          createdBy: l.createdBy,
          createdAt: iso(l.createdAt),
          updatedAt: iso(l.updatedAt),
          version: l.version,
          serverSeq: l.serverSeq.toString(),
          fieldMeta: (l.fieldMeta ?? {}) as Record<string, unknown>,
        })),
        listCategoryOrders: orders.map((o) => ({
          listId: o.listId,
          categoryId: o.categoryId,
          rank: o.rank,
          version: o.version,
          serverSeq: o.serverSeq.toString(),
          deletedAt: isoOrNull(o.deletedAt),
          updatedAt: iso(o.updatedAt),
        })),
        items: items.map((i) => ({
          id: i.id,
          listId: i.listId,
          name: i.name,
          catalogId: i.catalogId,
          originalText: i.originalText,
          iconKey: i.iconKey,
          quantity: i.quantity === null ? null : i.quantity.toFixed(),
          unit: i.unit,
          note: i.note,
          categoryId: i.categoryId,
          rank: i.rank,
          checkedAt: isoOrNull(i.checkedAt),
          checkedBy: i.checkedBy,
          checkedByName: i.checkedByName,
          createdBy: i.createdBy,
          createdByName: i.createdByName,
          createdAt: iso(i.createdAt),
          updatedAt: iso(i.updatedAt),
          deletedAt: isoOrNull(i.deletedAt),
          version: i.version,
          serverSeq: i.serverSeq.toString(),
          fieldMeta: (i.fieldMeta ?? {}) as Record<string, unknown>,
        })),
        favorites: favorites.map((f) => ({
          id: f.id,
          userId: f.userId,
          key: f.key,
          catalogId: f.catalogId,
          name: f.name,
          unit: f.unit,
          categoryId: f.categoryId,
          iconKey: f.iconKey,
          createdAt: iso(f.createdAt),
        })),
        recents: recents.map((r) => ({
          id: r.id,
          key: r.key,
          catalogId: r.catalogId,
          name: r.name,
          unit: r.unit,
          categoryId: r.categoryId,
          iconKey: r.iconKey,
          useCount: r.useCount,
          lastUsedAt: iso(r.lastUsedAt),
        })),
        activity: activity.map((a) => ({
          id: a.id,
          serverSeq: a.serverSeq.toString(),
          actorId: a.actorId,
          actorName: a.actorName,
          action: a.action,
          targetType: a.targetType,
          targetId: a.targetId,
          listId: a.listId,
          summary: a.summary,
          createdAt: iso(a.createdAt),
        })),
        notificationPreferences: preferences.map((p) => ({
          userId: p.userId,
          enabled: p.enabled,
          events: (p.events ?? {}) as Record<string, unknown>,
          includeNames: p.includeNames,
          updatedAt: iso(p.updatedAt),
        })),
        settings: settings.map((s) => ({ key: s.key, value: s.value })),
        sync: {
          lastSeq: (seq?.lastSeq ?? 0n).toString(),
          purgedThroughSeq: (seq?.purgedThroughSeq ?? 0n).toString(),
        },
      };
      return { data, schemaMigration: migration };
    },
    { isolationLevel: "RepeatableRead", timeout: 120_000 },
  );

  const meta: BackupMeta = {
    format: BACKUP_FORMAT,
    formatVersion: CURRENT_FORMAT_VERSION,
    appVersion: serverVersion,
    schemaMigration,
    catalogVersion: CATALOG_VERSION,
    createdAt: (options.now ?? new Date()).toISOString(),
    includesOidcLinks: includeOidc,
  };
  return { meta, data };
}

/** Serializes the backup document (readable, key order meta/checksum/data). */
export function serializeBackup(meta: BackupMeta, data: BackupData): string {
  const checksum = { algorithm: "sha256", value: computeChecksum(meta, data) };
  // Canonical key order inside `data` keeps the file diffable and stable.
  return JSON.stringify(
    { ...meta, checksum, data: JSON.parse(canonicalJson(data)) },
    null,
    1,
  );
}

export type BackupFile = {
  body: string;
  filename: string;
  encrypted: boolean;
};

export async function createBackupFile(
  prisma: PrismaClient,
  options: ExportOptions & { passphrase?: string | undefined } = {},
): Promise<BackupFile> {
  const { meta, data } = await collectBackup(prisma, options);
  const plain = serializeBackup(meta, data);
  const stamp = meta.createdAt.replace(/[:.]/g, "-");
  if (options.passphrase) {
    const envelope = await encryptBackup(plain, options.passphrase);
    return {
      body: JSON.stringify(envelope),
      filename: `opentrolley-backup-${stamp}.enc.json`,
      encrypted: true,
    };
  }
  return {
    body: plain,
    filename: `opentrolley-backup-${stamp}.json`,
    encrypted: false,
  };
}
