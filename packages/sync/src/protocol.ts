/**
 * Synchronization wire protocol shared by server and clients (SPEC 5.9, 7.5).
 * Validators are plain functions without a schema library so every client
 * (web, mobile, tests) can use them.
 */
import { isValidRank } from "./rank.js";

export const PROTOCOL_VERSION = 1;
export const MAX_PUSH_BATCH = 100;
export const MAX_PULL_LIMIT = 500;
export const DEFAULT_PULL_LIMIT = 200;

export type PushableEntity = "item" | "list";
export type SyncEntity = PushableEntity | "category" | "listCategoryOrder";

export const ITEM_OPS = [
  "create",
  "update",
  "move",
  "check",
  "uncheck",
  "delete",
  "restore",
] as const;
export const LIST_OPS = [
  "create",
  "rename",
  "move",
  "archive",
  "unarchive",
  "delete",
  "restore",
] as const;
export type ItemOp = (typeof ITEM_OPS)[number];
export type ListOp = (typeof LIST_OPS)[number];

export const OPS_BY_ENTITY: Record<PushableEntity, readonly string[]> = {
  item: ITEM_OPS,
  list: LIST_OPS,
};

/** One client change. `mutationId` is the idempotency key (SYNC-04). */
export type Mutation = {
  mutationId: string;
  deviceId: string;
  entity: PushableEntity;
  entityId: string;
  op: string;
  payload: Record<string, unknown>;
  /** Entity version the client last saw; enables concurrent-edit detection. */
  baseVersion?: number;
  /** Hybrid-logical-clock time in ms (see HybridClock). */
  clientTime: number;
};

export type PushRequest = { mutations: Mutation[] };

/** Canonical server representation of one entity. */
export type SyncChange = {
  entity: SyncEntity;
  id: string;
  serverSeq: string;
  deleted: boolean;
  /** Full entity state, including tombstoned entities. */
  data: Record<string, unknown>;
};

export type ConflictInfo = {
  /** Field group, e.g. "name", "quantity", "check". */
  group: string;
  resolution:
    "incoming_won" | "incoming_lost" | "max_quantity" | "tombstone_wins";
};

export type MutationStatus = "accepted" | "rejected" | "conflict_resolved";

export type MutationResult = {
  mutationId: string;
  status: MutationStatus;
  /** True when this result was replayed from the idempotency record. */
  duplicate?: boolean;
  code?: RejectCode;
  message?: string;
  /** A rejected mutation that may succeed if resent unchanged later. */
  retryable?: boolean;
  conflicts?: ConflictInfo[];
  /** Canonical entity after the mutation (also for rejections when known). */
  change?: SyncChange;
};

export type PushResponse = {
  results: MutationResult[];
  /** Household sequence head after processing (for pull). */
  cursor: string;
  serverTime: number;
};

export type PullResponse = {
  changes: SyncChange[];
  cursor: string;
  hasMore: boolean;
  serverTime: number;
};

export type SnapshotResponse = {
  cursor: string;
  serverTime: number;
  lists: SyncChange[];
  items: SyncChange[];
  categories: SyncChange[];
  listCategoryOrders: SyncChange[];
};

export const REJECT_CODES = [
  "validation_error",
  "insufficient_role",
  "unsupported_entity",
  "unsupported_op",
  "entity_not_found",
  "list_not_found",
  "invalid_reference",
  "id_exists",
  "limit_reached",
  "list_deleted",
  "equivalent_item_unit_mismatch",
  "mutation_id_reuse",
  "internal_error",
] as const;
export type RejectCode = (typeof REJECT_CODES)[number];

/**
 * Rejections that depend on state which a later mutation in the outbox may
 * create (create-after-update reordering). They are not recorded server-side,
 * so the same mutation can be resent unchanged.
 */
export const RETRYABLE_CODES: ReadonlySet<string> = new Set([
  "entity_not_found",
  "list_not_found",
  "invalid_reference",
  "internal_error",
]);

export const isRetryable = (code: string): boolean => RETRYABLE_CODES.has(code);

export const SYNC_ERROR_CODES = {
  /** HTTP 410: the cursor is older than retained history; fetch a snapshot. */
  resyncRequired: "resync_required",
  invalidCursor: "invalid_cursor",
} as const;

// --- cursors ---------------------------------------------------------------

/** Cursors are opaque to clients; today they are a decimal serverSeq. */
export function parseCursor(value: unknown): bigint | null {
  if (value === undefined || value === null || value === "") return 0n;
  if (typeof value !== "string" || !/^\d{1,18}$/.test(value)) return null;
  return BigInt(value);
}

// --- validation ------------------------------------------------------------

export type ValidationIssue = { path: string; message: string };
export type Validated<T> =
  { ok: true; value: T } | { ok: false; issues: ValidationIssue[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && UUID.test(v);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const NULLABLE_STRING = (v: unknown) => v === null || typeof v === "string";
const OPTIONAL_PLACEMENT = {
  rank: (v: unknown) => typeof v === "string" && isValidRank(v),
  beforeId: isUuid,
  afterId: isUuid,
};

/** Allowed payload keys (and their shallow type checks) per entity/op. */
const PAYLOADS: Record<string, Record<string, (v: unknown) => boolean>> = {
  "item.create": {
    listId: isUuid,
    name: (v) => typeof v === "string",
    catalogId: NULLABLE_STRING,
    originalText: NULLABLE_STRING,
    iconKey: NULLABLE_STRING,
    quantity: NULLABLE_STRING,
    unit: NULLABLE_STRING,
    note: NULLABLE_STRING,
    categoryId: (v) => v === null || isUuid(v),
    onDuplicate: (v) => v === "merge" || v === "duplicate",
    ...OPTIONAL_PLACEMENT,
  },
  "item.update": {
    name: (v) => typeof v === "string",
    catalogId: NULLABLE_STRING,
    iconKey: NULLABLE_STRING,
    quantity: NULLABLE_STRING,
    unit: NULLABLE_STRING,
    note: NULLABLE_STRING,
    categoryId: (v) => v === null || isUuid(v),
  },
  "item.move": OPTIONAL_PLACEMENT,
  "list.create": { name: (v) => typeof v === "string", ...OPTIONAL_PLACEMENT },
  "list.rename": { name: (v) => typeof v === "string" },
  "list.move": OPTIONAL_PLACEMENT,
};

/** Structural validation of an untrusted mutation envelope. */
export function validateMutation(input: unknown): Validated<Mutation> {
  const issues: ValidationIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });
  if (!isRecord(input))
    return { ok: false, issues: [{ path: "", message: "Must be an object." }] };

  if (!isUuid(input.mutationId)) add("mutationId", "Must be a UUID.");
  if (
    typeof input.deviceId !== "string" ||
    input.deviceId.length < 1 ||
    input.deviceId.length > 100
  )
    add("deviceId", "Must be a string of 1-100 characters.");
  if (!isUuid(input.entityId)) add("entityId", "Must be a UUID.");
  if (
    typeof input.clientTime !== "number" ||
    !Number.isFinite(input.clientTime) ||
    input.clientTime < 0
  )
    add("clientTime", "Must be a non-negative number of milliseconds.");
  if (
    input.baseVersion !== undefined &&
    !(Number.isInteger(input.baseVersion) && (input.baseVersion as number) >= 0)
  )
    add("baseVersion", "Must be a non-negative integer.");

  const entity = input.entity;
  if (entity !== "item" && entity !== "list") {
    add("entity", 'Must be "item" or "list".');
  } else if (
    typeof input.op !== "string" ||
    !OPS_BY_ENTITY[entity].includes(input.op)
  ) {
    add("op", `Unsupported operation for ${entity}.`);
  }

  const payload = input.payload === undefined ? {} : input.payload;
  if (!isRecord(payload)) {
    add("payload", "Must be an object.");
  } else if (
    (entity === "item" || entity === "list") &&
    typeof input.op === "string"
  ) {
    const allowed = PAYLOADS[`${entity}.${input.op}`] ?? {};
    for (const [key, value] of Object.entries(payload)) {
      const check = allowed[key];
      if (!check) add(`payload.${key}`, "Unknown field for this operation.");
      else if (!check(value)) add(`payload.${key}`, "Invalid value.");
    }
    const placements = Object.keys(OPTIONAL_PLACEMENT).filter(
      (k) => k in payload,
    );
    if (placements.length > 1)
      add("payload", "Give at most one of rank, beforeId and afterId.");
    if (entity === "item" && input.op === "create" && !("listId" in payload))
      add("payload.listId", "Required.");
    if (entity === "item" && input.op === "create" && !("name" in payload))
      add("payload.name", "Required.");
    if (entity === "list" && input.op === "create" && !("name" in payload))
      add("payload.name", "Required.");
    if (entity === "list" && input.op === "rename" && !("name" in payload))
      add("payload.name", "Required.");
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      mutationId: input.mutationId as string,
      deviceId: input.deviceId as string,
      entity: entity as PushableEntity,
      entityId: input.entityId as string,
      op: input.op as string,
      payload: payload as Record<string, unknown>,
      ...(input.baseVersion === undefined
        ? {}
        : { baseVersion: input.baseVersion as number }),
      clientTime: input.clientTime as number,
    },
  };
}

/**
 * Checks the batch envelope only. Individual mutations are validated one by
 * one (`validateMutation`) so one bad mutation never rejects its neighbours.
 */
export function validatePushEnvelope(input: unknown): Validated<unknown[]> {
  if (
    !isRecord(input) ||
    !Array.isArray(input.mutations) ||
    input.mutations.length === 0 ||
    input.mutations.length > MAX_PUSH_BATCH
  )
    return {
      ok: false,
      issues: [
        {
          path: "mutations",
          message: `Must be an array of 1-${MAX_PUSH_BATCH} mutations.`,
        },
      ],
    };
  return { ok: true, value: input.mutations as unknown[] };
}
