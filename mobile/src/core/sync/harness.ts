import { RepoError, type ListsRepository } from "../repository";
import type { AuthRefresh } from "./engine";
import type { FakeServer } from "./fakeServer";
import { SyncSession } from "./session";
import { openTestDb } from "./testDb";

export const USER = {
  id: "user-1",
  displayName: "Tester",
  role: "editor" as const,
};

export function idGenerator(prefix = 0) {
  let n = prefix;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
}

/** REST fallback that behaves like an unreachable server except for the session lookup. */
export function offlineRest(): ListsRepository {
  return new Proxy({} as ListsRepository, {
    get: (_t, prop) =>
      prop === "currentUser"
        ? async () => USER
        : async () => {
            throw new RepoError(0, "network_error", "offline");
          },
  });
}

export interface OpenOptions {
  server: FakeServer;
  profileId: string;
  dbPath?: string;
  refreshAuth?: () => Promise<AuthRefresh>;
  newId?: () => string;
  /** Signed-in user id as the app records it at login (omitted: unknown). */
  userId?: string | (() => string | null);
}

export function openSession(o: OpenOptions) {
  return SyncSession.open({
    binding: { profileId: o.profileId, baseUrl: o.server.baseUrl },
    openDb: async () => openTestDb(o.dbPath),
    transport: o.server.transport(o.profileId),
    rest: offlineRest(),
    ...(o.userId !== undefined
      ? {
          getUserId: async () =>
            typeof o.userId === "function" ? o.userId() : o.userId!,
        }
      : {}),
    refreshAuth: o.refreshAuth ?? (async () => "ok"),
    newId: o.newId ?? idGenerator(),
    engine: { random: () => 0.5, backoffBaseMs: 10, backoffMaxMs: 100 },
  });
}
