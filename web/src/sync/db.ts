/**
 * Durable local replica storage (SYNC-01, SYNC-02): one IndexedDB database per
 * server origin and user. Holds the last known server state of lists, items,
 * categories and per-list category order, the sync cursor, the persistent
 * outbox and small caches (favorites/suggestions).
 */
import type { OutboxEntry, OutboxStorage } from "@opentrolley/sync";
import { deleteDB, openDB, type IDBPDatabase } from "idb";

export const DB_PREFIX = "opentrolley:";
const VERSION = 1;

export type EntityStore = "lists" | "items" | "categories" | "orders";
export const ENTITY_STORES: readonly EntityStore[] = [
  "lists",
  "items",
  "categories",
  "orders",
];

export type StoredEntities = Record<EntityStore, Record<string, unknown>[]>;

export const dbNameFor = (origin: string, userId: string): string =>
  `${DB_PREFIX}${origin}:${userId}`;

export interface LocalSnapshot extends StoredEntities {
  cursor: string | null;
  deviceId: string | null;
  outbox: OutboxEntry[];
}

type OutboxRow = OutboxEntry & { _pos: number };

export interface Batch {
  put?: Partial<Record<EntityStore, { key: string; value: object }[]>>;
  remove?: Partial<Record<EntityStore, string[]>>;
  clear?: boolean;
  cursor?: string;
}

export class LocalDb {
  private constructor(
    readonly name: string,
    private readonly db: IDBPDatabase,
  ) {
    // Let a wipe (deleteDatabase) proceed even while this tab holds the db open.
    db.addEventListener("versionchange", () => db.close());
  }

  static async open(name: string): Promise<LocalDb> {
    const db = await openDB(name, VERSION, {
      upgrade(database) {
        database.createObjectStore("meta");
        database.createObjectStore("kv");
        for (const store of ENTITY_STORES)
          database.createObjectStore(store, { keyPath: "_key" });
        database.createObjectStore("outbox", { keyPath: "_pos" });
      },
    });
    return new LocalDb(name, db);
  }

  static async destroy(name: string): Promise<void> {
    await deleteDB(name);
  }

  close(): void {
    this.db.close();
  }

  private async loadOutbox(): Promise<OutboxEntry[]> {
    const rows = (await this.db.getAll("outbox")) as OutboxRow[];
    return rows
      .sort((a, b) => a._pos - b._pos)
      .map(({ _pos, ...entry }) => {
        void _pos;
        return entry as OutboxEntry;
      });
  }

  async load(): Promise<LocalSnapshot> {
    const entities = {} as StoredEntities;
    for (const store of ENTITY_STORES) {
      const rows = (await this.db.getAll(store)) as Record<string, unknown>[];
      entities[store] = rows.map(({ _key, ...rest }) => {
        void _key;
        return rest;
      });
    }
    const cursor = (await this.db.get("meta", "cursor")) as string | undefined;
    const deviceId = (await this.db.get("meta", "deviceId")) as
      string | undefined;
    return {
      ...entities,
      cursor: cursor ?? null,
      deviceId: deviceId ?? null,
      outbox: await this.loadOutbox(),
    };
  }

  /** Writes changed/removed entity rows and the cursor in one transaction. */
  async applyBatch(batch: Batch): Promise<void> {
    const tx = this.db.transaction([...ENTITY_STORES, "meta"], "readwrite");
    if (batch.clear)
      for (const store of ENTITY_STORES) await tx.objectStore(store).clear();
    for (const store of ENTITY_STORES) {
      for (const key of batch.remove?.[store] ?? [])
        await tx.objectStore(store).delete(key);
      for (const row of batch.put?.[store] ?? [])
        await tx.objectStore(store).put({ ...row.value, _key: row.key });
    }
    if (batch.cursor !== undefined)
      await tx.objectStore("meta").put(batch.cursor, "cursor");
    await tx.done;
  }

  async setDeviceId(id: string): Promise<void> {
    await this.db.put("meta", id, "deviceId");
  }

  async getKv<T>(key: string): Promise<T | undefined> {
    return (await this.db.get("kv", key)) as T | undefined;
  }

  async setKv(key: string, value: unknown): Promise<void> {
    await this.db.put("kv", value, key);
  }

  /** Outbox persistence: the whole list is rewritten atomically, order preserved. */
  outboxStorage(): OutboxStorage {
    return {
      load: () => this.loadOutbox(),
      save: async (entries) => {
        const tx = this.db.transaction("outbox", "readwrite");
        await tx.store.clear();
        let pos = 0;
        for (const entry of entries)
          await tx.store.put({ ...structuredClone(entry), _pos: pos++ });
        await tx.done;
      },
    };
  }
}
