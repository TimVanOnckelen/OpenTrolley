import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from "react";

import { createRestRepository } from "../core/restRepository";
import { canEditRole } from "../core/items";
import type { CurrentUser, ListsRepository } from "../core/repository";
import { useApp } from "../state/AppProvider";

interface DataValue {
  repo: ListsRepository | null;
  profileId: string | null;
}

const DataContext = createContext<DataValue | null>(null);

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (count, error) =>
          count < 2 && (error as { status?: number }).status === 0,
        refetchOnWindowFocus: false,
        staleTime: 5_000,
      },
    },
  });
}

/**
 * Provides the repository (REST today; the offline store of issue #20 plugs in here) and a
 * query cache that is dropped whenever the active server profile changes, so data never
 * leaks across servers.
 */
export function DataProvider({
  profileId,
  children,
}: {
  profileId: string | null;
  children: ReactNode;
}) {
  const { api, signedIn } = useApp();
  const authed = profileId ? !!signedIn[profileId] : false;
  const profileApi = profileId ? api(profileId) : null;
  const repo = useMemo(
    () => (profileApi ? createRestRepository(profileApi.client) : null),
    [profileApi],
  );
  // New cache per server and per sign-in, so another account never sees stale data.
  const client = useMemo(() => makeQueryClient(), [profileId, authed]);
  useEffect(() => () => client.clear(), [client]);
  const value = useMemo(() => ({ repo, profileId }), [repo, profileId]);
  return (
    <QueryClientProvider client={client}>
      <DataContext.Provider value={value}>{children}</DataContext.Provider>
    </QueryClientProvider>
  );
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
