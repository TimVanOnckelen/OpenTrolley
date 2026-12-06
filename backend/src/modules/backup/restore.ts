import { Prisma, type PrismaClient } from "@prisma/client";

import type { Config } from "../../config.js";
import { errors } from "../../errors.js";
import { hashPassword, validatePassword } from "../auth/password.js";
import { findSetting } from "../settings/registry.js";
import { decryptBackup, isEncryptedEnvelope } from "./crypto.js";
import { exportableSettingKeys, latestMigrationName } from "./export.js";
import {
  backupError,
  verifyBackup,
  type BackupData,
  type BackupMeta,
  type Upgrader,
} from "./format.js";

const CHUNK = 2000;

export type RestoreOptions = {
  passphrase?: string | undefined;
  /** Password for the restored owner (restored accounts otherwise have none). */
  ownerPassword?: string | undefined;
  /** Re-create OIDC subject mappings contained in the backup (explicit opt-in). */
  restoreOidcLinks?: boolean | undefined;
  /** Validate and summarize without writing. */
  dryRun?: boolean | undefined;
  /** Test seam for the format upgrade chain. */
  upgraders?: Record<number, Upgrader> | undefined;
  targetFormatVersion?: number | undefined;
};

export type RestoreSummary = {
  dryRun: boolean;
  backup: {
    formatVersion: number;
    appVersion: string;
    schemaMigration: string;
    catalogVersion: string;
    createdAt: string;
    includesOidcLinks: boolean;
  };
  household: { id: string; name: string };
  counts: Record<string, number>;
  warnings: string[];
};

const chunks = <T>(rows: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += CHUNK)
    out.push(rows.slice(i, i + CHUNK));
  return out;
};
const d = (value: string): Date => new Date(value);
const dn = (value: string | null): Date | null =>
  value ? new Date(value) : null;
const json = (value: unknown): Prisma.InputJsonValue =>
  (value ?? {}) as Prisma.InputJsonValue;

function ensure(condition: boolean, message: string): void {
  if (!condition) throw backupError("backup_invalid", message);
}

/** Cross-record consistency checks that zod cannot express. Never echo values. */
function checkConsistency(data: BackupData): void {
  const unique = (values: string[], what: string) =>
    ensure(new Set(values).size === values.length, `Duplicate ${what}.`);
  unique(
    data.users.map((u) => u.id),
    "user ids",
  );
  unique(
    data.users.map((u) => u.email.trim().toLowerCase()),
    "user emails",
  );
  unique(
    data.lists.map((l) => l.id),
    "list ids",
  );
  unique(
    data.items.map((i) => i.id),
    "item ids",
  );
  unique(
    data.categories.map((c) => c.id),
    "category ids",
  );
  unique(
    data.categories.flatMap((c) => (c.catalogKey ? [c.catalogKey] : [])),
    "category catalog keys",
  );
  unique(
    data.favorites.map((f) => f.id),
    "favorite ids",
  );
  unique(
    data.favorites.map((f) => `${f.userId}|${f.key}`),
    "favorites",
  );
  unique(
    data.recents.map((r) => r.key),
    "recent keys",
  );
  unique(
    data.recents.map((r) => r.id),
    "recent ids",
  );
  unique(
    data.activity.map((a) => a.id),
    "activity ids",
  );
  unique(
    data.externalIdentities.map((e) => e.id),
    "external identity ids",
  );
  unique(
    data.notificationPreferences.map((p) => p.userId),
    "notification preferences",
  );
  unique(
    data.settings.map((s) => s.key),
    "settings",
  );
  unique(
    data.activity.map((a) => a.serverSeq),
    "activity sequence numbers",
  );
  unique(
    data.listCategoryOrders.map((o) => `${o.listId}|${o.categoryId}`),
    "list category orders",
  );
  unique(
    data.externalIdentities.map((e) => `${e.issuer}|${e.subject}`),
    "external identities",
  );
  ensure(
    data.users.filter((u) => u.role === "owner").length === 1,
    "A backup must contain exactly one owner.",
  );
  const userIds = new Set(data.users.map((u) => u.id));
  const listIds = new Set(data.lists.map((l) => l.id));
  const categoryIds = new Set(data.categories.map((c) => c.id));
  ensure(
    data.items.every((i) => listIds.has(i.listId)),
    "An item references an unknown list.",
  );
  ensure(
    data.listCategoryOrders.every(
      (o) => listIds.has(o.listId) && categoryIds.has(o.categoryId),
    ),
    "A list category order references an unknown list or category.",
  );
  ensure(
    data.externalIdentities.every((e) => userIds.has(e.userId)),
    "An external identity references an unknown user.",
  );
  ensure(
    data.favorites.every((f) => userIds.has(f.userId)),
    "A favorite references an unknown user.",
  );
  ensure(
    data.notificationPreferences.every((p) => userIds.has(p.userId)),
    "A notification preference references an unknown user.",
  );
}

/** Opens (decrypts if needed), verifies and upgrades a parsed backup file. */
export async function openBackup(
  raw: unknown,
  options: Pick<
    RestoreOptions,
    "passphrase" | "upgraders" | "targetFormatVersion"
  > = {},
): Promise<{ meta: BackupMeta; data: BackupData }> {
  let document = raw;
  if (isEncryptedEnvelope(raw)) {
    if (!options.passphrase) {
      throw backupError(
        "backup_encrypted",
        "This backup is encrypted; a passphrase is required.",
      );
    }
    const plain = await decryptBackup(raw, options.passphrase);
    try {
      document = JSON.parse(plain);
    } catch {
      throw backupError("backup_invalid", "The decrypted backup is not JSON.");
    }
  }
  const verified = verifyBackup(
    document,
    options.upgraders,
    options.targetFormatVersion,
  );
  checkConsistency(verified.data);
  return verified;
}

async function isFresh(
  db: Pick<PrismaClient, "serverState" | "user" | "household">,
): Promise<boolean> {
  const [state, users, households] = await Promise.all([
    db.serverState.count(),
    db.user.count(),
    db.household.count(),
  ]);
  return state === 0 && users === 0 && households === 0;
}

const notFresh = () =>
  errors.conflict(
    "restore_requires_fresh_server",
    "A backup can only be restored onto a fresh server that has not been set up yet.",
  );

/**
 * Restores a backup onto a fresh server inside a single transaction. Local
 * accounts are restored WITHOUT passwords (SPEC DATA-05) except the owner,
 * whose password is set from `ownerPassword`; sessions, push registrations,
 * invitations and recovery grants are never restored. The household sequence
 * is advanced and the purge horizon raised to it so every previously issued
 * sync cursor gets `resync_required`.
 */
export async function restoreBackup(
  prisma: PrismaClient,
  config: Pick<Config, "localLoginEnabled" | "oidc">,
  raw: unknown,
  options: RestoreOptions = {},
): Promise<RestoreSummary> {
  const { meta, data } = await openBackup(raw, options);
  const warnings: string[] = [];

  const applied = await latestMigrationName(prisma);
  if (meta.schemaMigration > applied && applied !== "unknown") {
    throw backupError(
      "backup_schema_newer",
      "This backup was made by a newer OpenTrolley version than this server. Update the server and try again.",
    );
  }

  const owner = data.users.find((u) => u.role === "owner")!;
  const restoreOidc = options.restoreOidcLinks === true;
  const oidcLinks = restoreOidc ? data.externalIdentities : [];
  if (data.externalIdentities.length > 0 && !restoreOidc) {
    warnings.push(
      "OIDC identity links in the backup were not restored; link identities again after signing in.",
    );
  }
  const ownerHasOidc =
    config.oidc !== undefined &&
    oidcLinks.some((link) => link.userId === owner.id);
  if (!options.ownerPassword && !ownerHasOidc) {
    throw errors.validation(
      "An owner password is required to restore a backup (restored accounts have no passwords).",
    );
  }
  if (options.ownerPassword) {
    const issues = validatePassword(options.ownerPassword, {
      email: owner.email,
      displayName: owner.displayName,
    });
    if (issues.length > 0) {
      throw errors.validation("Password does not meet the policy.", {
        password: issues,
      });
    }
  }
  const others = data.users.length - 1;
  if (others > 0) {
    warnings.push(
      `${others} other account(s) were restored without a password; issue a recovery link for each from the admin area.`,
    );
  }
  warnings.push(
    "Sessions, push registrations and invitations are not part of a backup; every device must sign in again and re-enable push.",
  );

  const settings = data.settings.filter((row) => {
    const def = findSetting(row.key);
    const n = Number(row.value);
    if (
      !def ||
      def.secret ||
      def.envOnly ||
      !exportableSettingKeys.has(row.key) ||
      (def.type === "int" &&
        (!/^\d{1,9}$/.test(row.value) ||
          (def.min !== undefined && n < def.min) ||
          (def.max !== undefined && n > def.max)))
    ) {
      warnings.push(`Setting "${row.key}" was skipped.`);
      return false;
    }
    return true;
  });

  const summary: RestoreSummary = {
    dryRun: options.dryRun === true,
    backup: {
      formatVersion: meta.formatVersion,
      appVersion: meta.appVersion,
      schemaMigration: meta.schemaMigration,
      catalogVersion: meta.catalogVersion,
      createdAt: meta.createdAt,
      includesOidcLinks: meta.includesOidcLinks,
    },
    household: { id: data.household.id, name: data.household.name },
    counts: {
      users: data.users.length,
      externalIdentities: oidcLinks.length,
      categories: data.categories.length,
      lists: data.lists.length,
      listCategoryOrders: data.listCategoryOrders.length,
      items: data.items.length,
      favorites: data.favorites.length,
      recents: data.recents.length,
      activity: data.activity.length,
      notificationPreferences: data.notificationPreferences.length,
      settings: settings.length,
    },
    warnings,
  };

  if (!(await isFresh(prisma))) throw notFresh();
  if (options.dryRun) return summary;

  const ownerHash = options.ownerPassword
    ? await hashPassword(options.ownerPassword)
    : null;

  const maxSeq = [
    BigInt(data.sync.lastSeq),
    BigInt(data.sync.purgedThroughSeq),
    ...data.lists.map((r) => BigInt(r.serverSeq)),
    ...data.items.map((r) => BigInt(r.serverSeq)),
    ...data.categories.map((r) => BigInt(r.serverSeq)),
    ...data.listCategoryOrders.map((r) => BigInt(r.serverSeq)),
    ...data.activity.map((r) => BigInt(r.serverSeq)),
  ].reduce((a, b) => (b > a ? b : a), 0n);
  // One step beyond everything ever issued; the horizon equals it so no old
  // cursor (all <= maxSeq) can be resumed (SYNC-13 resync_required).
  const newSeq = maxSeq + 1n;

  try {
    await prisma.$transaction(
      async (tx) => {
        if (!(await isFresh(tx))) throw notFresh();
        await tx.serverState.create({ data: { id: 1 } });
        await tx.household.create({
          data: {
            id: data.household.id,
            name: data.household.name,
            createdAt: d(data.household.createdAt),
            updatedAt: d(data.household.updatedAt),
          },
        });
        await tx.user.createMany({
          data: data.users.map((u) => ({
            id: u.id,
            email: u.email.trim().toLowerCase(),
            displayName: u.displayName,
            passwordHash: u.id === owner.id ? ownerHash : null,
            disabledAt: dn(u.disabledAt),
            createdAt: d(u.createdAt),
            updatedAt: d(u.updatedAt),
          })),
        });
        await tx.membership.createMany({
          data: data.users.map((u) => ({
            householdId: data.household.id,
            userId: u.id,
            role: u.role,
            createdAt: d(u.createdAt),
            updatedAt: d(u.updatedAt),
          })),
        });
        for (const part of chunks(oidcLinks)) {
          await tx.externalIdentity.createMany({
            data: part.map((e) => ({
              id: e.id,
              userId: e.userId,
              issuer: e.issuer,
              subject: e.subject,
              email: e.email,
              createdAt: d(e.createdAt),
            })),
          });
        }
        const householdId = data.household.id;
        for (const part of chunks(data.categories)) {
          await tx.category.createMany({
            data: part.map((c) => ({
              id: c.id,
              householdId,
              catalogKey: c.catalogKey,
              label: c.label,
              iconKey: c.iconKey,
              hidden: c.hidden,
              rank: c.rank,
              deletedAt: dn(c.deletedAt),
              createdAt: d(c.createdAt),
              updatedAt: d(c.updatedAt),
              version: c.version,
              serverSeq: BigInt(c.serverSeq),
            })),
          });
        }
        for (const part of chunks(data.lists)) {
          await tx.shoppingList.createMany({
            data: part.map((l) => ({
              id: l.id,
              householdId,
              name: l.name,
              rank: l.rank,
              archivedAt: dn(l.archivedAt),
              deletedAt: dn(l.deletedAt),
              createdBy: l.createdBy,
              createdAt: d(l.createdAt),
              updatedAt: d(l.updatedAt),
              version: l.version,
              serverSeq: BigInt(l.serverSeq),
              fieldMeta: json(l.fieldMeta),
            })),
          });
        }
        for (const part of chunks(data.listCategoryOrders)) {
          await tx.listCategoryOrder.createMany({
            data: part.map((o) => ({
              listId: o.listId,
              categoryId: o.categoryId,
              householdId,
              rank: o.rank,
              version: o.version,
              serverSeq: BigInt(o.serverSeq),
              deletedAt: dn(o.deletedAt),
              updatedAt: d(o.updatedAt),
            })),
          });
        }
        for (const part of chunks(data.items)) {
          await tx.shoppingItem.createMany({
            data: part.map((i) => ({
              id: i.id,
              householdId,
              listId: i.listId,
              name: i.name,
              catalogId: i.catalogId,
              originalText: i.originalText,
              iconKey: i.iconKey,
              quantity: i.quantity,
              unit: i.unit,
              note: i.note,
              categoryId: i.categoryId,
              rank: i.rank,
              checkedAt: dn(i.checkedAt),
              checkedBy: i.checkedBy,
              checkedByName: i.checkedByName,
              createdBy: i.createdBy,
              createdByName: i.createdByName,
              createdAt: d(i.createdAt),
              updatedAt: d(i.updatedAt),
              deletedAt: dn(i.deletedAt),
              version: i.version,
              serverSeq: BigInt(i.serverSeq),
              fieldMeta: json(i.fieldMeta),
            })),
          });
        }
        for (const part of chunks(data.favorites)) {
          await tx.favorite.createMany({
            data: part.map((f) => ({
              id: f.id,
              householdId,
              userId: f.userId,
              key: f.key,
              catalogId: f.catalogId,
              name: f.name,
              unit: f.unit,
              categoryId: f.categoryId,
              iconKey: f.iconKey,
              createdAt: d(f.createdAt),
            })),
          });
        }
        for (const part of chunks(data.recents)) {
          await tx.recentItem.createMany({
            data: part.map((r) => ({
              id: r.id,
              householdId,
              key: r.key,
              catalogId: r.catalogId,
              name: r.name,
              unit: r.unit,
              categoryId: r.categoryId,
              iconKey: r.iconKey,
              useCount: r.useCount,
              lastUsedAt: d(r.lastUsedAt),
            })),
          });
        }
        for (const part of chunks(data.activity)) {
          await tx.activityEvent.createMany({
            data: part.map((a) => ({
              id: a.id,
              householdId,
              serverSeq: BigInt(a.serverSeq),
              actorId: a.actorId,
              actorName: a.actorName,
              action: a.action,
              targetType: a.targetType,
              targetId: a.targetId,
              listId: a.listId,
              summary: json(a.summary),
              createdAt: d(a.createdAt),
            })),
          });
        }
        await tx.notificationPreference.createMany({
          data: data.notificationPreferences.map((p) => ({
            userId: p.userId,
            enabled: p.enabled,
            events: json(p.events),
            includeNames: p.includeNames,
            updatedAt: d(p.updatedAt),
          })),
        });
        await tx.setting.createMany({
          data: settings.map((s) => ({ key: s.key, value: s.value })),
        });
        await tx.householdSeq.create({
          data: {
            householdId,
            lastSeq: newSeq,
            purgedThroughSeq: newSeq,
          },
        });
        // Notifications must not replay history that happened before the backup.
        await tx.notificationCursor.create({
          data: { householdId, lastSeq: newSeq },
        });
      },
      { timeout: 10 * 60_000, maxWait: 15_000 },
    );
  } catch (error) {
    // A unique violation only means "not fresh" when something really claimed
    // the server (the setup / restore race); otherwise it is a data problem.
    if (
      (error as { code?: string }).code === "P2002" &&
      !(await isFresh(prisma))
    ) {
      throw notFresh();
    }
    throw error;
  }
  return summary;
}
