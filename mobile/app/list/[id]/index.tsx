import type { Item } from "@opentrolley/api-client";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { FlatList, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { pluralKey } from "../../../src/core/i18n";
import {
  activeItems,
  completedItems,
  groupByCategory,
  stepPlacement,
} from "../../../src/core/items";
import { useSessionUser } from "../../../src/data/DataProvider";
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
  usePendingItemIds,
  useRenameList,
  useRestoreItem,
  useRestoreItems,
  useUpdateItem,
} from "../../../src/data/hooks";
import { useSyncStatus } from "../../../src/data/syncHooks";
import { useApp } from "../../../src/state/AppProvider";
import { CatalogIcon } from "../../../src/ui/CatalogIcon";
import { AppText, Button, Notice, StateView } from "../../../src/ui/components";
import { Chip } from "../../../src/ui/controls";
import { ItemEditor } from "../../../src/ui/ItemEditor";
import { ItemRow } from "../../../src/ui/ItemRow";
import { PromptDialog } from "../../../src/ui/PromptDialog";
import { QuickAdd } from "../../../src/ui/QuickAdd";
import { RequireData } from "../../../src/ui/RequireData";
import { useSnackbar } from "../../../src/ui/Snackbar";

type Row =
  | { kind: "group"; id: string; name: string; iconKey: string | null }
  | { kind: "item"; item: Item; siblings: string[] }
  | { kind: "completedHeader" }
  | { kind: "completed"; item: Item };

function ListDetail({ id }: { id: string }) {
  const { t, theme, locale } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const snackbar = useSnackbar();
  const { user, canEdit: roleCanEdit } = useSessionUser();
  const list = useList(id);
  const items = useItems(id, { poll: 15_000 });
  const categories = useCategories(locale);
  const order = useCategoryOrder(id, locale);
  const pendingIds = usePendingItemIds(id);
  const syncStatus = useSyncStatus();
  const actor = user ? { id: user.id, name: user.displayName } : null;
  const check = useCheckItem(id, actor);
  const update = useUpdateItem(id);
  const move = useMoveItem(id);
  const del = useDeleteItem(id);
  const restore = useRestoreItem(id);
  const clear = useClearCompleted(id);
  const restoreMany = useRestoreItems(id);
  const addFavorite = useAddFavorite();
  const renameList = useRenameList();

  const [grouped, setGrouped] = useState(true);
  const [reorder, setReorder] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [renaming, setRenaming] = useState(false);

  const archived = !!list.data?.archivedAt;
  const canEdit = roleCanEdit && !archived;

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

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    if (grouped) {
      for (const g of groups) {
        out.push({ kind: "group", id: g.id, name: g.name, iconKey: g.iconKey });
        const siblings = g.items.map((i) => i.id);
        for (const item of g.items) out.push({ kind: "item", item, siblings });
      }
    } else {
      const siblings = active.map((i) => i.id);
      for (const item of active) out.push({ kind: "item", item, siblings });
    }
    if (completed.length > 0) {
      out.push({ kind: "completedHeader" });
      for (const item of completed) out.push({ kind: "completed", item });
    }
    return out;
  }, [grouped, groups, active, completed]);

  const checkMutate = check.mutate;
  const updateMutate = update.mutate;
  // Stable callbacks keep the memoized rows from re-rendering on every parent render.
  const onToggle = useCallback(
    (it: Item) => checkMutate({ id: it.id, checked: !it.checked }),
    [checkMutate],
  );
  const onQuantity = useCallback(
    (it: Item, quantity: string | null) => {
      if (quantity !== it.quantity)
        updateMutate({ id: it.id, patch: { quantity } });
    },
    [updateMutate],
  );

  function onDelete(item: Item) {
    setEditing(null);
    del.mutate(item.id, {
      onSuccess: () =>
        snackbar.show({
          message: t("list.itemDeleted", { name: item.name }),
          action: {
            label: t("common.undo"),
            onPress: () => restore.mutate(item.id),
          },
        }),
    });
  }

  function clearCompleted() {
    const count = completed.length;
    void (async () => {
      try {
        const { itemIds: ids } = await clear.mutateAsync();
        snackbar.show({
          message: t(pluralKey(locale, "list.cleared", count), { count }),
          action: {
            label: t("common.undo"),
            onPress: () => restoreMany.mutate(ids),
          },
        });
      } catch {
        /* surfaced by the mutation's onError */
      }
    })();
  }
  if (list.isError && !list.data) {
    return (
      <StateView
        kind="error"
        title={t("list.notFoundTitle")}
        body={t("error.serverText")}
        actionLabel={t("common.retry")}
        onAction={() => void list.refetch()}
      />
    );
  }

  const toolbar = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: theme.spacing.sm }}
    >
      <Chip
        label={t("list.shop")}
        onPress={() =>
          router.push({ pathname: "/list/[id]/shop", params: { id } })
        }
      />
      <Chip
        label={grouped ? t("list.view.category") : t("list.view.flat")}
        accessibilityLabel={`${t("list.viewLabel")}: ${
          grouped ? t("list.view.category") : t("list.view.flat")
        }`}
        onPress={() => setGrouped((g) => !g)}
      />
      {canEdit && active.length > 1 ? (
        <Chip
          label={reorder ? t("list.reorderDone") : t("list.reorder")}
          selected={reorder}
          onPress={() => setReorder((r) => !r)}
        />
      ) : null}
      <Chip
        label={t("list.activity")}
        onPress={() =>
          router.push({ pathname: "/list/[id]/activity", params: { id } })
        }
      />
      <Chip
        label={t("list.categoryOrder")}
        onPress={() =>
          router.push({ pathname: "/list/[id]/categories", params: { id } })
        }
      />
      {roleCanEdit ? (
        <Chip label={t("list.rename")} onPress={() => setRenaming(true)} />
      ) : null}
    </ScrollView>
  );

  const header = (
    <View style={{ gap: theme.spacing.md, paddingBottom: theme.spacing.sm }}>
      {!roleCanEdit ? (
        <Notice kind="warning">{t("list.readOnly")}</Notice>
      ) : archived ? (
        <Notice kind="warning">{t("list.archivedNote")}</Notice>
      ) : null}
      {items.isError && items.data ? (
        <Notice kind="error">{t("list.offlineBanner")}</Notice>
      ) : null}
      {canEdit ? <QuickAdd listId={id} /> : null}
      {toolbar}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Stack.Screen options={{ title: list.data?.name ?? "" }} />
      {items.isPending ? (
        <StateView kind="loading" title={t("common.loading")} />
      ) : items.isError && !items.data ? (
        <StateView
          kind="error"
          title={t("list.itemsLoadError")}
          body={t("error.serverText")}
          actionLabel={t("common.retry")}
          onAction={() => void items.refetch()}
        />
      ) : (
        <FlatList
          data={rows}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(r, i) =>
            r.kind === "group"
              ? `g:${r.id}`
              : r.kind === "item"
                ? `i:${r.item.id}`
                : r.kind === "completed"
                  ? `c:${r.item.id}`
                  : `h:${i}`
          }
          refreshControl={
            <RefreshControl
              refreshing={items.isRefetching}
              onRefresh={() => void items.refetch()}
            />
          }
          contentContainerStyle={{
            padding: theme.spacing.md,
            paddingLeft: Math.max(insets.left, theme.spacing.md),
            paddingRight: Math.max(insets.right, theme.spacing.md),
            paddingBottom: Math.max(insets.bottom, theme.spacing.md) + 72,
            gap: theme.spacing.xs,
          }}
          ListHeaderComponent={header}
          ListEmptyComponent={
            <StateView
              kind="empty"
              title={t("list.emptyTitle")}
              body={t("list.emptyText")}
            />
          }
          renderItem={({ item: row }) => {
            if (row.kind === "group") {
              return (
                <View
                  accessibilityRole="header"
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: theme.spacing.sm,
                    paddingTop: theme.spacing.md,
                  }}
                >
                  <CatalogIcon iconKey={row.iconKey} size={24} />
                  <AppText bold muted>
                    {row.name}
                  </AppText>
                </View>
              );
            }
            if (row.kind === "completedHeader") {
              return (
                <View
                  style={{
                    gap: theme.spacing.sm,
                    paddingTop: theme.spacing.lg,
                  }}
                >
                  <View accessibilityRole="header">
                    <AppText bold muted>
                      {t("list.completed", { count: completed.length })}
                    </AppText>
                  </View>
                  <AppText muted size={13}>
                    {t("list.completedHint")}
                  </AppText>
                  {canEdit ? (
                    <Button
                      label={t("list.clearCompleted")}
                      variant="secondary"
                      loading={clear.isPending}
                      onPress={clearCompleted}
                    />
                  ) : null}
                </View>
              );
            }
            const item = row.item;
            const isActiveRow = row.kind === "item";
            const up = isActiveRow
              ? stepPlacement(row.siblings, item.id, -1)
              : null;
            const down = isActiveRow
              ? stepPlacement(row.siblings, item.id, 1)
              : null;
            return (
              <ItemRow
                item={item}
                canEdit={canEdit}
                pending={pendingIds.has(item.id)}
                rejected={syncStatus.rejectedIds.has(item.id)}
                reorder={
                  reorder && isActiveRow
                    ? {
                        up: up
                          ? () => move.mutate({ id: item.id, placement: up })
                          : null,
                        down: down
                          ? () => move.mutate({ id: item.id, placement: down })
                          : null,
                      }
                    : undefined
                }
                onToggle={onToggle}
                onQuantity={onQuantity}
                onEdit={setEditing}
              />
            );
          }}
        />
      )}

      <ItemEditor
        item={editing}
        categories={categories.data ?? []}
        canEdit={canEdit}
        onClose={() => setEditing(null)}
        onSave={(itemId, patch) => update.mutate({ id: itemId, patch })}
        onDelete={onDelete}
        onFavorite={(it) =>
          addFavorite.mutate(
            {
              name: it.name,
              catalogId: it.catalogId,
              iconKey: it.iconKey,
              unit: it.unit,
              categoryId: it.categoryId,
            },
            {
              onSuccess: () =>
                snackbar.show({
                  message: t("editor.favoriteAdded", { name: it.name }),
                  tone: "success",
                }),
            },
          )
        }
      />
      <PromptDialog
        visible={renaming}
        title={t("list.rename")}
        label={t("lists.createName")}
        initial={list.data?.name}
        submitLabel={t("common.save")}
        onCancel={() => setRenaming(false)}
        onSubmit={(name) => {
          renameList.mutate({ id, name });
          setRenaming(false);
        }}
      />
    </View>
  );
}

export default function ListDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RequireData>
      <ListDetail id={id ?? ""} />
    </RequireData>
  );
}
