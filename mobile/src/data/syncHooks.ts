import { useSyncExternalStore } from "react";

import type { SyncStatus } from "../core/sync/engine";
import { useSyncSession } from "./DataProvider";

const IDLE: SyncStatus = {
  online: true,
  syncing: false,
  pending: 0,
  rejected: [],
  pendingIds: new Set(),
  rejectedIds: new Set(),
  blocked: null,
  resyncedAt: null,
  lastSyncAt: null,
  retryAt: null,
};

const noopSubscribe = () => () => undefined;

/** Live sync state of the active profile (pending/rejected/resync/blocked). */
export function useSyncStatus(): SyncStatus {
  const { session } = useSyncSession();
  return useSyncExternalStore(
    session ? session.engine.subscribe.bind(session.engine) : noopSubscribe,
    () => session?.engine.getStatus() ?? IDLE,
  );
}
