import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";

import { dbNameFor, LocalDb } from "./db.js";
import {
  clearCachedSession,
  currentDbName,
  readCachedSession,
  SESSION_CACHE_KEY,
  wipeIfUserSwitched,
  writeCachedSession,
} from "./session.js";

const session = (id: string) =>
  ({
    user: { id, displayName: id, role: "editor" },
    csrfToken: "SECRET-CSRF",
  }) as never;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  window.localStorage.clear();
});

describe("local session cache", () => {
  it("never stores the CSRF token", () => {
    writeCachedSession(session("u1"));
    expect(window.localStorage.getItem(SESSION_CACHE_KEY)).not.toContain(
      "SECRET-CSRF",
    );
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(
      "SECRET-CSRF",
    );
    expect(readCachedSession()?.user.id).toBe("u1");
  });

  it("wipes the previous user's replica even after a 401 cleared the cached session", async () => {
    writeCachedSession(session("u1"));
    const db = await LocalDb.open(currentDbName("u1"));
    await db.setKv("x", 1);
    db.close();
    clearCachedSession(); // server-side logout / expired session
    await wipeIfUserSwitched("u2");
    const reopened = await LocalDb.open(
      dbNameFor(window.location.origin, "u1"),
    );
    expect(await reopened.getKv("x")).toBeUndefined();
    reopened.close();
  });

  it("keeps the replica when the same user signs in again", async () => {
    writeCachedSession(session("u1"));
    const db = await LocalDb.open(currentDbName("u1"));
    await db.setKv("x", 1);
    db.close();
    clearCachedSession();
    await wipeIfUserSwitched("u1");
    const reopened = await LocalDb.open(currentDbName("u1"));
    expect(await reopened.getKv("x")).toBe(1);
    reopened.close();
  });
});
