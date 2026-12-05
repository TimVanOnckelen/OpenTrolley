/**
 * The local replica: last known server state ("base", persisted in IndexedDB)
 * plus the persistent outbox. What the UI reads is the "view": base with all
 * still-pending mutations applied on top (optimistic and automatically rebased
 * whenever new server state arrives). Rejected mutations are not part of the
 * view; they stay in the outbox, visible, until retried or dismissed.
 */
import type {
  Category,
  Item,
  ListCategoryOrder,
  ShoppingList,
} from "@opentrolley/api-client";
import {
  HybridClock,
  Outbox,
  compareRanked,
  rankAtIndex,
  type EnqueueInput,
  type Mutation,
  type OutboxEntry,
  type SnapshotResponse,
  type SyncChange,
} from "@opentrolley/sync";

import { openTabChannel, withLock, type TabChannel } from "./locks.js";
import {
  LocalDb,
  type Batch,
  type EntityStore,
  type LocalSnapshot,
} from "./db.js";

export interface Actor {
  id: string;
  name: string;
}

export type OrderRow = {
  listId: string;
  categoryId: string;
  rank: string;
  serverSeq?: string;
};

type Base = {
  lists: Map<string, ShoppingList>;
  items: Map<string, Item>;
  categories: Map<string, Category>;
  orders: Map<string, OrderRow>;
};

export type Placement = { beforeId?: string; afterId?: string };

export interface ReplicaView {
  /** Monotonic; changes whenever anything visible changed. */
  readonly version: number;
  /** All lists (including archived and deleted), ordered by rank. */
  readonly lists: readonly ShoppingList[];
  readonly listsById: ReadonlyMap<string, ShoppingList>;
  readonly categories: readonly Category[];
  itemsOf(listId: string): readonly Item[];
  order(listId: string): readonly OrderRow[];
  /** Entities with a mutation still waiting to be pushed. */
  readonly pendingIds: ReadonlySet<string>;
  readonly pendingCount: number;
  readonly rejected: readonly OutboxEntry[];
  /** Ready once the first server state arrived (or was restored from disk). */
  readonly synced: boolean;
}

const OTHER_KEY = "other";

const asMap = <T extends { id: string }>(rows: unknown[]): Map<string, T> =>
  new Map((rows as T[]).map((r) => [r.id, r]));

const seqOf = (value: { serverSeq?: string } | undefined): bigint => {
  try {
    return BigInt(value?.serverSeq ?? "0");
  } catch {
    return 0n;
  }
};

function generateRank(
  siblings: readonly { rank: string; id: string }[],
  movingId: string | null,
  placement: Placement,
): string | undefined {
  const sorted = siblings
    .filter((s) => s.id !== movingId)
    .sort((a, b) => compareRanked(a, b));
  const targetId = placement.beforeId ?? placement.afterId;
  try {
    if (targetId === undefined) return rankAtIndex(sorted, sorted.length);
    const idx = sorted.findIndex((s) => s.id === targetId);
    if (idx < 0) return undefined;
    return rankAtIndex(sorted, placement.beforeId ? idx : idx + 1);
  } catch {
    return undefined;
  }
}

/** Highest rank slot for a new sibling (used when enqueueing creates). */
export function rankForAppend(
  siblings: readonly { rank: string; id: string }[],
): string {
  return generateRank(siblings, null, {}) ?? "a0";
}

function effectiveCategory(
  categoryId: string | null,
  categories: ReadonlyMap<string, Category>,
  otherId: string | undefined,
): string {
  const c = categoryId ? categories.get(categoryId) : undefined;
  return c && !c.hidden ? c.id : (otherId ?? categoryId ?? "");
}

type Draft = {
  lists: Map<string, ShoppingList>;
  items: Map<string, Item>;
};

function applyItemMutation(
  d: Draft,
  m: Mutation,
  actor: Actor | null,
  cats: ReadonlyMap<string, Category>,
  otherId: string | undefined,
): void {
  const p = m.payload as Record<string, unknown>;
  const at = new Date(m.clientTime).toISOString();
  if (m.op === "create") {
    if (d.items.has(m.entityId)) return;
    const listId = String(p.listId);
    const categoryId = (p.categoryId as string | null | undefined) ?? null;
    const siblings = [...d.items.values()].filter(
      (i) => i.listId === listId && !i.deletedAt && !i.checked,
    );
    const rank =
      (p.rank as string | undefined) ??
      generateRank(siblings, null, {
        ...(p.beforeId ? { beforeId: String(p.beforeId) } : {}),
        ...(p.afterId ? { afterId: String(p.afterId) } : {}),
      }) ??
      "a0";
    d.items.set(m.entityId, {
      id: m.entityId,
      listId,
      name: String(p.name),
      catalogId: (p.catalogId as string | null | undefined) ?? null,
      originalText: (p.originalText as string | null | undefined) ?? null,
      iconKey: (p.iconKey as string | null | undefined) ?? null,
      quantity: (p.quantity as string | null | undefined) ?? null,
      unit: (p.unit as string | null | undefined) ?? null,
      note: (p.note as string | null | undefined) ?? null,
      categoryId,
      effectiveCategoryId: effectiveCategory(categoryId, cats, otherId),
      checked: false,
      checkedAt: null,
      checkedBy: null,
      rank,
      createdBy: actor,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
      version: 0,
      serverSeq: "0",
    } as Item);
    return;
  }
  const item = d.items.get(m.entityId);
  if (!item) return;
  let next: Item = item;
  switch (m.op) {
    case "update": {
      const { expectedVersion: _ignored, ...fields } = p;
      void _ignored;
      next = { ...item, ...(fields as Partial<Item>), updatedAt: at };
      break;
    }
    case "move": {
      const rank =
        (p.rank as string | undefined) ??
        generateRank(
          [...d.items.values()].filter(
            (i) => i.listId === item.listId && !i.deletedAt && !i.checked,
          ),
          item.id,
          {
            ...(p.beforeId ? { beforeId: String(p.beforeId) } : {}),
            ...(p.afterId ? { afterId: String(p.afterId) } : {}),
          },
        );
      if (rank) next = { ...item, rank };
      break;
    }
    case "check":
      next = { ...item, checked: true, checkedAt: at, checkedBy: actor };
      break;
    case "uncheck":
      next = { ...item, checked: false, checkedAt: null, checkedBy: null };
      break;
    case "delete":
      next = { ...item, deletedAt: item.deletedAt ?? at };
      break;
    case "restore":
      next = { ...item, deletedAt: null };
      break;
  }
  if (next !== item) d.items.set(item.id, next);
}

function applyListMutation(d: Draft, m: Mutation, actor: Actor | null): void {
  const p = m.payload as Record<string, unknown>;
  const at = new Date(m.clientTime).toISOString();
  if (m.op === "create") {
    if (d.lists.has(m.entityId)) return;
    const rank =
      (p.rank as string | undefined) ??
      generateRank(
        [...d.lists.values()].filter((l) => !l.deletedAt && !l.archivedAt),
        null,
        {
          ...(p.beforeId ? { beforeId: String(p.beforeId) } : {}),
          ...(p.afterId ? { afterId: String(p.afterId) } : {}),
        },
      ) ??
      "a0";
    d.lists.set(m.entityId, {
      id: m.entityId,
      name: String(p.name),
      rank,
      archivedAt: null,
      deletedAt: null,
      createdBy: actor?.id ?? null,
      createdAt: at,
      updatedAt: at,
      version: 0,
      serverSeq: "0",
    } as ShoppingList);
    return;
  }
  const list = d.lists.get(m.entityId);
  if (!list) return;
  let next: ShoppingList = list;
  switch (m.op) {
    case "rename":
      next = { ...list, name: String(p.name) };
      break;
    case "move": {
      const rank =
        (p.rank as string | undefined) ??
        generateRank(
          [...d.lists.values()].filter((l) => !l.deletedAt && !l.archivedAt),
          list.id,
          {
            ...(p.beforeId ? { beforeId: String(p.beforeId) } : {}),
            ...(p.afterId ? { afterId: String(p.afterId) } : {}),
          },
        );
      if (rank) next = { ...list, rank };
      break;
    }
    case "archive":
      next = { ...list, archivedAt: at };
      break;
    case "unarchive":
      next = { ...list, archivedAt: null };
      break;
    case "delete":
      next = { ...list, deletedAt: list.deletedAt ?? at };
      break;
    case "restore":
      next = { ...list, deletedAt: null };
      break;
  }
  if (next !== list) d.lists.set(list.id, next);
}

export class Replica {
  readonly outbox: Outbox;
  readonly clock: HybridClock;
  private base: Base;
  private _cursor: string | null;
  private view: ReplicaView | null = null;
  private version = 0;
  private readonly listeners = new Set<() => void>();
  private closed = false;
  private readonly channel: TabChannel;
  /** Viewers may read but never queue changes. */
  readOnly = false;

  private constructor(
    readonly db: LocalDb,
    readonly deviceId: string,
    snapshot: LocalSnapshot,
    readonly actor: Actor | null,
  ) {
    this.base = {
      lists: asMap(snapshot.lists),
      items: asMap(snapshot.items),
      categories: asMap(snapshot.categories),
      orders: new Map(
        (snapshot.orders as OrderRow[]).map((o) => [
          `${o.listId}:${o.categoryId}`,
          o,
        ]),
      ),
    };
    this._cursor = snapshot.cursor;
    this.clock = new HybridClock(deviceId);
    this.channel = openTabChannel(`${db.name}:tabs`, (message) => {
      if (this.closed) return;
      if (message.type === "outbox")
        void this.outbox
          .reload()
          .then(() => this.notify())
          .catch(() => undefined);
      else if (message.type === "base") void this.reloadBase();
    });
    this.outbox = new Outbox({
      storage: db.outboxStorage(),
      deviceId,
      clock: this.clock,
      exclusive: (fn) => withLock(`${db.name}:outbox`, fn),
      onPersist: () => this.channel.post({ type: "outbox" }),
    });
  }

  static async open(
    name: string,
    actor: Actor | null,
    newId: () => string = () => crypto.randomUUID(),
  ): Promise<Replica> {
    const db = await LocalDb.open(name);
    const snapshot = await db.load();
    let deviceId = snapshot.deviceId;
    if (!deviceId) {
      deviceId = newId();
      await db.setDeviceId(deviceId);
    }
    const replica = new Replica(db, deviceId, snapshot, actor);
    await replica.outbox.init();
    return replica;
  }

  get cursor(): string | null {
    return this._cursor;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** One tab at a time pushes the shared outbox. */
  pushExclusive<T>(fn: () => Promise<T>): Promise<T> {
    return withLock(`${this.db.name}:push`, fn);
  }

  /** Another tab changed the stored server state: adopt it. */
  private async reloadBase(): Promise<void> {
    try {
      const snap = await this.db.load();
      if (this.closed) return;
      this.base = {
        lists: asMap(snap.lists),
        items: asMap(snap.items),
        categories: asMap(snap.categories),
        orders: new Map(
          (snap.orders as OrderRow[]).map((o) => [
            `${o.listId}:${o.categoryId}`,
            o,
          ]),
        ),
      };
      this._cursor = snap.cursor;
      this.notify();
    } catch {
      // db closed (sign-out in another tab)
    }
  }

  close(): void {
    this.closed = true;
    this.channel.close();
    this.db.close();
  }

  // ---- subscription ----------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Invalidate the cached view and wake subscribers. */
  notify(): void {
    this.version++;
    this.view = null;
    for (const l of [...this.listeners]) l();
  }

  getView = (): ReplicaView => (this.view ??= this.buildView());

  private buildView(): ReplicaView {
    const draft: Draft = {
      lists: new Map(this.base.lists),
      items: new Map(this.base.items),
    };
    const cats = this.base.categories;
    const otherId = [...cats.values()].find(
      (c) => c.catalogKey === OTHER_KEY,
    )?.id;
    const pendingIds = new Set<string>();
    const rejected: OutboxEntry[] = [];
    let pendingCount = 0;
    for (const entry of this.outbox.list()) {
      if (entry.state === "rejected") {
        rejected.push(entry);
        continue;
      }
      pendingCount++;
      const m = entry.mutation;
      pendingIds.add(m.entityId);
      if (m.entity === "item")
        applyItemMutation(draft, m, this.actor, cats, otherId);
      else applyListMutation(draft, m, this.actor);
    }

    // Effective category depends on current category state (hidden/deleted).
    for (const [id, item] of draft.items) {
      const eff = effectiveCategory(item.categoryId, cats, otherId);
      if (eff !== item.effectiveCategoryId)
        draft.items.set(id, { ...item, effectiveCategoryId: eff });
    }

    const byList = new Map<string, Item[]>();
    for (const item of draft.items.values()) {
      const arr = byList.get(item.listId) ?? [];
      arr.push(item);
      byList.set(item.listId, arr);
    }
    const lists = [...draft.lists.values()]
      .map((l) => {
        const mine = (byList.get(l.id) ?? []).filter((i) => !i.deletedAt);
        const itemCount = mine.length;
        const checkedCount = mine.filter((i) => i.checked).length;
        return l.itemCount === itemCount && l.checkedCount === checkedCount
          ? l
          : { ...l, itemCount, checkedCount };
      })
      .sort((a, b) => compareRanked(a, b));
    const listsById = new Map(lists.map((l) => [l.id, l]));
    const orders = new Map<string, OrderRow[]>();
    for (const o of this.base.orders.values()) {
      const arr = orders.get(o.listId) ?? [];
      arr.push(o);
      orders.set(o.listId, arr);
    }
    const empty: Item[] = [];
    const emptyOrder: OrderRow[] = [];
    const categories = [...cats.values()].sort((a, b) => compareRanked(a, b));
    return {
      version: this.version,
      lists,
      listsById,
      categories,
      itemsOf: (listId) => byList.get(listId) ?? empty,
      order: (listId) => orders.get(listId) ?? emptyOrder,
      pendingIds,
      pendingCount,
      rejected,
      synced: this._cursor !== null,
    };
  }

  /** Number of mutations that never reached the server (pending + rejected). */
  get unsyncedCount(): number {
    return this.outbox.list().length;
  }

  versionOf(entityId: string): number | undefined {
    const v = (this.base.items.get(entityId) ?? this.base.lists.get(entityId))
      ?.version;
    return v && v > 0 ? v : undefined;
  }

  // ---- writes ------------------------------------------------------------

  /** Persists a mutation in the outbox; resolves once it is durable. */
  async enqueue(input: EnqueueInput): Promise<Mutation> {
    if (this.readOnly) throw new ReadOnlyError();
    const baseVersion = input.baseVersion ?? this.versionOf(input.entityId);
    const mutation = await this.outbox.enqueue({
      ...input,
      ...(baseVersion === undefined || input.op === "create"
        ? {}
        : { baseVersion }),
    });
    this.notify();
    return mutation;
  }

  async retry(mutationId: string): Promise<void> {
    await this.outbox.retry(mutationId);
    this.notify();
  }

  async dismiss(mutationId: string): Promise<void> {
    await this.outbox.dismiss(mutationId);
    this.notify();
  }

  /** Applies canonical entity states from push results or a pull page. */
  async applyChanges(changes: readonly SyncChange[], cursor?: string) {
    const batch: Batch = { put: {}, remove: {} };
    const put = (store: EntityStore, key: string, value: object) =>
      (batch.put![store] ??= []).push({ key, value });
    const remove = (store: EntityStore, key: string) =>
      (batch.remove![store] ??= []).push(key);
    for (const c of changes) {
      const data = { ...c.data } as Record<string, unknown>;
      switch (c.entity) {
        case "item":
        case "list": {
          const map = (
            c.entity === "item" ? this.base.items : this.base.lists
          ) as Map<string, Item & ShoppingList>;
          const existing = map.get(c.id);
          if (existing && seqOf(existing) > seqOf(c)) break;
          if (c.deleted && !data.deletedAt)
            data.deletedAt = new Date().toISOString();
          map.set(c.id, data as unknown as Item & ShoppingList);
          put(c.entity === "item" ? "items" : "lists", c.id, data);
          break;
        }
        case "category": {
          const existing = this.base.categories.get(c.id);
          if (existing && seqOf(existing) > seqOf(c)) break;
          if (c.deleted) {
            this.base.categories.delete(c.id);
            remove("categories", c.id);
          } else {
            this.base.categories.set(c.id, data as unknown as Category);
            put("categories", c.id, data);
          }
          break;
        }
        case "listCategoryOrder": {
          const existing = this.base.orders.get(c.id);
          if (existing && seqOf(existing) > seqOf(c)) break;
          if (c.deleted) {
            this.base.orders.delete(c.id);
            remove("orders", c.id);
          } else {
            const row: OrderRow = {
              listId: String(data.listId),
              categoryId: String(data.categoryId),
              rank: String(data.rank),
              serverSeq: c.serverSeq,
            };
            this.base.orders.set(c.id, row);
            put("orders", c.id, row);
          }
          break;
        }
      }
    }
    if (cursor !== undefined) this._cursor = cursor;
    await this.db.applyBatch({
      ...batch,
      ...(cursor === undefined ? {} : { cursor }),
    });
    this.channel.post({ type: "base" });
    this.notify();
  }

  /** Replaces the replica by the server snapshot; the outbox is kept. */
  async replaceWithSnapshot(snap: SnapshotResponse): Promise<void> {
    const base: Base = {
      lists: new Map(),
      items: new Map(),
      categories: new Map(),
      orders: new Map(),
    };
    const batch: Batch = { clear: true, put: {}, cursor: snap.cursor };
    const put = (store: EntityStore, key: string, value: object) =>
      (batch.put![store] ??= []).push({ key, value });
    for (const c of snap.lists) {
      base.lists.set(c.id, c.data as unknown as ShoppingList);
      put("lists", c.id, c.data);
    }
    for (const c of snap.items) {
      base.items.set(c.id, c.data as unknown as Item);
      put("items", c.id, c.data);
    }
    for (const c of snap.categories) {
      base.categories.set(c.id, c.data as unknown as Category);
      put("categories", c.id, c.data);
    }
    for (const c of snap.listCategoryOrders) {
      const row: OrderRow = {
        listId: String(c.data.listId),
        categoryId: String(c.data.categoryId),
        rank: String(c.data.rank),
        serverSeq: c.serverSeq,
      };
      base.orders.set(c.id, row);
      put("orders", c.id, row);
    }
    await this.db.applyBatch(batch);
    this.base = base;
    this._cursor = snap.cursor;
    this.channel.post({ type: "base" });
    this.notify();
  }
}

export class ReadOnlyError extends Error {
  constructor() {
    super("This account can only read.");
    this.name = "ReadOnlyError";
  }
}

/** Display order of categories in one list: per-list overrides, else household order. */
export function listCategoryOrder(
  view: ReplicaView,
  listId: string,
  locale: "en" | "nl",
): ListCategoryOrder {
  const overrides = new Map(view.order(listId).map((o) => [o.categoryId, o]));
  const entries = view.categories
    .map((c) => {
      const o = overrides.get(c.id);
      return {
        categoryId: c.id,
        rank: o?.rank ?? c.rank,
        defaultRank: c.rank,
        overridden: Boolean(o),
        hidden: c.hidden,
        category: localizeCategory(c, locale),
      };
    })
    .sort((a, b) =>
      compareRanked(
        { id: a.categoryId, rank: a.rank },
        { id: b.categoryId, rank: b.rank },
      ),
    );
  return { categories: entries } as ListCategoryOrder;
}

export function localizeCategory(c: Category, locale: "en" | "nl"): Category {
  const name = c.label ?? c.defaultLabel?.[locale] ?? c.name;
  return name === c.name ? c : { ...c, name };
}
