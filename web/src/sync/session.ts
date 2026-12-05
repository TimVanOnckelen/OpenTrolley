/**
 * Remembers the signed-in user across restarts so the app can open offline,
 * and wipes local data on sign-out or user switch (SYNC-15).
 */
import type { components } from "@opentrolley/api-client";

import { dbNameFor, LocalDb } from "./db.js";

type CurrentSession = components["schemas"]["CurrentSession"];

export const SESSION_CACHE_KEY = "opentrolley.session";

export type CachedSession = Omit<CurrentSession, "csrfToken">;

export function readCachedSession(): CachedSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedSession;
    return parsed?.user?.id ? parsed : null;
  } catch {
    return null;
  }
}

export function writeCachedSession(session: CurrentSession): void {
  try {
    const { csrfToken: _csrf, ...rest } = session;
    void _csrf;
    window.localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(rest));
  } catch {
    // storage unavailable: the app just cannot start offline
  }
}

export function clearCachedSession(): void {
  try {
    window.localStorage.removeItem(SESSION_CACHE_KEY);
  } catch {
    // ignore
  }
}

export const currentDbName = (userId: string): string =>
  dbNameFor(window.location.origin, userId);

/** Deletes the replica (including the outbox) of one user on this origin. */
export async function wipeLocalData(userId: string): Promise<void> {
  await LocalDb.destroy(currentDbName(userId));
}

/** Deletes cached credentials/session info and the replica. */
export async function wipeEverything(userId: string): Promise<void> {
  clearCachedSession();
  await wipeLocalData(userId);
}
