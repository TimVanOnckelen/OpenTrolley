import { DatabaseSync } from "node:sqlite";

import { createSqlDb, type SqlDb, type SqlRow } from "./sql";

/** Real SQLite (node:sqlite, in memory or file) behind the same adapter used on device. Tests only. */
export function openTestDb(path = ":memory:"): SqlDb {
  const db = new DatabaseSync(path);
  return createSqlDb({
    async exec(sql) {
      db.exec(sql);
    },
    async run(sql, params = []) {
      db.prepare(sql).run(...params);
    },
    async all<T extends SqlRow>(
      sql: string,
      params: readonly (string | number | null)[] = [],
    ) {
      return db.prepare(sql).all(...params) as unknown as T[];
    },
    async close() {
      db.close();
    },
  });
}
