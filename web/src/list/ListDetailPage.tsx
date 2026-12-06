import type { Item } from "@opentrolley/api-client";
import {
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Icon,
  Skeleton,
  TextField,
  useToast,
} from "@opentrolley/ui";
import { useMemo, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";

import {
  useAddFavorite,
  useCategories,
  useCategoryOrder,
  useCheckItem,
  useClearCompleted,
  useDeleteItem,
  useItems,
  useList,
  useMoveItem,
  useRenameList,
  useRestoreItem,
  useRestoreItems,
  useUpdateItem,
  type ItemPatch,
} from "../api/hooks.js";
import { useSession } from "../auth/AuthProvider.js";
import { CategoryOrderSheet } from "../components/CategoryOrderSheet.js";
import { ItemEditor } from "../components/ItemEditor.js";
import { ItemRow, type RowReorder } from "../components/ItemRow.js";
import { ProgressiveItems } from "../components/ProgressiveItems.js";
import { QuickAdd } from "../components/QuickAdd.js";
import { useI18n } from "../i18n/index.js";
import {
  activeItems,
  adjustQuantity,
  completedItems,
  groupByCategory,
} from "../lib/items.js";
import { placementFor, stepPlacement, useDragReorder } from "../lib/reorder.js";
import { ApiError } from "../api/client.js";
import { CatalogIcon } from "../components/CatalogIcon.js";

type ViewMode = "category" | "flat";
const viewKey = (listId: string) => `opentrolley.view.${listId}`;

function readView(listId: string): ViewMode {
  try {
    return window.localStorage.getItem(viewKey(listId)) === "flat"
      ? "flat"
      : "category";
  } catch {
    return "category";
  }
}

export function ListDetailPage() {
  const { id = "" } = useParams();
  const { t, locale } = useI18n();
  const toast = useToast();
  const session = useSession();
  const list = useList(id);
  const items = useItems(id);
  const categories = useCategories(locale);
  const order = useCategoryOrder(id, locale);

  const [view, setViewState] = useState<ViewMode>(() => readView(id));
  const [viewFor, setViewFor] = useState(id);
  if (viewFor !== id) {
    setViewFor(id);
    setViewState(readView(id));
  }
  const setView = (next: ViewMode) => {
    setViewState(next);
    try {
      window.localStorage.setItem(viewKey(id), next);
    } catch {
      // storage unavailable: the choice just is not remembered
    }
  };

  const [reorderMode, setReorderMode] = useState(false);
  const [completedOpen, setCompletedOpen] = useState(true);
  const [editing, setEditing] = useState<Item | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);

  const actor = session.user
    ? { id: session.user.id, name: session.user.displayName }
    : null;
  const check = useCheckItem(id, actor);
  const update = useUpdateItem(id);
  const move = useMoveItem(id);
  const del = useDeleteItem(id);
  const restore = useRestoreItem(id);
  const restoreMany = useRestoreItems(id);
  const clear = useClearCompleted(id);
  const favorite = useAddFavorite();
  const rename = useRenameList();

  const archived = Boolean(list.data?.archivedAt);
  const canEdit = session.canEdit && !archived;

  const active = useMemo(() => activeItems(items.data ?? []), [items.data]);
  const completed = useMemo(
    () => completedItems(items.data ?? []),
    [items.data],
  );
  const groups = useMemo(
    () =>
      groupByCategory(
        active,
        order.data,
        categories.data,
        t("list.uncategorized"),
      ),
    [active, order.data, categories.data, t],
  );

  const sections =
    view === "category"
      ? groups.map((g) => ({
          id: g.id,
          title: g.name,
          iconKey: g.iconKey,
          items: g.items,
        }))
      : [{ id: "flat", title: null, iconKey: null, items: active }];

  const flatIds = active.map((i) => i.id);
  const onDropItem =
    (sectionIds: string[]) => (dragged: string, target: string) => {
      const placement = placementFor(sectionIds, dragged, target);
      if (placement) move.mutate({ id: dragged, ...placement });
    };
  const rowPropsFor = useDragReorder(
    canEdit && reorderMode,
    (dragged, target) => {
      const section = sections.find(
        (s) =>
          s.items.some((i) => i.id === dragged) &&
          s.items.some((i) => i.id === target),
      );
      if (section) onDropItem(section.items.map((i) => i.id))(dragged, target);
    },
  );

  function reorderFor(sectionIds: string[], item: Item): RowReorder {
    const i = sectionIds.indexOf(item.id);
    return {
      active: canEdit && reorderMode,
      canUp: i > 0,
      canDown: i >= 0 && i < sectionIds.length - 1,
      onUp: () => {
        const p = stepPlacement(sectionIds, item.id, -1);
        if (p) move.mutate({ id: item.id, ...p });
      },
      onDown: () => {
        const p = stepPlacement(sectionIds, item.id, 1);
        if (p) move.mutate({ id: item.id, ...p });
      },
      rowProps: rowPropsFor(item.id),
    };
  }

  function deleteWithUndo(item: Item) {
    del.mutate(item.id, {
      onSuccess: () =>
        toast.show({
          message: t("list.itemDeleted", { name: item.name }),
          duration: 8000,
          action: {
            label: t("common.undo"),
            onClick: () => restore.mutate(item.id),
          },
        }),
    });
  }

  function clearWithUndo() {
    clear.mutate(undefined, {
      onSuccess: (result) => {
        const { itemIds, cleared } = result as {
          itemIds: string[];
          cleared: number;
        };
        toast.show({
          message: t("list.cleared", { count: cleared }),
          duration: 10_000,
          action: {
            label: t("common.undo"),
            onClick: () => restoreMany.mutate(itemIds),
          },
        });
      },
    });
  }

  function saveItem(item: Item, patch: ItemPatch) {
    update.mutate({ id: item.id, patch });
  }

  const toggle = (item: Item, checked: boolean) =>
    check.mutate({ id: item.id, checked });

  if (list.isError) {
    const notFound =
      list.error instanceof ApiError && list.error.status === 404;
    return (
      <ErrorState
        icon={<Icon name="alert" size={40} />}
        title={notFound ? t("list.notFoundTitle") : t("lists.errorTitle")}
        description={notFound ? t("error.notFound") : t("lists.errorText")}
        action={
          <Link to="/lists" className="ot-button ot-button--secondary">
            {t("list.back")}
          </Link>
        }
      />
    );
  }

  return (
    <>
      <p>
        <Link to="/lists">{t("list.back")}</Link>
      </p>
      <header className="page-header">
        <h1>{list.data?.name ?? <Skeleton width="12rem" height="2rem" />}</h1>
        <div className="row">
          <Link
            to={`/lists/${id}/shop`}
            className="ot-button ot-button--primary"
          >
            <Icon name="cart" size={20} />
            {t("list.shop")}
          </Link>
          {canEdit ? (
            <Button
              variant="secondary"
              startIcon={<Icon name="edit" size={18} />}
              onClick={() => setRenameOpen(true)}
            >
              {t("common.rename")}
            </Button>
          ) : null}
        </div>
      </header>

      {!session.canEdit ? (
        <p className="notice" role="note">
          {t("list.readOnly")}
        </p>
      ) : archived ? (
        <p className="notice" role="note">
          {t("list.archivedNote")}
        </p>
      ) : null}

      {canEdit ? <QuickAdd listId={id} /> : null}

      <div className="toolbar">
        <div
          role="group"
          aria-label={t("list.viewLabel")}
          className="segmented"
        >
          {(["category", "flat"] as const).map((mode) => (
            <Button
              key={mode}
              variant={view === mode ? "primary" : "secondary"}
              aria-pressed={view === mode}
              onClick={() => setView(mode)}
            >
              {t(`list.view.${mode}`)}
            </Button>
          ))}
        </div>
        <div className="row">
          <Button
            variant="ghost"
            startIcon={<Icon name="tag" size={18} />}
            onClick={() => setOrderOpen(true)}
          >
            {t("list.categoryOrder")}
          </Button>
          <Link
            to={`/lists/${id}/activity`}
            className="ot-button ot-button--ghost"
          >
            <Icon name="pulse" size={18} />
            {t("list.activity")}
          </Link>
          {canEdit && active.length > 1 ? (
            <Button
              variant={reorderMode ? "primary" : "ghost"}
              aria-pressed={reorderMode}
              startIcon={<Icon name="grip" size={18} />}
              onClick={() => setReorderMode((m) => !m)}
            >
              {reorderMode ? t("list.reorderDone") : t("list.reorder")}
            </Button>
          ) : null}
        </div>
      </div>

      <div aria-busy={items.isPending} className="section">
        {items.isPending ? (
          <div className="stack">
            <Skeleton height="3.5rem" />
            <Skeleton height="3.5rem" />
            <Skeleton height="3.5rem" />
          </div>
        ) : null}
        {items.isError ? (
          <ErrorState
            icon={<Icon name="alert" size={40} />}
            title={t("list.itemsLoadError")}
            description={t("lists.errorText")}
            action={
              <Button variant="secondary" onClick={() => void items.refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : null}
        {items.isSuccess && active.length === 0 && completed.length === 0 ? (
          <EmptyState
            icon={<Icon name="cart" size={40} />}
            title={t("list.emptyTitle")}
            description={canEdit ? t("list.emptyText") : undefined}
          />
        ) : null}

        {items.isSuccess && active.length > 0 ? (
          <div className="stack">
            <h2 className="ot-visually-hidden">{t("list.todo")}</h2>
            {sections.map((section) => {
              const ids = section.items.map((i) => i.id);
              return (
                <section
                  key={section.id}
                  aria-label={section.title ?? t("list.todo")}
                  className="group"
                >
                  {section.title ? (
                    <h3 className="group__title">
                      <CatalogIcon iconKey={section.iconKey} size={24} />
                      {section.title}
                    </h3>
                  ) : null}
                  <ul className="plain items">
                    <ProgressiveItems
                      showAll={canEdit && reorderMode}
                      items={section.items}
                      renderItem={(item) => (
                        <ItemRow
                          key={item.id}
                          item={item}
                          canEdit={canEdit}
                          onToggle={(checked) => toggle(item, checked)}
                          onQuantity={(delta) =>
                            update.mutate({
                              id: item.id,
                              patch: {
                                quantity: adjustQuantity(item.quantity, delta),
                              },
                            })
                          }
                          onEdit={() => setEditing(item)}
                          reorder={reorderFor(
                            view === "flat" ? flatIds : ids,
                            item,
                          )}
                        />
                      )}
                    />
                  </ul>
                </section>
              );
            })}
          </div>
        ) : null}

        {items.isSuccess && completed.length > 0 ? (
          <section
            className="section completed"
            aria-label={t("list.completed", { count: completed.length })}
          >
            <div className="completed__header">
              <h2>
                <button
                  type="button"
                  className="disclosure"
                  aria-expanded={completedOpen}
                  onClick={() => setCompletedOpen((o) => !o)}
                >
                  <Icon
                    name={completedOpen ? "down" : "chevronRight"}
                    size={20}
                  />
                  {t("list.completed", { count: completed.length })}
                </button>
              </h2>
              {canEdit ? (
                <Button
                  variant="secondary"
                  startIcon={<Icon name="trash" size={18} />}
                  loading={clear.isPending}
                  loadingLabel={t("common.loading")}
                  onClick={clearWithUndo}
                >
                  {t("list.clearCompleted")}
                </Button>
              ) : null}
            </div>
            {completedOpen ? (
              <>
                {canEdit ? (
                  <p className="hint">{t("list.completedHint")}</p>
                ) : null}
                <ul className="plain items">
                  <ProgressiveItems
                    items={completed}
                    renderItem={(item) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        canEdit={canEdit}
                        onToggle={(checked) => toggle(item, checked)}
                      />
                    )}
                  />
                </ul>
              </>
            ) : null}
          </section>
        ) : null}
      </div>

      <ItemEditor
        item={editing}
        categories={categories.data ?? []}
        onClose={() => setEditing(null)}
        onSave={saveItem}
        onDelete={deleteWithUndo}
        onFavorite={(item) =>
          favorite.mutate(
            {
              name: item.name,
              catalogId: item.catalogId,
              iconKey: item.iconKey,
              unit: item.unit,
              categoryId: item.categoryId,
            },
            {
              onSuccess: () =>
                toast.show({
                  message: t("editor.favoriteAdded", { name: item.name }),
                  tone: "success",
                }),
            },
          )
        }
      />
      <CategoryOrderSheet
        listId={id}
        open={orderOpen}
        onClose={() => setOrderOpen(false)}
        canEdit={canEdit}
      />
      <RenameDialog
        open={renameOpen}
        name={list.data?.name ?? ""}
        onClose={() => setRenameOpen(false)}
        onSave={(name) =>
          rename.mutate({ id, name }, { onSuccess: () => setRenameOpen(false) })
        }
        pending={rename.isPending}
      />
    </>
  );
}

export function RenameDialog({
  open,
  name,
  onClose,
  onSave,
  pending,
}: {
  open: boolean;
  name: string;
  onClose: () => void;
  onSave: (name: string) => void;
  pending?: boolean;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(name);
  const [syncedFor, setSyncedFor] = useState(open);
  if (open !== syncedFor) {
    setSyncedFor(open);
    if (open) setValue(name);
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (trimmed && trimmed !== name) onSave(trimmed);
    else onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("list.rename")}
      closeLabel={t("common.close")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            form="rename-form"
            loading={pending}
            loadingLabel={t("common.loading")}
          >
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form id="rename-form" onSubmit={submit}>
        <TextField
          label={t("list.renameName")}
          value={value}
          maxLength={100}
          required
          onChange={(e) => setValue(e.target.value)}
        />
      </form>
    </Dialog>
  );
}
