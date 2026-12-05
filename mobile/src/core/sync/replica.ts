import type { Category, Item, ShoppingList } from "@opentrolley/api-client";
import type {
  OutboxEntry,
  OutboxStorage,
  SnapshotResponse,
  SyncChange,
} from "@opentrolley/sync";

import type { SqlDb, SqlExec, SqlRow } from "./sql";

/** Which server a replica belongs to; verified every time the database is opened. */
export interface ReplicaBinding {
  profileId: string;
  baseUrl: string;
}

export interface CategoryOverride {
  listId: string;
  categoryId: string;
  rank: string;
}

const SCHEMA_VERSION = 1;

const MIGRATIONS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS lists (
     id TEXT PRIMARY KEY, seq TEXT NOT NULL, deleted INTEGER NOT NULL, data TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS items (
     id TEXT PRIMARY KEY, list_id TEXT NOT NULL, seq TEXT NOT NULL,
     deleted INTEGER NOT NULL, checked INTEGER NOT NULL, data TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS items_by_list ON items (list_id);
   CREATE TABLE IF NOT EXISTS categories (
     id TEXT PRIMARY KEY, seq TEXT NOT NULL, deleted INTEGER NOT NULL, data TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS category_orders (
     id TEXT PRIMARY KEY, list_id TEXT NOT NULL, seq TEXT NOT NULL,
     deleted INTEGER NOT NULL, data TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS orders_by_list ON category_orders (list_id);
   CREATE TABLE IF NOT EXISTS outbox (pos INTEGER PRIMARY KEY, entry TEXT NOT NULL);`,
];

const META_CURSOR = "cursor";
const META_PROFILE = "profileId";
const META_BASE_URL = "baseUrl";
const META_VERSION = "schemaVersion";
const META_OWNER = "ownerUserId";
/** Meta rows that describe the signed-in user's view of the server (cleared with the data). */
const USER_SCOPED_META = ["user", "favorites", "suggestions"] as const;

const big = (s: string): bigint => {
  try {
    return BigInt(s);
  } catch {
    return 0n;
  }
};

function parse<T>(text: string | number | null | undefined): T | null {
  if (typeof text !== "string") return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null; // a corrupt row is skipped rather than crashing the app on start
  }
}

function rows<T>(list: readonly SqlRow[]): T[] {
  return list.flatMap((r) => {
    const v = parse<T>(r.data);
    return v ? [v] : [];
  });
}

/**
 * Local replica of one server profile (SYNC-01). One database file per profile; all entity
 * rows hold the canonical server representation. Unsynced local edits live only in the
 * outbox and are layered on top when reading (see overlay.ts).
 */
export class ReplicaStore {
  private constructor(
    private readonly db: SqlDb,
    readonly binding: ReplicaBinding,
  ) {}

  get profileId(): string {
    return this.binding.profileId;
  }

  static async open(db: SqlDb, binding: ReplicaBinding): Promise<ReplicaStore> {
    for (const sql of MIGRATIONS) await db.exec(sql);
    const store = new ReplicaStore(db, binding);
    const [profileId, baseUrl] = await Promise.all([
      store.getMeta(META_PROFILE),
      store.getMeta(META_BASE_URL),
    ]);
    if (
      (profileId !== null && profileId !== binding.profileId) ||
      (baseUrl !== null && baseUrl !== binding.baseUrl)
    ) {
      await db.close();
      throw new Error("This replica belongs to a different server profile.");
    }
    await store.setMeta(META_PROFILE, binding.profileId);
    await store.setMeta(META_BASE_URL, binding.baseUrl);
    await store.setMeta(META_VERSION, String(SCHEMA_VERSION));
    return store;
  }

  close(): Promise<void> {
    return this.db.close();
  }

  // --- key/value metadata (cursor, device id, cached user, favorites, ...) ---

  async getMeta(key: string): Promise<string | null> {
    const [row] = await this.db.all<{ value: string }>(
      "SELECT value FROM meta WHERE key = ?",
      [key],
    );
    return row?.value ?? null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.db.run(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [key, value],
    );
  }

  async removeMeta(key: string): Promise<void> {
    await this.db.run("DELETE FROM meta WHERE key = ?", [key]);
  }

  async getJson<T>(key: string): Promise<T | null> {
    return parse<T>(await this.getMeta(key));
  }

  setJson(key: string, value: unknown): Promise<void> {
    return this.setMeta(key, JSON.stringify(value));
  }

  /** Null until the first snapshot arrived: the replica has never held server data. */
  getCursor(): Promise<string | null> {
    return this.getMeta(META_CURSOR);
  }

  // --- writes from the server -------------------------------------------------

  /** Applies pulled/pushed canonical entities (idempotent; an older serverSeq never overwrites a newer row). */
  async applyChanges(
    changes: readonly SyncChange[],
    cursor?: string,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const change of changes) await this.upsert(tx, change, true);
      if (cursor !== undefined) await this.setMetaIn(tx, META_CURSOR, cursor);
    });
  }

  /** The user whose unsynced work and server data this replica holds (null: not yet known). */
  getOwner(): Promise<string | null> {
    return this.getMeta(META_OWNER);
  }

  setOwner(userId: string): Promise<void> {
    return this.setMeta(META_OWNER, userId);
  }

  /**
   * Drops every server-derived row and the cursor (a different user signed in). The outbox
   * and owner are kept: the previous user's unsynced work is not lost until they confirm.
   */
  async wipeServerData(): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const table of ["lists", "items", "categories", "category_orders"])
        await tx.run(`DELETE FROM ${table}`);
      for (const key of [META_CURSOR, ...USER_SCOPED_META])
        await tx.run("DELETE FROM meta WHERE key = ?", [key]);
    });
  }

  /** Replaces all server data (410 resync / first sync). The outbox is untouched. */
  async replaceSnapshot(snapshot: SnapshotResponse): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const table of ["lists", "items", "categories", "category_orders"])
        await tx.run(`DELETE FROM ${table}`);
      for (const c of [
        ...snapshot.lists,
        ...snapshot.items,
        ...snapshot.categories,
        ...snapshot.listCategoryOrders,
      ])
        await this.upsert(tx, c, false);
      await this.setMetaIn(tx, META_CURSOR, snapshot.cursor);
    });
  }

  private async setMetaIn(tx: SqlExec, key: string, value: string) {
    await tx.run(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [key, value],
    );
  }

  private async upsert(
    tx: SqlExec,
    change: SyncChange,
    guardStale: boolean,
  ): Promise<void> {
    const table = TABLES[change.entity];
    if (!table) return; // unknown entity from a newer server: ignore
    if (guardStale) {
      const [existing] = await tx.all<{ seq: string }>(
        `SELECT seq FROM ${table} WHERE id = ?`,
        [change.id],
      );
      if (existing && big(existing.seq) > big(change.serverSeq)) return;
    }
    const data = JSON.stringify(change.data);
    const deleted = change.deleted ? 1 : 0;
    const d = change.data;
    switch (change.entity) {
      case "item":
        await tx.run(
          `INSERT INTO items (id, list_id, seq, deleted, checked, data) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET list_id = excluded.list_id, seq = excluded.seq,
             deleted = excluded.deleted, checked = excluded.checked, data = excluded.data`,
          [
            change.id,
            String(d.listId ?? ""),
            change.serverSeq,
            deleted,
            d.checked === true ? 1 : 0,
            data,
          ],
        );
        break;
      case "listCategoryOrder":
        await tx.run(
          `INSERT INTO category_orders (id, list_id, seq, deleted, data) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET list_id = excluded.list_id, seq = excluded.seq,
             deleted = excluded.deleted, data = excluded.data`,
          [change.id, String(d.listId ?? ""), change.serverSeq, deleted, data],
        );
        break;
      default:
        await tx.run(
          `INSERT INTO ${table} (id, seq, deleted, data) VALUES (?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET seq = excluded.seq, deleted = excluded.deleted, data = excluded.data`,
          [change.id, change.serverSeq, deleted, data],
        );
    }
  }

  // --- reads ---------------------------------------------------------------------

  async lists(): Promise<ShoppingList[]> {
    return rows<ShoppingList>(
      await this.db.all("SELECT data FROM lists WHERE deleted = 0"),
    );
  }

  /** Non-deleted items of one list, or of every list. */
  async items(listId?: string): Promise<Item[]> {
    return rows<Item>(
      listId === undefined
        ? await this.db.all("SELECT data FROM items WHERE deleted = 0")
        : await this.db.all(
            "SELECT data FROM items WHERE deleted = 0 AND list_id = ?",
            [listId],
          ),
    );
  }

  async categories(): Promise<Category[]> {
    return rows<Category>(
      await this.db.all("SELECT data FROM categories WHERE deleted = 0"),
    );
  }

  async categoryOverrides(listId: string): Promise<CategoryOverride[]> {
    return rows<CategoryOverride>(
      await this.db.all(
        "SELECT data FROM category_orders WHERE deleted = 0 AND list_id = ?",
        [listId],
      ),
    );
  }

  // --- outbox persistence (SYNC-02) ------------------------------------------------

  outboxStorage(): OutboxStorage {
    return {
      load: async () =>
        rows<OutboxEntry>(
          await this.db.all("SELECT entry AS data FROM outbox ORDER BY pos"),
        ),
      save: async (entries) => {
        await this.db.transaction(async (tx) => {
          await tx.run("DELETE FROM outbox");
          let pos = 0;
          for (const entry of entries)
            await tx.run("INSERT INTO outbox (pos, entry) VALUES (?, ?)", [
              pos++,
              JSON.stringify(entry),
            ]);
        });
      },
    };
  }
}

const TABLES: Record<SyncChange["entity"], string> = {
  item: "items",
  list: "lists",
  category: "categories",
  listCategoryOrder: "category_orders",
};

/** Counts unsynced (pending or rejected) outbox entries of a database without a full store. */
export async function countOutbox(
  db: SqlDb,
): Promise<{ pending: number; rejected: number }> {
  const result = { pending: 0, rejected: 0 };
  try {
    for (const r of await db.all<{ entry: string }>(
      "SELECT entry FROM outbox",
    )) {
      const e = parse<OutboxEntry>(r.entry);
      if (e?.state === "rejected") result.rejected++;
      else if (e) result.pending++;
    }
  } catch {
    /* no outbox table yet: nothing unsynced */
  }
  return result;
}
