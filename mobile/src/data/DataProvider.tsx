import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { canEditRole } from "../core/items";
import type { CurrentUser, ListsRepository } from "../core/repository";
import type { SyncSession } from "../core/sync/session";
import {
  openProfileSession,
  replicaExists,
  syncManager,
  useSyncLifecycle,
} from "../platform/syncRuntime";
import { useApp } from "../state/AppProvider";

interface DataValue {
  repo: ListsRepository | null;
  profileId: string | null;
  session: SyncSession | null;
  /** True while deciding whether a local replica exists / opening it. */
  resolving: boolean;
}

const DataContext = createContext<DataValue | null>(null);

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      // Data comes from the local replica, so queries and writes must run offline too.
      queries: {
        networkMode: "always",
        retry: (count, error) =>
          count < 2 && (error as { status?: number }).status === 0,
        refetchOnWindowFocus: false,
        staleTime: 5_000,
      },
      mutations: { networkMode: "always" },
    },
  });
}

/** Query keys that are backed by the replica and refetched when synchronized data changes. */
const REPLICA_KEYS = new Set([
  "lists",
  "list",
  "items",
  "categories",
  "category-order",
  "current-user",
  "suggestions",
  "favorites",
]);

/**
 * Provides the offline repository of the active profile (SQLite replica + outbox + sync engine)
 * and a query cache that is dropped whenever the active server profile changes, so data never
 * leaks across servers. The session stays open while signed out when a replica exists, so
 * cached lists remain readable (read-only) after a token expiry.
 */
export function DataProvider({
  profileId,
  children,
}: {
  profileId: string | null;
  children: ReactNode;
}) {
  const { api, tokens, signedIn, profiles } = useApp();
  const profile = profiles.find((p) => p.id === profileId);
  const authed = profileId ? !!signedIn[profileId] : false;
  const [resolving, setResolving] = useState(true);
  const active = useSyncExternalStore(
    syncManager.subscribe,
    syncManager.getActive,
  );
  const session =
    active && profile && active.profileId === profile.id ? active : null;

  useEffect(() => {
    let cancelled = false;
    setResolving(true);
    void (async () => {
      try {
        const wanted =
          !!profile && (authed || (await replicaExists(profile.id)));
        if (cancelled) return;
        if (!profile || !wanted) {
          await syncManager.activate(null, () =>
            Promise.reject(new Error("no session")),
          );
          return;
        }
        await syncManager.activate(
          { profileId: profile.id, baseUrl: profile.url },
          () =>
            openProfileSession(
              profile,
              api(profile.id),
              tokens(profile.id),
              () => randomUUID(),
            ),
        );
      } catch {
        // Opening failed (e.g. storage error): no session, the screens show the error state.
      } finally {
        if (!cancelled) setResolving(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [profile?.id, profile?.url, authed]);

  // Token state to the engine: signed out blocks syncing and makes edits read-only.
  useEffect(() => {
    session?.setAuthenticated(authed);
  }, [session, authed]);
  useSyncLifecycle(session);

  // New cache per server and per session, so another account never sees stale data.
  const client = useMemo(() => makeQueryClient(), [profileId, session]);
  useEffect(() => () => client.clear(), [client]);
  useEffect(() => {
    if (!session) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = session.engine.onData(() => {
      clearTimeout(timer);
      timer = setTimeout(
        () =>
          void client.invalidateQueries({
            predicate: (q) => REPLICA_KEYS.has(String(q.queryKey[0])),
          }),
        50,
      );
    });
    return () => {
      clearTimeout(timer);
      off();
    };
  }, [session, client]);

  const value = useMemo(
    () => ({
      repo: session?.repo ?? null,
      profileId,
      session,
      resolving,
    }),
    [session, profileId, resolving],
  );
  return (
    <QueryClientProvider client={client}>
      <DataContext.Provider value={value}>{children}</DataContext.Provider>
    </QueryClientProvider>
  );
}

/** The active sync session, or null (no server, signed out without a replica, still opening). */
export function useSyncSession(): {
  session: SyncSession | null;
  resolving: boolean;
} {
  const ctx = useContext(DataContext);
  return { session: ctx?.session ?? null, resolving: ctx?.resolving ?? true };
}

export function useRepo(): ListsRepository {
  const ctx = useContext(DataContext);
  if (!ctx?.repo) {
    // Screens are wrapped in <RequireData>, so this is a programming error.
    throw new Error(
      "useRepo needs <DataProvider> with an active, signed-in server",
    );
  }
  return ctx.repo;
}

export interface SessionUser {
  user: CurrentUser | null;
  /** Editors and above may change lists and items. */
  canEdit: boolean;
  isLoading: boolean;
}

export function useSessionUser(): SessionUser {
  const repo = useRepo();
  const q = useQuery({
    queryKey: ["current-user"],
    queryFn: () => repo.currentUser(),
    staleTime: 60_000,
  });
  const user = q.data ?? null;
  return {
    user,
    canEdit: canEditRole(user?.role),
    isLoading: q.isPending,
  };
}
