/**
 * Deterministic conflict rules (SPEC SYNC-06..08), shared by the server (which
 * is authoritative) and clients (which may predict outcomes while offline).
 *
 * Model: every entity is a set of independent "field groups". Each group is a
 * last-writer-wins register ordered by `Stamp` (hybrid logical clock time,
 * then device id). Because comparing stamps is a total order, applying the
 * same set of mutations in any order converges to the same state.
 * Exceptions, each deliberate:
 *   - quantity: concurrent edits resolve to the larger quantity (never lost);
 *   - tombstones: an edit/check/move of a deleted entity is dropped (the
 *     tombstone wins) unless a restore with a later stamp revives it.
 */
import { type FieldMeta, type Stamp, NEVER, compareStamp } from "./clock.js";
import type { ConflictInfo, Mutation } from "./protocol.js";

export const ITEM_GROUPS = {
  name: ["name", "catalogId", "iconKey"],
  quantity: ["quantity", "unit"],
  note: ["note"],
  category: ["categoryId"],
  rank: ["rank"],
  check: ["checked"],
  deleted: ["deleted"],
} as const;
export type ItemGroup = keyof typeof ITEM_GROUPS;

export const LIST_GROUPS = {
  name: ["name"],
  rank: ["rank"],
  archive: ["archived"],
  deleted: ["deleted"],
} as const;
export type ListGroup = keyof typeof LIST_GROUPS;

export function itemGroupOf(field: string): ItemGroup | undefined {
  for (const [group, fields] of Object.entries(ITEM_GROUPS))
    if ((fields as readonly string[]).includes(field))
      return group as ItemGroup;
  return undefined;
}

export type ItemState = {
  name: string;
  catalogId: string | null;
  iconKey: string | null;
  quantity: string | null;
  unit: string | null;
  note: string | null;
  categoryId: string | null;
  rank: string;
  checked: boolean;
  deleted: boolean;
  version: number;
  meta: FieldMeta;
};

export type ListState = {
  name: string;
  rank: string;
  archived: boolean;
  deleted: boolean;
  version: number;
  meta: FieldMeta;
};

export type Skipped = {
  group: string;
  reason: "superseded" | "already_applied" | "tombstone";
};

export type Plan<P> =
  | {
      kind: "apply";
      /** What to write through the entity service. */
      patch: P;
      /** Groups that will change (to be stamped). */
      groups: string[];
      conflicts: ConflictInfo[];
      skipped: Skipped[];
    }
  | {
      kind: "noop";
      conflicts: ConflictInfo[];
      skipped: Skipped[];
      /**
       * Groups whose value already matches but whose stamp must advance, so
       * that arrival order cannot change later outcomes (commutativity).
       * Metadata only: no version bump, no sequence, no activity.
       */
      restamp: string[];
    };

export type ItemPatch = {
  fields: Partial<
    Pick<
      ItemState,
      | "name"
      | "catalogId"
      | "iconKey"
      | "quantity"
      | "unit"
      | "note"
      | "categoryId"
    >
  >;
  transition?: "check" | "uncheck" | "delete" | "restore";
  move?: boolean;
};

export type ListPatch = {
  fields: { name?: string };
  transition?: "archive" | "unarchive" | "delete" | "restore";
  move?: boolean;
};

/** Compares decimal strings of the form `123.456` (both finite, non-negative). */
export function compareDecimal(a: string, b: string): number {
  const norm = (s: string): [string, string] => {
    const [int = "0", frac = ""] = s.trim().split(".");
    return [int.replace(/^0+(?=\d)/, ""), frac.replace(/0+$/, "")];
  };
  const [ai, af] = norm(a);
  const [bi, bf] = norm(b);
  if (ai.length !== bi.length) return ai.length < bi.length ? -1 : 1;
  if (ai !== bi) return ai < bi ? -1 : 1;
  if (af === bf) return 0;
  return af < bf ? -1 : 1;
}

const stampOf = (m: Pick<Mutation, "clientTime" | "deviceId">): Stamp => ({
  t: m.clientTime,
  d: m.deviceId,
});

type GroupDecision = {
  /** The group's incoming value should be written. */
  write: boolean;
  concurrent: boolean;
};

/** LWW decision for one group; `concurrent` = changed since the base version. */
function decide(
  meta: FieldMeta,
  group: string,
  stamp: Stamp,
  baseVersion: number | undefined,
): GroupDecision {
  const existing = meta[group];
  const concurrent =
    baseVersion !== undefined &&
    existing !== undefined &&
    existing.v > baseVersion;
  return { write: compareStamp(stamp, existing ?? NEVER) > 0, concurrent };
}

type Bag = Record<string, unknown>;

/**
 * Plans an item mutation against the current item state. `create` is handled
 * by the server (it needs sibling context) and is not planned here.
 */
export function planItemMutation(
  state: ItemState,
  mutation: Pick<
    Mutation,
    "op" | "payload" | "baseVersion" | "clientTime" | "deviceId"
  >,
): Plan<ItemPatch> {
  const stamp = stampOf(mutation);
  const payload = mutation.payload as Bag;
  const conflicts: ConflictInfo[] = [];
  const skipped: Skipped[] = [];
  const restamp: string[] = [];
  const noop = (): Plan<ItemPatch> => ({
    kind: "noop",
    conflicts,
    skipped,
    restamp,
  });
  const meta = state.meta;

  const lifecycle = (
    group: ItemGroup,
    transition: NonNullable<ItemPatch["transition"]>,
    want: boolean,
    current: boolean,
  ): Plan<ItemPatch> => {
    const d = decide(meta, group, stamp, mutation.baseVersion);
    if (want === current) {
      skipped.push({ group, reason: "already_applied" });
      if (d.write) restamp.push(group);
      return noop();
    }
    if (!d.write) {
      skipped.push({ group, reason: "superseded" });
      conflicts.push({ group, resolution: "incoming_lost" });
      return noop();
    }
    if (d.concurrent) conflicts.push({ group, resolution: "incoming_won" });
    return {
      kind: "apply",
      patch: { fields: {}, transition },
      groups: [group],
      conflicts,
      skipped,
    };
  };

  switch (mutation.op) {
    case "delete":
      return lifecycle("deleted", "delete", true, state.deleted);
    case "restore":
      return lifecycle("deleted", "restore", false, state.deleted);
    default:
  }

  if (state.deleted) {
    // Tombstone wins over edits, moves and check changes.
    skipped.push({ group: "deleted", reason: "tombstone" });
    conflicts.push({ group: "deleted", resolution: "tombstone_wins" });
    return noop();
  }

  switch (mutation.op) {
    case "check":
      return lifecycle("check", "check", true, state.checked);
    case "uncheck":
      return lifecycle("check", "uncheck", false, state.checked);
    case "move": {
      const d = decide(meta, "rank", stamp, mutation.baseVersion);
      if (!d.write) {
        skipped.push({ group: "rank", reason: "superseded" });
        conflicts.push({ group: "rank", resolution: "incoming_lost" });
        return noop();
      }
      if (d.concurrent)
        conflicts.push({ group: "rank", resolution: "incoming_won" });
      return {
        kind: "apply",
        patch: { fields: {}, move: true },
        groups: ["rank"],
        conflicts,
        skipped,
      };
    }
    case "update":
      break;
    default:
      return noop();
  }

  const fields: ItemPatch["fields"] = {};
  const groups: string[] = [];
  const target = fields as Bag;
  const current = state as unknown as Bag;
  for (const group of ["name", "quantity", "note", "category"] as const) {
    const keys = ITEM_GROUPS[group].filter((key) => key in payload);
    if (keys.length === 0) continue;
    const d = decide(meta, group, stamp, mutation.baseVersion);

    if (group === "quantity") {
      const incomingQty =
        "quantity" in payload
          ? (payload.quantity as string | null)
          : state.quantity;
      const incomingUnit =
        "unit" in payload ? (payload.unit as string | null) : state.unit;
      const sameUnit = (incomingUnit ?? "piece") === (state.unit ?? "piece");
      if (d.concurrent && sameUnit && "quantity" in payload) {
        // Never silently lose a quantity: concurrent edits keep the larger.
        const larger =
          state.quantity === null
            ? incomingQty
            : incomingQty === null
              ? state.quantity
              : compareDecimal(incomingQty, state.quantity) > 0
                ? incomingQty
                : state.quantity;
        conflicts.push({ group, resolution: "max_quantity" });
        if (larger !== state.quantity || incomingUnit !== state.unit) {
          fields.quantity = larger;
          if ("unit" in payload) fields.unit = incomingUnit;
          groups.push(group);
        } else skipped.push({ group, reason: "superseded" });
        continue;
      }
    }

    if (!d.write) {
      skipped.push({ group, reason: "superseded" });
      conflicts.push({ group, resolution: "incoming_lost" });
      continue;
    }
    if (d.concurrent) conflicts.push({ group, resolution: "incoming_won" });
    let changed = false;
    for (const key of keys) {
      if (payload[key] !== current[key]) {
        target[key] = payload[key];
        changed = true;
      }
    }
    if (changed) groups.push(group);
    else {
      skipped.push({ group, reason: "already_applied" });
      restamp.push(group);
    }
  }
  if (groups.length === 0) return noop();
  return { kind: "apply", patch: { fields }, groups, conflicts, skipped };
}

/** Plans a list mutation (`create` is handled by the server). */
export function planListMutation(
  state: ListState,
  mutation: Pick<
    Mutation,
    "op" | "payload" | "baseVersion" | "clientTime" | "deviceId"
  >,
): Plan<ListPatch> {
  const stamp = stampOf(mutation);
  const conflicts: ConflictInfo[] = [];
  const skipped: Skipped[] = [];
  const restamp: string[] = [];
  const noop = (): Plan<ListPatch> => ({
    kind: "noop",
    conflicts,
    skipped,
    restamp,
  });

  const write = (
    group: ListGroup,
    patch: ListPatch,
    already: boolean,
  ): Plan<ListPatch> => {
    const d = decide(state.meta, group, stamp, mutation.baseVersion);
    if (already) {
      skipped.push({ group, reason: "already_applied" });
      if (d.write) restamp.push(group);
      return noop();
    }
    if (!d.write) {
      skipped.push({ group, reason: "superseded" });
      conflicts.push({ group, resolution: "incoming_lost" });
      return noop();
    }
    if (d.concurrent) conflicts.push({ group, resolution: "incoming_won" });
    return { kind: "apply", patch, groups: [group], conflicts, skipped };
  };

  switch (mutation.op) {
    case "delete":
      return write(
        "deleted",
        { fields: {}, transition: "delete" },
        state.deleted,
      );
    case "restore":
      return write(
        "deleted",
        { fields: {}, transition: "restore" },
        !state.deleted,
      );
    default:
  }
  if (state.deleted) {
    skipped.push({ group: "deleted", reason: "tombstone" });
    conflicts.push({ group: "deleted", resolution: "tombstone_wins" });
    return noop();
  }
  switch (mutation.op) {
    case "rename": {
      const name = (mutation.payload as Bag).name as string;
      return write("name", { fields: { name } }, name === state.name);
    }
    case "move":
      return write("rank", { fields: {}, move: true }, false);
    case "archive":
      return write(
        "archive",
        { fields: {}, transition: "archive" },
        state.archived,
      );
    case "unarchive":
      return write(
        "archive",
        { fields: {}, transition: "unarchive" },
        !state.archived,
      );
    default:
      return noop();
  }
}
