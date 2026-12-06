import NetInfo from "@react-native-community/netinfo";
import * as SQLite from "expo-sqlite";
import { useEffect } from "react";
import { AppState } from "react-native";

import type { ProfileApi } from "../core/api";
import { AuthError, type TokenManager } from "../core/auth";
import { profileKey } from "../core/namespacing";
import type { ServerProfile } from "../core/profiles";
import { createRestRepository } from "../core/restRepository";
import { createRestSyncTransport } from "../core/sync/transport";
import { countOutbox } from "../core/sync/replica";
import { SyncManager, SyncSession } from "../core/sync/session";
import { createSqlDb, type SqlDb } from "../core/sync/sql";
import type { WebSocketLike, WsAuth } from "../core/sync/ws";
import { kvStore } from "./storage";

/** The single active sync session of the app (one server profile at a time). */
export const syncManager = new SyncManager();

const dbName = (profileId: string) => `opentrolley-${profileId}.db`;

/** Opens the replica database of one profile (a separate file per profile). */
export async function openReplicaDb(profileId: string): Promise<SqlDb> {
  const db = await SQLite.openDatabaseAsync(dbName(profileId));
  await db.execAsync("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
  return createSqlDb({
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params = []) => {
      await db.runAsync(sql, [...params]);
    },
    all: async <T extends Record<string, string | number | null>>(
      sql: string,
      params: readonly (string | number | null)[] = [],
    ) => await db.getAllAsync<T>(sql, [...params]),
    close: () => db.closeAsync(),
  });
}

const markerKey = (profileId: string) => profileKey(profileId, "replica");
const userKey = (profileId: string) => profileKey(profileId, "replica", "user");

/** Remembers who signed in on this profile (the replica is bound to that user). */
export function rememberSignedInUser(
  profileId: string,
  userId: string,
): Promise<void> {
  return kvStore.setItem(userKey(profileId), userId);
}

export async function replicaExists(profileId: string): Promise<boolean> {
  return (await kvStore.getItem(markerKey(profileId))) === "1";
}

export function openProfileSession(
  profile: ServerProfile,
  api: ProfileApi,
  tokens: TokenManager,
  newId: () => string,
): Promise<SyncSession> {
  const binding = { profileId: profile.id, baseUrl: profile.url };
  return (async () => {
    await kvStore.setItem(markerKey(profile.id), "1");
    return SyncSession.open({
      binding,
      openDb: openReplicaDb,
      transport: createRestSyncTransport(binding, api.client),
      rest: createRestRepository(api.client),
      newId,
      getUserId: () => kvStore.getItem(userKey(profile.id)),
      refreshAuth: async () => {
        try {
          await tokens.refresh();
          return "ok";
        } catch (err) {
          return err instanceof AuthError && err.code === "signed_out"
            ? "signed_out"
            : "unavailable";
        }
      },
      realtime: {
        create: (url, protocols) =>
          new WebSocket(url, protocols) as unknown as WebSocketLike,
        getToken: async (): Promise<WsAuth> => {
          try {
            return { ok: true, token: await tokens.getAccessToken() };
          } catch (err) {
            return {
              ok: false,
              reason:
                err instanceof AuthError && err.code === "signed_out"
                  ? "signed_out"
                  : "unavailable",
            };
          }
        },
      },
    });
  })();
}

/** Number of unsynced (pending or rejected) local changes of a profile, active or not. */
export async function unsyncedCount(profileId: string): Promise<number> {
  const active = syncManager.active;
  if (active?.profileId === profileId) return active.engine.unsyncedCount();
  if (!(await replicaExists(profileId))) return 0;
  const db = await openReplicaDb(profileId);
  try {
    const c = await countOutbox(db);
    return c.pending + c.rejected;
  } finally {
    await db.close();
  }
}

/** Closes and deletes the replica (sign-out, server removal). The caller has warned about unsynced work. */
export async function discardReplica(profileId: string): Promise<void> {
  await syncManager.release(profileId);
  await kvStore.removeItem(markerKey(profileId));
  await kvStore.removeItem(userKey(profileId));
  await SQLite.deleteDatabaseAsync(dbName(profileId)).catch(() => undefined);
}

/**
 * Foreground/background and connectivity events for the active session: the socket closes in
 * the background, and everything pulls again on foreground and when the network returns.
 */
export function useSyncLifecycle(session: SyncSession | null): void {
  useEffect(() => {
    if (!session) return;
    session.setForeground(AppState.currentState === "active");
    const appSub = AppState.addEventListener("change", (state) =>
      session.setForeground(state === "active"),
    );
    let first = true;
    const unsubscribeNet = NetInfo.addEventListener((net) => {
      const reachable =
        net.isConnected !== false && net.isInternetReachable !== false;
      if (first) {
        first = false;
        if (reachable) return; // the session already syncs on start
      }
      session.setNetwork(reachable);
    });
    return () => {
      appSub.remove();
      unsubscribeNet();
    };
  }, [session]);
}
