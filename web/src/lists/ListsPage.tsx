import type { ShoppingList } from "@opentrolley/api-client";
import {
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  Skeleton,
  TextField,
  useToast,
} from "@opentrolley/ui";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";

import {
  useCreateList,
  useDeleteList,
  useListAction,
  useLists,
  useMoveList,
  useRenameList,
  type ListStatus,
} from "../api/hooks.js";
import { useSession } from "../auth/AuthProvider.js";
import { useI18n } from "../i18n/index.js";
import { RenameDialog } from "../list/ListDetailPage.js";
import { placementFor, stepPlacement, useDragReorder } from "../lib/reorder.js";

export function ListsPage() {
  const { t } = useI18n();
  const toast = useToast();
  const { canEdit } = useSession();
  const [status, setStatus] = useState<ListStatus>("active");
  const lists = useLists(status);
  const create = useCreateList();
  const rename = useRenameList();
  const move = useMoveList();
  const archive = useListAction("archive");
  const unarchive = useListAction("unarchive");
  const restore = useListAction("restore");
  const del = useDeleteList();

  const [createOpen, setCreateOpen] = useState(false);
  const [renaming, setRenaming] = useState<ShoppingList | null>(null);
  const [deleting, setDeleting] = useState<ShoppingList | null>(null);
  const [reorder, setReorder] = useState(false);

  const data = lists.data ?? [];
  const ids = data.map((l) => l.id);
  const rowProps = useDragReorder(canEdit && reorder, (dragged, target) => {
    const placement = placementFor(ids, dragged, target);
    if (placement) move.mutate({ id: dragged, ...placement });
  });

  function archiveList(list: ShoppingList) {
    archive.mutate(list.id, {
      onSuccess: () =>
        toast.show({
          message: t("lists.archived", { name: list.name }),
          action: {
            label: t("common.undo"),
            onClick: () => unarchive.mutate(list.id),
          },
        }),
    });
  }

  function unarchiveList(list: ShoppingList) {
    unarchive.mutate(list.id, {
      onSuccess: () =>
        toast.show({
          message: t("lists.unarchived", { name: list.name }),
          tone: "success",
        }),
    });
  }

  function confirmDelete(list: ShoppingList) {
    del.mutate(list.id, {
      onSuccess: () => {
        setDeleting(null);
        toast.show({
          message: t("lists.deleted", { name: list.name }),
          duration: 10_000,
          action: {
            label: t("common.undo"),
            onClick: () => restore.mutate(list.id),
          },
        });
      },
    });
  }

  return (
    <>
      <header className="page-header">
        <h1>{t("lists.title")}</h1>
        {canEdit ? (
          <Button
            startIcon={<Icon name="plus" size={20} />}
            onClick={() => setCreateOpen(true)}
          >
            {t("lists.create")}
          </Button>
        ) : null}
      </header>

      {!canEdit ? (
        <p className="notice" role="note">
          {t("lists.viewerNote")}
        </p>
      ) : null}

      <div className="toolbar">
        <div role="group" aria-label={t("lists.tabs")} className="segmented">
          {(["active", "archived"] as const).map((s) => (
            <Button
              key={s}
              variant={status === s ? "primary" : "secondary"}
              aria-pressed={status === s}
              onClick={() => {
                setStatus(s);
                setReorder(false);
              }}
            >
              {t(`lists.tab.${s}`)}
            </Button>
          ))}
        </div>
        {canEdit && status === "active" && data.length > 1 ? (
          <Button
            variant={reorder ? "primary" : "ghost"}
            aria-pressed={reorder}
            startIcon={<Icon name="grip" size={18} />}
            onClick={() => setReorder((r) => !r)}
          >
            {reorder ? t("lists.reorderDone") : t("lists.reorder")}
          </Button>
        ) : null}
      </div>
      {reorder ? <p className="hint">{t("lists.dragHint")}</p> : null}

      <div className="section" aria-live="polite" aria-busy={lists.isPending}>
        {lists.isPending ? (
          <div className="stack">
            <Skeleton height="4.5rem" />
            <Skeleton height="4.5rem" />
            <Skeleton height="4.5rem" />
          </div>
        ) : null}
        {lists.isError ? (
          <ErrorState
            icon={<Icon name="alert" size={40} />}
            title={t("lists.errorTitle")}
            description={t("lists.errorText")}
            action={
              <Button variant="secondary" onClick={() => void lists.refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : null}
        {lists.isSuccess && data.length === 0 ? (
          <EmptyState
            icon={<Icon name="list" size={40} />}
            title={
              status === "active"
                ? t("lists.emptyTitle")
                : t("lists.emptyArchivedTitle")
            }
            description={
              status === "active"
                ? canEdit
                  ? t("lists.emptyText")
                  : t("lists.viewerNote")
                : t("lists.emptyArchivedText")
            }
            action={
              status === "active" && canEdit ? (
                <Button
                  startIcon={<Icon name="plus" size={20} />}
                  onClick={() => setCreateOpen(true)}
                >
                  {t("lists.create")}
                </Button>
              ) : undefined
            }
          />
        ) : null}
        {lists.isSuccess && data.length > 0 ? (
          <ul className="cards cards--lists">
            {data.map((list, index) => {
              const total = list.itemCount ?? 0;
              const done = list.checkedCount ?? 0;
              return (
                <li key={list.id} className="listcard" {...rowProps(list.id)}>
                  <Link className="listcard__main" to={`/lists/${list.id}`}>
                    <strong>{list.name}</strong>
                    <span>
                      {t("lists.itemCount", { count: total })}
                      {total > 0
                        ? ` · ${t("lists.progress", { done, total })}`
                        : ""}
                    </span>
                  </Link>
                  {canEdit ? (
                    <div className="listcard__actions">
                      {reorder ? (
                        <>
                          <IconButton
                            label={t("lists.moveUp", { name: list.name })}
                            icon={<Icon name="up" size={18} />}
                            disabled={index === 0}
                            onClick={() => {
                              const p = stepPlacement(ids, list.id, -1);
                              if (p) move.mutate({ id: list.id, ...p });
                            }}
                          />
                          <IconButton
                            label={t("lists.moveDown", { name: list.name })}
                            icon={<Icon name="down" size={18} />}
                            disabled={index === data.length - 1}
                            onClick={() => {
                              const p = stepPlacement(ids, list.id, 1);
                              if (p) move.mutate({ id: list.id, ...p });
                            }}
                          />
                        </>
                      ) : (
                        <>
                          <IconButton
                            label={`${t("common.rename")}: ${list.name}`}
                            icon={<Icon name="edit" size={18} />}
                            onClick={() => setRenaming(list)}
                          />
                          <IconButton
                            label={`${t(status === "active" ? "lists.archive" : "lists.unarchive")}: ${list.name}`}
                            icon={<Icon name="archive" size={18} />}
                            onClick={() =>
                              status === "active"
                                ? archiveList(list)
                                : unarchiveList(list)
                            }
                          />
                          <IconButton
                            label={`${t("common.delete")}: ${list.name}`}
                            icon={<Icon name="trash" size={18} />}
                            onClick={() => setDeleting(list)}
                          />
                        </>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      <CreateDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        pending={create.isPending}
        onCreate={(name) =>
          create.mutate(name, { onSuccess: () => setCreateOpen(false) })
        }
      />
      <RenameDialog
        open={renaming !== null}
        name={renaming?.name ?? ""}
        pending={rename.isPending}
        onClose={() => setRenaming(null)}
        onSave={(name) =>
          renaming &&
          rename.mutate(
            { id: renaming.id, name },
            { onSuccess: () => setRenaming(null) },
          )
        }
      />
      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t("lists.deleteTitle")}
        closeLabel={t("common.close")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="danger"
              loading={del.isPending}
              loadingLabel={t("common.loading")}
              onClick={() => deleting && confirmDelete(deleting)}
            >
              {t("common.delete")}
            </Button>
          </>
        }
      >
        <p>{t("lists.deleteText", { name: deleting?.name ?? "" })}</p>
      </Dialog>
    </>
  );
}

function CreateDialog({
  open,
  onClose,
  onCreate,
  pending,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string) => void;
  pending: boolean;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreate(trimmed);
    setName("");
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("lists.createTitle")}
      closeLabel={t("common.close")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            form="create-list-form"
            loading={pending}
            loadingLabel={t("common.loading")}
          >
            {t("common.create")}
          </Button>
        </>
      }
    >
      <form id="create-list-form" onSubmit={submit}>
        <TextField
          label={t("lists.createName")}
          value={name}
          maxLength={100}
          required
          autoComplete="off"
          onChange={(e) => setName(e.target.value)}
        />
      </form>
    </Dialog>
  );
}
