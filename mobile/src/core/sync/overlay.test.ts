import type { Category, Item, ShoppingList } from "@opentrolley/api-client";
import type { Mutation } from "@opentrolley/sync";
import { describe, expect, it } from "vitest";

import { overlay, visibleItems, visibleLists } from "./overlay";
import { ReplicaStore } from "./replica";
import { openTestDb } from "./testDb";

const list = (id: string, rank: string): ShoppingList => ({
  id,
  name: id,
  rank,
  archivedAt: null,
  deletedAt: null,
  createdBy: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
  serverSeq: "1",
});
const item = (id: string, rank: string, extra: Partial<Item> = {}): Item => ({
  id,
  listId: "l1",
  name: id,
  catalogId: null,
  originalText: null,
  iconKey: null,
  quantity: null,
  unit: null,
  note: null,
  categoryId: null,
  effectiveCategoryId: "c",
  checked: false,
  checkedAt: null,
  checkedBy: null,
  rank,
  createdBy: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  deletedAt: null,
  version: 1,
  serverSeq: "1",
  ...extra,
});
const m = (
  entity: "item" | "list",
  entityId: string,
  op: string,
  payload = {},
): Mutation => ({
  mutationId: `${entity}-${entityId}-${op}`,
  deviceId: "d",
  entity,
  entityId,
  op,
  payload,
  clientTime: 1_700_000_000_000,
});
const ctx = { categories: [] as Category[], actor: { id: "u", name: "U" } };

describe("overlay", () => {
  it("applies move, check, delete and restore on top of canonical rows without mutating them", () => {
    const items = [item("a", "a0"), item("b", "a1"), item("c", "a2")];
    const state = overlay(
      [list("l1", "a0")],
      items,
      [
        m("item", "c", "move", { beforeId: "a" }),
        m("item", "b", "check"),
        m("item", "a", "delete"),
      ],
      ctx,
    );
    expect(visibleItems(state, "l1").map((i) => i.id)).toEqual(["c", "b"]);
    expect(state.items.get("b")).toMatchObject({
      checked: true,
      checkedBy: { id: "u" },
    });
    expect(items[1]!.checked).toBe(false);
    const restored = overlay(
      [list("l1", "a0")],
      items,
      [m("item", "a", "delete"), m("item", "a", "restore")],
      ctx,
    );
    expect(visibleItems(restored, "l1")).toHaveLength(3);
  });

  it("ignores mutations on entities that no longer exist and derives list counts", () => {
    const state = overlay(
      [list("l1", "a0")],
      [item("a", "a0", { checked: true })],
      [
        m("item", "ghost", "check"),
        m("list", "l2", "create", { name: "New", rank: "a5" }),
      ],
      ctx,
    );
    const lists = visibleLists(state);
    expect(lists.map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(lists[0]).toMatchObject({ itemCount: 1, checkedCount: 1 });
  });
});

describe("ReplicaStore", () => {
  it("never lets an older serverSeq overwrite a newer row and keeps tombstones out of reads", async () => {
    const store = await ReplicaStore.open(openTestDb(), {
      profileId: "p",
      baseUrl: "https://x",
    });
    const change = (seq: string, name: string, deleted = false) => ({
      entity: "list" as const,
      id: "l1",
      serverSeq: seq,
      deleted,
      data: { ...list("l1", "a0"), name },
    });
    await store.applyChanges([change("5", "new")], "5");
    await store.applyChanges([change("3", "old")], "3");
    expect((await store.lists())[0]!.name).toBe("new");
    await store.applyChanges([change("6", "gone", true)], "6");
    expect(await store.lists()).toEqual([]);
    expect(await store.getCursor()).toBe("6");
  });
});

describe("overlay on large lists", () => {
  it("replays 200 pending mutations over 2000 items quickly and correctly", () => {
    const items = Array.from({ length: 2000 }, (_, i) =>
      item(`i${i}`, `a${String(i).padStart(5, "0")}`),
    );
    const pending: Mutation[] = [];
    for (let i = 0; i < 100; i++)
      pending.push(
        m("item", `new${i}`, "create", { listId: "l1", name: `N${i}` }),
      );
    for (let i = 0; i < 50; i++) pending.push(m("item", `i${i}`, "check"));
    for (let i = 0; i < 50; i++)
      pending.push(m("item", `i${i + 100}`, "move", { afterId: "i1500" }));
    const t0 = performance.now();
    const state = overlay([list("l1", "a0")], items, pending, ctx);
    const ms = performance.now() - t0;
    expect(visibleItems(state, "l1")).toHaveLength(2100);
    expect(state.items.get("i3")!.checked).toBe(true);
    expect(ms).toBeLessThan(2000);
  });
});
