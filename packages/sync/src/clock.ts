/**
 * Hybrid logical clock stamps (SPEC SYNC-06).
 *
 * A stamp orders two writes to the same field group: wall-clock milliseconds
 * `t` first, then the writing device id `d` as a deterministic tiebreaker.
 * `HybridClock` keeps `t` strictly monotonic per device and pulls it forward
 * whenever a larger time is observed (server time from pulls, other stamps),
 * so an offline device with a slow clock still orders after what it has seen.
 */
export type Stamp = { t: number; d: string };

/** A stamp plus the entity version at which the field group last changed. */
export type FieldStamp = Stamp & { v: number };

/** Per field group last-write metadata of one entity. */
export type FieldMeta = Record<string, FieldStamp>;

const compareStrings = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;

export function compareStamp(a: Stamp, b: Stamp): number {
  return a.t - b.t || compareStrings(a.d, b.d);
}

/** The stamp that is later; ties keep `a`. */
export function maxStamp<T extends Stamp>(a: T, b: T): T {
  return compareStamp(a, b) >= 0 ? a : b;
}

/** Everything is later than "never written". */
export const NEVER: Stamp = { t: 0, d: "" };

export class HybridClock {
  private last = 0;

  constructor(
    private readonly deviceId: string,
    private readonly wallClock: () => number = () => Date.now(),
  ) {}

  /** A stamp strictly greater than every previous one from this clock. */
  tick(): Stamp {
    this.last = Math.max(this.wallClock(), this.last + 1);
    return { t: this.last, d: this.deviceId };
  }

  /** Merges an observed time (server time, remote stamp). */
  observe(time: number): void {
    if (Number.isFinite(time) && time > this.last) this.last = time;
  }
}

/**
 * Returns `meta` with `groups` stamped at `version`. A stamp never moves
 * backwards: when a merge keeps a later existing stamp, only `v` advances.
 */
export function stampGroups(
  meta: FieldMeta,
  groups: readonly string[],
  stamp: Stamp,
  version: number,
): FieldMeta {
  const next: FieldMeta = { ...meta };
  for (const group of groups) {
    const existing = meta[group];
    const winner = existing ? maxStamp(existing, stamp) : stamp;
    next[group] = { t: winner.t, d: winner.d, v: version };
  }
  return next;
}

/** Reads untrusted stored JSON into a well-formed FieldMeta. */
export function parseFieldMeta(value: unknown): FieldMeta {
  const result: FieldMeta = {};
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return result;
  for (const [group, raw] of Object.entries(value)) {
    const s = raw as Partial<FieldStamp> | null;
    if (
      s &&
      typeof s.t === "number" &&
      typeof s.d === "string" &&
      typeof s.v === "number"
    )
      result[group] = { t: s.t, d: s.d, v: s.v };
  }
  return result;
}
