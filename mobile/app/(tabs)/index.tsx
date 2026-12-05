import type { ShoppingList } from "@opentrolley/api-client";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { pluralKey } from "../../src/core/i18n";
import { stepPlacement } from "../../src/core/items";
import {
  useCreateList,
  useDeleteList,
  useListAction,
  useLists,
  useMoveList,
  useRenameList,
} from "../../src/data/hooks";
import { useSessionUser } from "../../src/data/DataProvider";
import { useSyncStatus } from "../../src/data/syncHooks";
import { useApp } from "../../src/state/AppProvider";
import { AppText, Button, Notice, StateView } from "../../src/ui/components";
import { Chip, ConfirmDialog, IconButton, Sheet } from "../../src/ui/controls";
import { PromptDialog } from "../../src/ui/PromptDialog";
import { RequireData } from "../../src/ui/RequireData";
import { useSnackbar } from "../../src/ui/Snackbar";

function ListsOverview() {
  const { t, theme, locale } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const snackbar = useSnackbar();
  const { canEdit } = useSessionUser();
  const [status, setStatus] = useState<"active" | "archived">("active");
  const lists = useLists(status);
  const syncStatus = useSyncStatus();
  const create = useCreateList();
  const rename = useRenameList();
  const move = useMoveList();
  const archive = useListAction("archive");
  const unarchive = useListAction("unarchive");
  const restore = useListAction("restore");
  const del = useDeleteList();

  const [createOpen, setCreateOpen] = useState(false);
  const [menu, setMenu] = useState<ShoppingList | null>(null);
  const [renaming, setRenaming] = useState<ShoppingList | null>(null);
  const [deleting, setDeleting] = useState<ShoppingList | null>(null);
  const [reorder, setReorder] = useState(false);

  const data = lists.data ?? [];
  const ids = data.map((l) => l.id);

  function archiveList(list: ShoppingList) {
    archive.mutate(list.id, {
      onSuccess: () =>
        snackbar.show({
          message: t("lists.archived", { name: list.name }),
          action: {
            label: t("common.undo"),
            onPress: () => unarchive.mutate(list.id),
          },
        }),
    });
  }

  function confirmDelete(list: ShoppingList) {
    del.mutate(list.id, {
      onSuccess: () => {
        setDeleting(null);
        snackbar.show({
          message: t("lists.deleted", { name: list.name }),
          action: {
            label: t("common.undo"),
            onPress: () => restore.mutate(list.id),
          },
        });
      },
    });
  }

  const header = (
    <View style={{ gap: theme.spacing.md, paddingBottom: theme.spacing.md }}>
      {!canEdit ? (
        <Notice kind="warning">{t("lists.viewerNote")}</Notice>
      ) : null}
      <View
        accessibilityRole="tablist"
        accessibilityLabel={t("lists.tabs")}
        style={{
          flexDirection: "row",
          gap: theme.spacing.sm,
          flexWrap: "wrap",
        }}
      >
        {(["active", "archived"] as const).map((s) => (
          <Chip
            key={s}
            label={t(`lists.tab.${s}`)}
            selected={status === s}
            onPress={() => {
              setStatus(s);
              setReorder(false);
            }}
          />
        ))}
        {canEdit && status === "active" && data.length > 1 ? (
          <Chip
            label={reorder ? t("lists.reorderDone") : t("lists.reorder")}
            selected={reorder}
            onPress={() => setReorder((r) => !r)}
          />
        ) : null}
      </View>
      {canEdit ? (
        <Button label={t("lists.create")} onPress={() => setCreateOpen(true)} />
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      {lists.isPending ? (
        <StateView kind="loading" title={t("common.loading")} />
      ) : lists.isError ? (
        <StateView
          kind="error"
          title={t("lists.error.title")}
          body={t("error.serverText")}
          actionLabel={t("common.retry")}
          onAction={() => void lists.refetch()}
        />
      ) : (
        <FlatList
          data={data}
          keyExtractor={(l) => l.id}
          ListHeaderComponent={header}
          refreshControl={
            <RefreshControl
              refreshing={lists.isRefetching}
              onRefresh={() => void lists.refetch()}
            />
          }
          contentContainerStyle={{
            padding: theme.spacing.md,
            paddingLeft: Math.max(insets.left, theme.spacing.md),
            paddingRight: Math.max(insets.right, theme.spacing.md),
            gap: theme.spacing.sm,
          }}
          ListEmptyComponent={
            <StateView
              kind="empty"
              title={
                status === "archived"
                  ? t("lists.emptyArchivedTitle")
                  : t("lists.empty.title")
              }
              body={
                status === "archived"
                  ? t("lists.emptyArchivedText")
                  : t("lists.emptyText")
              }
            />
          }
          renderItem={({ item: list }) => {
            const total = list.itemCount ?? 0;
            const done = list.checkedCount ?? 0;
            const base =
              total === 0
                ? t(pluralKey(locale, "lists.itemCount", 0), { count: 0 })
                : t("lists.progress", { done, total });
            const summary = syncStatus.rejectedIds.has(list.id)
              ? `${base} · ${t("lists.rejected")}`
              : syncStatus.pendingIds.has(list.id)
                ? `${base} · ${t("lists.pending")}`
                : base;
            return (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.radius.md,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t("lists.open", { name: list.name })}. ${summary}`}
                  onPress={() =>
                    router.push({
                      pathname: "/list/[id]",
                      params: { id: list.id },
                    })
                  }
                  style={{
                    flex: 1,
                    minHeight: theme.touchTarget + 16,
                    padding: theme.spacing.md,
                    gap: 2,
                    justifyContent: "center",
                  }}
                >
                  <AppText bold size={17}>
                    {list.name}
                  </AppText>
                  <AppText muted size={14}>
                    {summary}
                  </AppText>
                </Pressable>
                {reorder ? (
                  <View style={{ flexDirection: "row" }}>
                    <IconButton
                      glyph="↑"
                      label={t("lists.moveUp", { name: list.name })}
                      disabled={stepPlacement(ids, list.id, -1) === null}
                      onPress={() => {
                        const placement = stepPlacement(ids, list.id, -1);
                        if (placement) move.mutate({ id: list.id, placement });
                      }}
                    />
                    <IconButton
                      glyph="↓"
                      label={t("lists.moveDown", { name: list.name })}
                      disabled={stepPlacement(ids, list.id, 1) === null}
                      onPress={() => {
                        const placement = stepPlacement(ids, list.id, 1);
                        if (placement) move.mutate({ id: list.id, placement });
                      }}
                    />
                  </View>
                ) : canEdit ? (
                  <IconButton
                    glyph="⋯"
                    label={t("lists.actions", { name: list.name })}
                    onPress={() => setMenu(list)}
                  />
                ) : null}
              </View>
            );
          }}
        />
      )}

      <PromptDialog
        visible={createOpen}
        title={t("lists.createTitle")}
        label={t("lists.createName")}
        submitLabel={t("common.create")}
        onCancel={() => setCreateOpen(false)}
        onSubmit={(name) =>
          create.mutate(name, {
            onSuccess: (list) => {
              setCreateOpen(false);
              router.push({ pathname: "/list/[id]", params: { id: list.id } });
            },
          })
        }
      />
      <PromptDialog
        visible={renaming !== null}
        title={t("list.rename")}
        label={t("lists.createName")}
        initial={renaming?.name}
        submitLabel={t("common.save")}
        onCancel={() => setRenaming(null)}
        onSubmit={(name) => {
          if (renaming) rename.mutate({ id: renaming.id, name });
          setRenaming(null);
        }}
      />
      <Sheet
        visible={menu !== null}
        title={menu?.name ?? ""}
        onClose={() => setMenu(null)}
      >
        {menu ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Button
              label={t("common.rename")}
              variant="secondary"
              onPress={() => {
                setRenaming(menu);
                setMenu(null);
              }}
            />
            {menu.archivedAt ? (
              <Button
                label={t("lists.unarchive")}
                variant="secondary"
                onPress={() => {
                  unarchive.mutate(menu.id, {
                    onSuccess: () =>
                      snackbar.show({
                        message: t("lists.unarchived", { name: menu.name }),
                        tone: "success",
                      }),
                  });
                  setMenu(null);
                }}
              />
            ) : (
              <Button
                label={t("lists.archive")}
                variant="secondary"
                onPress={() => {
                  archiveList(menu);
                  setMenu(null);
                }}
              />
            )}
            <Button
              label={t("common.delete")}
              variant="danger"
              onPress={() => {
                setDeleting(menu);
                setMenu(null);
              }}
            />
          </View>
        ) : null}
      </Sheet>
      <ConfirmDialog
        visible={deleting !== null}
        title={t("lists.deleteTitle")}
        message={t("lists.deleteText", { name: deleting?.name ?? "" })}
        confirmLabel={t("common.delete")}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && confirmDelete(deleting)}
      />
    </View>
  );
}

/** Lists tab: overview of active/archived lists with create, rename, reorder, archive and delete. */
export default function ListsScreen() {
  return (
    <RequireData>
      <ListsOverview />
    </RequireData>
  );
}
