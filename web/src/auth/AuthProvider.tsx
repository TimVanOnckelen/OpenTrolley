import type { components, Role } from "@opentrolley/api-client";

import { Button, ErrorState, Icon, Spinner } from "@opentrolley/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import { Navigate, Outlet } from "react-router";

import {
  api,
  ApiError,
  resetApiClient,
  setCsrfToken,
  unwrap,
} from "../api/client.js";
import { useI18n } from "../i18n/index.js";
import {
  clearCachedSession,
  readCachedSession,
  wipeLocalData,
  writeCachedSession,
} from "../sync/session.js";
import { SyncProvider } from "../sync/SyncProvider.js";

type CurrentSession = components["schemas"]["CurrentSession"];

export type SessionStatus =
  "loading" | "authenticated" | "unauthenticated" | "error";

export interface SessionValue {
  status: SessionStatus;
  user: CurrentSession["user"] | null;
  role: Role | null;
  /** Editors and above may change lists and items. */
  canEdit: boolean;
  /** Re-read GET /auth/session (call after login/setup/logout). */
  refresh: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);
const SESSION_KEY = ["session"] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: SESSION_KEY,
    retry: false,
    networkMode: "always",
    // A session restored from the device (offline start) is re-verified as soon as possible.
    staleTime: (query) =>
      (query.state.data as { offline?: boolean } | null | undefined)?.offline
        ? 0
        : 5 * 60_000,
    queryFn: async (): Promise<CurrentSession | null> => {
      try {
        const session = await unwrap(api().GET("/api/v1/auth/session"));
        setCsrfToken(session.csrfToken);
        const previous = readCachedSession();
        // A different user on this device: never leave the previous user's data behind.
        if (previous && previous.user.id !== session.user.id)
          await wipeLocalData(previous.user.id).catch(() => undefined);
        writeCachedSession(session);
        return session;
      } catch (error) {
        if (error instanceof ApiError && error.status === 0) {
          // Offline: open from the cached session so the local replica stays usable.
          const cached = readCachedSession();
          if (cached) return { ...cached, offline: true } as CurrentSession;
        }
        if (error instanceof ApiError && error.status === 401) {
          clearCachedSession();
          resetApiClient();
          // Do not leak the previous user's data into the next session.
          qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "session" });
          return null;
        }
        throw error;
      }
    },
  });

  const refresh = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: SESSION_KEY });
  }, [qc]);

  const value = useMemo<SessionValue>(() => {
    const user = query.data?.user ?? null;
    const role = user?.role ?? null;
    return {
      status: query.isPending
        ? "loading"
        : query.isError
          ? "error"
          : user
            ? "authenticated"
            : "unauthenticated",
      user,
      role,
      canEdit: role === "owner" || role === "admin" || role === "editor",
      refresh,
    };
  }, [query.data, query.isPending, query.isError, refresh]);

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <AuthProvider>");
  return ctx;
}

/** Route guard: renders child routes only for a signed-in session. */
export function RequireSession() {
  const { status, refresh } = useSession();
  const { t } = useI18n();
  if (status === "loading") {
    return (
      <div className="centered">
        <Spinner label={t("common.loading")} />
      </div>
    );
  }
  if (status === "unauthenticated") return <Navigate to="/login" replace />;
  if (status === "error") {
    return (
      <ErrorState
        icon={<Icon name="alert" size={40} />}
        title={t("error.serverTitle")}
        description={t("error.serverText")}
        action={
          <Button variant="secondary" onClick={() => void refresh()}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  }
  return (
    <SyncProvider>
      <Outlet />
    </SyncProvider>
  );
}
