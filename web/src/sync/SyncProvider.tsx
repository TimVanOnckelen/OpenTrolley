import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { Button, Spinner } from "@opentrolley/ui";

import { useSession } from "../auth/AuthProvider.js";
import { useI18n } from "../i18n/index.js";
import { SyncEngine, type SyncStatus, type Transport } from "./engine.js";
import { Replica, type ReplicaView } from "./replica.js";
import { currentDbName } from "./session.js";
import { restTransport } from "./transport.js";
import { RealtimeClient, wsUrl } from "./ws.js";

interface SyncContextValue {
  replica: Replica;
  engine: SyncEngine;
}

const SyncContext = createContext<SyncContextValue | null>(null);

export interface SyncProviderProps {
  children: ReactNode;
  /** Test hooks. */
  transport?: Transport;
  realtime?: boolean;
}

/** Opens the user's local replica and runs the sync engine and WebSocket hints. */
export function SyncProvider({
  children,
  transport,
  realtime,
}: SyncProviderProps) {
  const session = useSession();
  const qc = useQueryClient();
  const { t } = useI18n();
  const userId = session.user?.id ?? null;
  const userName = session.user?.displayName ?? "";
  const [value, setValue] = useState<SyncContextValue | null>(null);
  const [failed, setFailed] = useState(false);
  const useRealtime = realtime ?? import.meta.env.MODE !== "test";

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    setFailed(false);
    void Replica.open(currentDbName(userId), { id: userId, name: userName })
      .then((replica) => {
        if (cancelled) {
          replica.close();
          return;
        }
        const engine = new SyncEngine(replica, transport ?? restTransport(), {
          onUnauthorized: () =>
            void qc.invalidateQueries({ queryKey: ["session"] }),
        });
        const rt = useRealtime
          ? new RealtimeClient({
              url: wsUrl(),
              onHint: () => engine.request(),
              onConnected: (c) => engine.setRealtime(c),
              onAuthLost: () =>
                void qc.invalidateQueries({ queryKey: ["session"] }),
            })
          : undefined;
        engine.start();
        rt?.start();
        setValue({ replica, engine });
        cleanup = () => {
          rt?.stop();
          engine.stop();
          replica.close();
        };
      })
      .catch((error: unknown) => {
        // Without a replica the app cannot render: show why instead of spinning forever.
        console.error("Could not open the local replica", error);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      cleanup?.();
      setValue(null);
    };
  }, [userId, userName, qc, transport, useRealtime]);

  useEffect(() => {
    if (value) value.replica.readOnly = !session.canEdit;
  }, [value, session.canEdit]);

  if (!value && failed) {
    return (
      <div className="centered" role="alert">
        <p>{t("sync.openFailed")}</p>
        <Button onClick={() => window.location.reload()}>
          {t("common.retry")}
        </Button>
      </div>
    );
  }

  if (!value) {
    return (
      <div className="centered">
        <Spinner label={t("common.loading")} />
      </div>
    );
  }
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error("useSync must be used inside <SyncProvider>");
  return ctx;
}

/** The local replica view (server state + pending changes), re-rendering on change. */
export function useReplicaView(): ReplicaView {
  const { replica } = useSync();
  return useSyncExternalStore(replica.subscribe, replica.getView);
}

export type SyncState =
  "offline" | "syncing" | "error" | "pending" | "synced" | "resyncing";

export interface SyncSummary extends SyncStatus {
  pendingCount: number;
  rejectedCount: number;
  state: SyncState;
}

export function useSyncStatus(): SyncSummary {
  const { engine } = useSync();
  const status = useSyncExternalStore(engine.subscribe, engine.getStatus);
  const view = useReplicaView();
  const rejectedCount = view.rejected.length;
  const pendingCount = view.pendingCount;
  const state: SyncState = !status.online
    ? "offline"
    : status.resyncing
      ? "resyncing"
      : status.error
        ? "error"
        : status.syncing
          ? "syncing"
          : pendingCount > 0
            ? "pending"
            : "synced";
  return useMemo(
    () => ({ ...status, pendingCount, rejectedCount, state }),
    [status, pendingCount, rejectedCount, state],
  );
}
