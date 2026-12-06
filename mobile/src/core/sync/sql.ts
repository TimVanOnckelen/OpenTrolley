/**
 * Minimal async SQL abstraction so the replica and outbox logic is testable without
 * the native expo-sqlite module. `createSqlDb` serializes every statement and
 * transaction on one connection (expo-sqlite transactions are not exclusive).
 */
export type SqlValue = string | number | null;
export type SqlRow = Record<string, SqlValue>;

export interface SqlExec {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqlValue[]): Promise<void>;
  all<T extends SqlRow = SqlRow>(
    sql: string,
    params?: readonly SqlValue[],
  ): Promise<T[]>;
}

export interface SqlDb extends SqlExec {
  /** Runs `fn` atomically; statements issued through `tx` are part of the transaction. */
  transaction<T>(fn: (tx: SqlExec) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Driver-level, unserialized operations. */
export interface RawSql extends SqlExec {
  close(): Promise<void>;
}

export function createSqlDb(raw: RawSql): SqlDb {
  let tail: Promise<unknown> = Promise.resolve();
  const locked = <T>(fn: () => Promise<T>): Promise<T> => {
    const result = tail.then(fn, fn);
    tail = result.catch(() => undefined);
    return result;
  };
  return {
    exec: (sql) => locked(() => raw.exec(sql)),
    run: (sql, params) => locked(() => raw.run(sql, params)),
    all: (sql, params) => locked(() => raw.all(sql, params)),
    transaction: (fn) =>
      locked(async () => {
        await raw.exec("BEGIN IMMEDIATE");
        try {
          const result = await fn(raw);
          await raw.exec("COMMIT");
          return result;
        } catch (err) {
          await raw.exec("ROLLBACK").catch(() => undefined);
          throw err;
        }
      }),
    close: () => locked(() => raw.close()),
  };
}
