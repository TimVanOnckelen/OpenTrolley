import { describe, expect, it } from "vitest";

import { stampGroups, type FieldMeta } from "./clock.js";
import {
  type ItemState,
  type ListState,
  compareDecimal,
  planItemMutation,
  planListMutation,
} from "./merge.js";
import type { Mutation } from "./protocol.js";

type M = Pick<
  Mutation,
  "op" | "payload" | "baseVersion" | "clientTime" | "deviceId"
>;

const baseItem = (over: Partial<ItemState> = {}): ItemState => ({
  name: "Milk",
  catalogId: null,
  iconKey: null,
  quantity: "1",
  unit: null,
  note: null,
  categoryId: null,
  rank: "a0",
  checked: false,
  deleted: false,
  version: 1,
  meta: {},
  ...over,
});

/** Mirrors what the server does with a plan, for convergence tests. */
function apply(state: ItemState, m: M): ItemState {
  const plan = planItemMutation(state, m);
  if (plan.kind === "noop") {
    if (plan.restamp.length === 0) return state;
    return {
      ...state,
      meta: stampGroups(
        state.meta,
        plan.restamp,
        { t: m.clientTime, d: m.deviceId },
        state.version,
      ),
    };
  }
  const next: ItemState = { ...state, ...plan.patch.fields };
  if (plan.patch.transition === "check") next.checked = true;
  if (plan.patch.transition === "uncheck") next.checked = false;
  if (plan.patch.transition === "delete") next.deleted = true;
  if (plan.patch.transition === "restore") next.deleted = false;
  if (plan.patch.move) next.rank = String(m.payload.rank);
  next.version = state.version + 1;
  next.meta = stampGroups(
    state.meta,
    plan.groups,
    { t: m.clientTime, d: m.deviceId },
    next.version,
  );
  return next;
}

const permutations = <T>(xs: T[]): T[][] =>
  xs.length <= 1
    ? [xs]
    : xs.flatMap((x, i) =>
        permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [
          x,
          ...p,
        ]),
      );

const strip = (s: ItemState) => ({ ...s, version: undefined });

describe("planItemMutation", () => {
  it("merges edits of different field groups", () => {
    let s = baseItem();
    s = apply(s, {
      op: "update",
      payload: { name: "Oat milk" },
      baseVersion: 1,
      clientTime: 10,
      deviceId: "a",
    });
    s = apply(s, {
      op: "update",
      payload: { note: "fresh" },
      baseVersion: 1,
      clientTime: 5,
      deviceId: "b",
    });
    expect(s.name).toBe("Oat milk");
    expect(s.note).toBe("fresh");
  });

  it("resolves a same-field conflict by stamp, whatever the arrival order", () => {
    const a: M = {
      op: "update",
      payload: { name: "A" },
      baseVersion: 1,
      clientTime: 10,
      deviceId: "a",
    };
    const b: M = {
      op: "update",
      payload: { name: "B" },
      baseVersion: 1,
      clientTime: 10,
      deviceId: "b",
    };
    expect(apply(apply(baseItem(), a), b).name).toBe("B");
    expect(apply(apply(baseItem(), b), a).name).toBe("B");
  });

  it("reports the conflict on the losing side", () => {
    const s = apply(baseItem(), {
      op: "update",
      payload: { name: "New" },
      baseVersion: 1,
      clientTime: 20,
      deviceId: "a",
    });
    const plan = planItemMutation(s, {
      op: "update",
      payload: { name: "Old" },
      baseVersion: 1,
      clientTime: 10,
      deviceId: "b",
    });
    expect(plan.kind).toBe("noop");
    expect(plan.conflicts).toEqual([
      { group: "name", resolution: "incoming_lost" },
    ]);
  });

  it("never loses a quantity on concurrent edits (larger wins)", () => {
    const a: M = {
      op: "update",
      payload: { quantity: "5" },
      baseVersion: 1,
      clientTime: 10,
      deviceId: "a",
    };
    const b: M = {
      op: "update",
      payload: { quantity: "3" },
      baseVersion: 1,
      clientTime: 20,
      deviceId: "b",
    };
    for (const order of permutations([a, b])) {
      const s = order.reduce(apply, baseItem());
      expect(s.quantity).toBe("5");
    }
  });

  it("applies a non-concurrent quantity decrease normally", () => {
    const s = apply(
      baseItem({
        quantity: "5",
        version: 3,
        meta: stampGroups({}, ["quantity"], { t: 1, d: "a" }, 3),
      }),
      {
        op: "update",
        payload: { quantity: "2" },
        baseVersion: 3,
        clientTime: 9,
        deviceId: "a",
      },
    );
    expect(s.quantity).toBe("2");
  });

  it("uses stamp order when concurrent quantities have different units", () => {
    const a: M = {
      op: "update",
      payload: { quantity: "5", unit: "kg" },
      baseVersion: 1,
      clientTime: 10,
      deviceId: "a",
    };
    const b: M = {
      op: "update",
      payload: { quantity: "9", unit: "g" },
      baseVersion: 1,
      clientTime: 20,
      deviceId: "b",
    };
    for (const order of permutations([a, b])) {
      const s = order.reduce(apply, baseItem());
      expect([s.quantity, s.unit]).toEqual(["9", "g"]);
    }
  });

  it("check and uncheck races converge to the later stamp", () => {
    const check: M = {
      op: "check",
      payload: {},
      baseVersion: 1,
      clientTime: 10,
      deviceId: "a",
    };
    const uncheck: M = {
      op: "uncheck",
      payload: {},
      baseVersion: 1,
      clientTime: 11,
      deviceId: "b",
    };
    for (const order of permutations([check, uncheck])) {
      expect(order.reduce(apply, baseItem()).checked).toBe(false);
    }
    const flipped = { ...check, clientTime: 12 };
    for (const order of permutations([flipped, uncheck])) {
      expect(order.reduce(apply, baseItem()).checked).toBe(true);
    }
  });

  it("checking twice is idempotent", () => {
    const once = apply(baseItem(), {
      op: "check",
      payload: {},
      clientTime: 1,
      deviceId: "a",
    });
    const plan = planItemMutation(once, {
      op: "check",
      payload: {},
      clientTime: 2,
      deviceId: "b",
    });
    expect(plan.kind).toBe("noop");
    expect(plan.skipped).toEqual([
      { group: "check", reason: "already_applied" },
    ]);
  });

  it("tombstone wins over an edit, move or check", () => {
    const deleted = apply(baseItem(), {
      op: "delete",
      payload: {},
      clientTime: 5,
      deviceId: "a",
    });
    expect(deleted.deleted).toBe(true);
    for (const op of ["update", "move", "check", "uncheck"]) {
      const plan = planItemMutation(deleted, {
        op,
        payload: { name: "x", rank: "a1" },
        baseVersion: 1,
        clientTime: 99,
        deviceId: "b",
      });
      expect(plan.kind).toBe("noop");
      expect(plan.conflicts).toEqual([
        { group: "deleted", resolution: "tombstone_wins" },
      ]);
    }
  });

  it("restore with a later stamp revives; an older restore does not", () => {
    const deleted = apply(baseItem(), {
      op: "delete",
      payload: {},
      clientTime: 10,
      deviceId: "a",
    });
    expect(
      apply(deleted, {
        op: "restore",
        payload: {},
        clientTime: 5,
        deviceId: "b",
      }).deleted,
    ).toBe(true);
    expect(
      apply(deleted, {
        op: "restore",
        payload: {},
        clientTime: 11,
        deviceId: "b",
      }).deleted,
    ).toBe(false);
  });

  it("delete and restore commute (stamp order decides)", () => {
    const start = apply(baseItem(), {
      op: "delete",
      payload: {},
      clientTime: 1,
      deviceId: "a",
    });
    const restore: M = {
      op: "restore",
      payload: {},
      clientTime: 5,
      deviceId: "a",
    };
    const del: M = { op: "delete", payload: {}, clientTime: 3, deviceId: "b" };
    for (const order of permutations([restore, del])) {
      expect(order.reduce(apply, start).deleted).toBe(false);
    }
  });

  it("converges for random concurrent edit sets in every arrival order", () => {
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const names = ["A", "B", "C"];
    for (let round = 0; round < 40; round++) {
      const muts: M[] = Array.from({ length: 4 }, (_, i) => {
        const kind = rand(5);
        const device = `dev${i}`;
        const clientTime = 10 + rand(5);
        if (kind === 0)
          return {
            op: "update",
            payload: { name: names[rand(3)] },
            baseVersion: 1,
            clientTime,
            deviceId: device,
          };
        if (kind === 1)
          return {
            op: "update",
            payload: { quantity: String(1 + rand(9)) },
            baseVersion: 1,
            clientTime,
            deviceId: device,
          };
        if (kind === 2)
          return {
            op: "update",
            payload: { note: names[rand(3)] },
            baseVersion: 1,
            clientTime,
            deviceId: device,
          };
        if (kind === 3)
          return {
            op: rand(2) ? "check" : "uncheck",
            payload: {},
            baseVersion: 1,
            clientTime,
            deviceId: device,
          };
        return {
          op: "move",
          payload: { rank: `a${rand(9)}` },
          baseVersion: 1,
          clientTime,
          deviceId: device,
        };
      });
      const results = permutations(muts).map((order) =>
        JSON.stringify(
          strip(order.reduce(apply, baseItem())).meta === undefined
            ? 0
            : { ...strip(order.reduce(apply, baseItem())), meta: undefined },
        ),
      );
      expect(new Set(results).size).toBe(1);
    }
  });

  it("a move superseded by a later move is dropped", () => {
    const s = apply(baseItem(), {
      op: "move",
      payload: { rank: "a5" },
      clientTime: 20,
      deviceId: "a",
    });
    const plan = planItemMutation(s, {
      op: "move",
      payload: { rank: "a1" },
      clientTime: 10,
      deviceId: "b",
    });
    expect(plan.kind).toBe("noop");
  });
});

describe("planListMutation", () => {
  const list = (over: Partial<ListState> = {}): ListState => ({
    name: "Groceries",
    rank: "a0",
    archived: false,
    deleted: false,
    version: 1,
    meta: {} as FieldMeta,
    ...over,
  });
  it("renames, ignores no-ops and superseded renames", () => {
    const plan = planListMutation(list(), {
      op: "rename",
      payload: { name: "Food" },
      clientTime: 5,
      deviceId: "a",
    });
    expect(plan.kind).toBe("apply");
    const same = planListMutation(list(), {
      op: "rename",
      payload: { name: "Groceries" },
      clientTime: 5,
      deviceId: "a",
    });
    expect(same.kind).toBe("noop");
    const stale = planListMutation(
      list({ meta: stampGroups({}, ["name"], { t: 9, d: "z" }, 2) }),
      { op: "rename", payload: { name: "Old" }, clientTime: 5, deviceId: "a" },
    );
    expect(stale.kind).toBe("noop");
  });
  it("tombstone wins over a rename", () => {
    const plan = planListMutation(list({ deleted: true }), {
      op: "rename",
      payload: { name: "X" },
      clientTime: 5,
      deviceId: "a",
    });
    expect(plan.conflicts).toEqual([
      { group: "deleted", resolution: "tombstone_wins" },
    ]);
  });
});

describe("compareDecimal", () => {
  it("compares decimal strings", () => {
    expect(compareDecimal("2", "10")).toBe(-1);
    expect(compareDecimal("1.50", "1.5")).toBe(0);
    expect(compareDecimal("0.25", "0.3")).toBe(-1);
    expect(compareDecimal("100000", "99999.999999")).toBe(1);
  });
});
