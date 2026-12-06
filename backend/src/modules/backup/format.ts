import { createHash } from "node:crypto";

import { z } from "zod";

import { AppError } from "../../errors.js";

/**
 * OpenTrolley backup format (SPEC 5.11, website/developers/backup-format.md).
 *
 * A backup is one JSON document: `{ ...meta, checksum, data }`. The checksum is
 * the SHA-256 of the canonical JSON (sorted keys, no whitespace) of
 * `{ meta, data }`, so any edit to the data or the metadata is detected.
 * Dates are ISO-8601 strings, sequence numbers and decimals are strings.
 */
export const BACKUP_FORMAT = "opentrolley-backup";
export const ENCRYPTED_FORMAT = "opentrolley-backup-encrypted";
/** Current backup format version. Bump when `data` changes shape and add an upgrader. */
export const CURRENT_FORMAT_VERSION = 1;

export type BackupMeta = {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  appVersion: string;
  /** Name of the newest applied Prisma migration of the exporting server. */
  schemaMigration: string;
  catalogVersion: string;
  createdAt: string;
  /** Whether OIDC subject mappings were included (explicit, warned export option). */
  includesOidcLinks: boolean;
};

export type BackupChecksum = { algorithm: "sha256"; value: string };

export type BackupDocument = {
  meta: BackupMeta;
  checksum: BackupChecksum;
  data: unknown;
};

export const backupError = (
  code: string,
  message: string,
  details?: unknown,
  status = 422,
): AppError => new AppError(status, code, message, details);

/** Deterministic JSON: object keys sorted, no whitespace. */
export const MAX_JSON_DEPTH = 32;

export function canonicalJson(value: unknown, depth = 0): string {
  if (depth > MAX_JSON_DEPTH) {
    throw backupError("backup_invalid", "The backup is nested too deeply.");
  }
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry, depth + 1)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of Object.keys(record).sort()) {
    if (record[key] === undefined) continue;
    parts.push(
      `${JSON.stringify(key)}:${canonicalJson(record[key], depth + 1)}`,
    );
  }
  return `{${parts.join(",")}}`;
}

export function computeChecksum(meta: BackupMeta, data: unknown): string {
  return createHash("sha256")
    .update(canonicalJson({ meta, data }))
    .digest("hex");
}

// --- data schemas -----------------------------------------------------------

const id = z.guid();
const nullableId = id.nullable();
const date = z.iso.datetime({ offset: true });
const nullableDate = date.nullable();
const seq = z.string().regex(/^\d{1,18}$/);
const text = (max = 2000) => z.string().max(max);
const jsonObject = z.record(z.string().max(200), z.unknown());

const userRecord = z.object({
  id,
  email: text(254),
  displayName: text(200),
  role: z.enum(["owner", "admin", "editor", "viewer"]),
  disabledAt: nullableDate,
  createdAt: date,
  updatedAt: date,
});

const externalIdentityRecord = z.object({
  id,
  userId: id,
  issuer: text(),
  subject: text(),
  email: text(254).nullable(),
  createdAt: date,
});

const categoryRecord = z.object({
  id,
  catalogKey: text(200).nullable(),
  label: text(200).nullable(),
  iconKey: text(200),
  hidden: z.boolean(),
  rank: text(200),
  deletedAt: nullableDate,
  createdAt: date,
  updatedAt: date,
  version: z.number().int().min(1),
  serverSeq: seq,
});

const listRecord = z.object({
  id,
  name: text(500),
  rank: text(200),
  archivedAt: nullableDate,
  deletedAt: nullableDate,
  createdBy: nullableId,
  createdAt: date,
  updatedAt: date,
  version: z.number().int().min(1),
  serverSeq: seq,
  fieldMeta: jsonObject,
});

const listCategoryOrderRecord = z.object({
  listId: id,
  categoryId: id,
  rank: text(200),
  version: z.number().int().min(1),
  serverSeq: seq,
  deletedAt: nullableDate,
  updatedAt: date,
});

const itemRecord = z.object({
  id,
  listId: id,
  name: text(500),
  catalogId: text(200).nullable(),
  originalText: text(1000).nullable(),
  iconKey: text(200).nullable(),
  quantity: z
    .string()
    .regex(/^-?\d{1,12}(\.\d{1,6})?$/)
    .nullable(),
  unit: text(100).nullable(),
  note: text(5000).nullable(),
  categoryId: nullableId,
  rank: text(200),
  checkedAt: nullableDate,
  checkedBy: nullableId,
  checkedByName: text(200).nullable(),
  createdBy: nullableId,
  createdByName: text(200).nullable(),
  createdAt: date,
  updatedAt: date,
  deletedAt: nullableDate,
  version: z.number().int().min(1),
  serverSeq: seq,
  fieldMeta: jsonObject,
});

const favoriteRecord = z.object({
  id,
  userId: id,
  key: text(500),
  catalogId: text(200).nullable(),
  name: text(500),
  unit: text(100).nullable(),
  categoryId: nullableId,
  iconKey: text(200).nullable(),
  createdAt: date,
});

const recentRecord = z.object({
  id,
  key: text(500),
  catalogId: text(200).nullable(),
  name: text(500),
  unit: text(100).nullable(),
  categoryId: nullableId,
  iconKey: text(200).nullable(),
  useCount: z.number().int().min(0),
  lastUsedAt: date,
});

const activityRecord = z.object({
  id,
  serverSeq: seq,
  actorId: nullableId,
  actorName: text(200),
  action: text(100),
  targetType: text(100),
  targetId: id,
  listId: nullableId,
  summary: z.unknown(),
  createdAt: date,
});

const notificationPreferenceRecord = z.object({
  userId: id,
  enabled: z.boolean(),
  events: jsonObject,
  includeNames: z.boolean(),
  updatedAt: date,
});

export const backupDataSchema = z.object({
  household: z.object({
    id,
    name: text(200),
    createdAt: date,
    updatedAt: date,
  }),
  users: z.array(userRecord),
  externalIdentities: z.array(externalIdentityRecord),
  categories: z.array(categoryRecord),
  lists: z.array(listRecord),
  listCategoryOrders: z.array(listCategoryOrderRecord),
  items: z.array(itemRecord),
  favorites: z.array(favoriteRecord),
  recents: z.array(recentRecord),
  activity: z.array(activityRecord),
  notificationPreferences: z.array(notificationPreferenceRecord),
  settings: z.array(z.object({ key: text(200), value: text(4096) })),
  sync: z.object({ lastSeq: seq, purgedThroughSeq: seq }),
});

export type BackupData = z.infer<typeof backupDataSchema>;

export const backupMetaSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  formatVersion: z.number().int().min(0),
  appVersion: text(100),
  schemaMigration: text(200),
  catalogVersion: text(100),
  createdAt: date,
  includesOidcLinks: z.boolean(),
});

// --- upgrade chain ----------------------------------------------------------

/** Converts `data` of format version N to N + 1. Pure; never touches the network. */
export type Upgrader = (data: unknown) => unknown;

/** Registered upgraders keyed by the version they upgrade FROM. */
export const upgraders: Record<number, Upgrader> = {};

export function upgradeData(
  data: unknown,
  fromVersion: number,
  steps: Record<number, Upgrader> = upgraders,
  target = CURRENT_FORMAT_VERSION,
): unknown {
  let current = data;
  for (let version = fromVersion; version < target; version++) {
    const step = steps[version];
    if (!step) {
      throw backupError(
        "backup_version_unsupported",
        `No upgrade path from backup format version ${version}.`,
      );
    }
    current = step(current);
  }
  return current;
}

// --- parsing / verification -------------------------------------------------

export type VerifiedBackup = {
  meta: BackupMeta;
  data: BackupData;
};

const issuesOf = (error: z.ZodError) =>
  error.issues.slice(0, 20).map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));

/**
 * Validates an already JSON-parsed backup document: shape, format version
 * (unknown/future versions are refused), checksum, then upgrades and validates
 * the data. Error details never echo backup values.
 */
export function verifyBackup(
  raw: unknown,
  steps: Record<number, Upgrader> = upgraders,
  target = CURRENT_FORMAT_VERSION,
): VerifiedBackup {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw backupError("backup_invalid", "This is not an OpenTrolley backup.");
  }
  const doc = raw as Record<string, unknown>;
  if (doc.format === ENCRYPTED_FORMAT) {
    throw backupError(
      "backup_encrypted",
      "This backup is encrypted; a passphrase is required.",
    );
  }
  const { checksum, data, ...metaRaw } = doc;
  const meta = backupMetaSchema.safeParse(metaRaw);
  if (!meta.success) {
    throw backupError(
      "backup_invalid",
      "The backup header is invalid.",
      issuesOf(meta.error),
    );
  }
  if (meta.data.formatVersion > target) {
    throw backupError(
      "backup_version_unsupported",
      `This backup uses format version ${meta.data.formatVersion}, which is newer than this server supports (${target}). Update OpenTrolley and try again.`,
    );
  }
  const sum = z
    .object({ algorithm: z.literal("sha256"), value: z.string() })
    .safeParse(checksum);
  if (!sum.success || data === undefined) {
    throw backupError("backup_invalid", "The backup is missing its checksum.");
  }
  if (sum.data.value !== computeChecksum(meta.data, data)) {
    throw backupError(
      "backup_checksum_mismatch",
      "The backup is corrupted or has been modified (checksum mismatch).",
    );
  }
  const upgraded = upgradeData(data, meta.data.formatVersion, steps, target);
  const parsed = backupDataSchema.safeParse(upgraded);
  if (!parsed.success) {
    throw backupError(
      "backup_invalid",
      "The backup data is invalid.",
      issuesOf(parsed.error),
    );
  }
  return { meta: meta.data, data: parsed.data };
}
