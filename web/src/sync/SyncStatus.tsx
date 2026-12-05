import type { OutboxEntry } from "@opentrolley/sync";
import { Button, Dialog, Icon } from "@opentrolley/ui";
import { useState } from "react";

import { useI18n, type MessageKey } from "../i18n/index.js";
import { useReplicaView, useSync, useSyncStatus } from "./SyncProvider.js";
import type { ReplicaView } from "./replica.js";

/** Human description of a queued mutation, e.g. "Add Milk". */
export function describeEntry(
  entry: OutboxEntry,
  view: ReplicaView,
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
): string {
  const m = entry.mutation;
  const payloadName =
    typeof m.payload.name === "string" ? m.payload.name : undefined;
  const name =
    payloadName ??
    (m.entity === "list"
      ? view.listsById.get(m.entityId)?.name
      : [...view.lists]
          .flatMap((l) => view.itemsOf(l.id))
          .find((i) => i.id === m.entityId)?.name) ??
    t("sync.unknownEntity");
  const key = `sync.op.${m.op}` as MessageKey;
  const known = [
    "create",
    "update",
    "move",
    "check",
    "uncheck",
    "delete",
    "restore",
    "rename",
    "archive",
    "unarchive",
  ].includes(m.op);
  return t(known ? key : "sync.op.unknown", { name });
}

export function rejectionText(
  code: string | undefined,
  t: (key: MessageKey) => string,
): string {
  const key = `sync.reject.${code ?? "other"}` as MessageKey;
  const known = [
    "insufficient_role",
    "entity_not_found",
    "list_not_found",
    "list_deleted",
    "validation_error",
    "limit_reached",
    "retries_exhausted",
  ].includes(code ?? "");
  return t(known ? key : "sync.reject.other");
}

export function RejectedEntry({ entry }: { entry: OutboxEntry }) {
  const { t } = useI18n();
  const { replica, engine } = useSync();
  const view = useReplicaView();
  const id = entry.mutation.mutationId;
  return (
    <li className="syncissue" data-testid="rejected-mutation">
      <div className="syncissue__text">
        <strong>{describeEntry(entry, view, t)}</strong>
        <span className="item__meta">{rejectionText(entry.code, t)}</span>
      </div>
      <div className="row">
        <Button
          variant="secondary"
          onClick={() => {
            void replica.retry(id).then(() => engine.request());
          }}
        >
          {t("sync.retry")}
        </Button>
        <Button variant="ghost" onClick={() => void replica.dismiss(id)}>
          {t("sync.dismiss")}
        </Button>
      </div>
    </li>
  );
}

function IssuesDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const view = useReplicaView();
  return (
    <Dialog
      open={open && view.rejected.length > 0}
      onClose={onClose}
      title={t("sync.issuesTitle")}
      closeLabel={t("common.close")}
    >
      <p>{t("sync.issuesHelp")}</p>
      <ul className="plain stack">
        {view.rejected.map((entry) => (
          <RejectedEntry key={entry.mutation.mutationId} entry={entry} />
        ))}
      </ul>
    </Dialog>
  );
}

/** Online/offline/syncing/pending status and the rejected-changes banner. */
export function SyncStatusBar() {
  const { t } = useI18n();
  const status = useSyncStatus();
  const [open, setOpen] = useState(false);
  const message =
    status.state === "offline"
      ? status.pendingCount > 0
        ? t("sync.offlinePending", { count: status.pendingCount })
        : t("sync.offline")
      : status.state === "resyncing"
        ? t("sync.resyncing")
        : status.state === "error"
          ? status.error === "auth"
            ? t("sync.authError")
            : t("sync.error")
          : status.state === "syncing"
            ? status.pendingCount > 0
              ? t("sync.pending", { count: status.pendingCount })
              : t("sync.syncing")
            : status.state === "pending"
              ? t("sync.pending", { count: status.pendingCount })
              : t("sync.synced");
  const icon =
    status.state === "offline"
      ? "alert"
      : status.state === "synced"
        ? "check"
        : "pulse";
  return (
    <div className="syncbar">
      <p
        className="syncstatus"
        role="status"
        aria-label={t("sync.label")}
        data-state={status.state}
        data-pending={status.pendingCount}
        data-testid="sync-status"
      >
        <Icon name={icon} size={16} aria-hidden="true" />
        <span>{message}</span>
      </p>
      {status.rejectedCount > 0 ? (
        <p className="notice syncbanner" role="alert">
          <span>
            {t("sync.rejectedBanner", { count: status.rejectedCount })}
          </span>
          <Button variant="secondary" onClick={() => setOpen(true)}>
            {t("sync.review")}
          </Button>
        </p>
      ) : null}
      {status.resyncedAt ? (
        <p className="hint" role="status">
          {t("sync.resynced")}
        </p>
      ) : null}
      <IssuesDialog open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

/** Per-entity marker: waiting to sync, or rejected with retry/dismiss. */
export function EntitySyncState({ entityId }: { entityId: string }) {
  const { t } = useI18n();
  const view = useReplicaView();
  const rejected = view.rejected.filter(
    (e) => e.mutation.entityId === entityId,
  );
  const pending = view.pendingIds.has(entityId);
  if (rejected.length === 0 && !pending) return null;
  return (
    <>
      {pending ? (
        <span
          className="item__sync"
          data-state="pending"
          role="img"
          aria-label={t("sync.itemPending")}
          title={t("sync.itemPending")}
        >
          <Icon name="pulse" size={14} aria-hidden="true" />
        </span>
      ) : null}
      {rejected.length > 0 ? (
        <ul className="plain item__rejected" role="alert">
          {rejected.map((entry) => (
            <RejectedEntry key={entry.mutation.mutationId} entry={entry} />
          ))}
        </ul>
      ) : null}
    </>
  );
}
