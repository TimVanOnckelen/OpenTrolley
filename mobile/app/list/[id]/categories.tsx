import { useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { stepPlacement } from "../../../src/core/items";
import { useSessionUser } from "../../../src/data/DataProvider";
import {
  useCategories,
  useCategoryOrder,
  useResetCategoryOrder,
  useSetCategoryOrder,
} from "../../../src/data/hooks";
import { useApp } from "../../../src/state/AppProvider";
import { CatalogIcon } from "../../../src/ui/CatalogIcon";
import { AppText, Button, StateView } from "../../../src/ui/components";
import { IconButton } from "../../../src/ui/controls";
import { RequireData } from "../../../src/ui/RequireData";
import { compareRanked } from "@opentrolley/sync";

/** Per-list category order with move up/down controls and reset to the household order. */
function CategoryOrder({ id }: { id: string }) {
  const { t, theme, locale } = useApp();
  const insets = useSafeAreaInsets();
  const { canEdit } = useSessionUser();
  const order = useCategoryOrder(id, locale);
  const categories = useCategories(locale);
  const setOrder = useSetCategoryOrder(id);
  const reset = useResetCategoryOrder(id);

  const entries = useMemo(
    () =>
      [...(order.data?.categories ?? [])]
        .filter((e) => !e.hidden)
        .sort((a, b) =>
          compareRanked(
            { rank: a.rank, id: a.categoryId },
            { rank: b.rank, id: b.categoryId },
          ),
        ),
    [order.data],
  );
  const ids = entries.map((e) => e.categoryId);
  const anyOverridden = entries.some((e) => e.overridden);

  if (order.isPending)
    return <StateView kind="loading" title={t("common.loading")} />;
  if (order.isError) {
    return (
      <StateView
        kind="error"
        title={t("catorder.loadError")}
        actionLabel={t("common.retry")}
        onAction={() => void order.refetch()}
      />
    );
  }
  return (
    <FlatList
      data={entries}
      keyExtractor={(e) => e.categoryId}
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{
        padding: theme.spacing.md,
        paddingLeft: Math.max(insets.left, theme.spacing.md),
        paddingRight: Math.max(insets.right, theme.spacing.md),
        paddingBottom: Math.max(insets.bottom, theme.spacing.md),
        gap: theme.spacing.sm,
      }}
      ListHeaderComponent={
        <View
          style={{ gap: theme.spacing.md, paddingBottom: theme.spacing.sm }}
        >
          <AppText muted>{t("catorder.help")}</AppText>
          {canEdit && anyOverridden ? (
            <Button
              label={t("catorder.reset")}
              variant="secondary"
              loading={reset.isPending}
              onPress={() => reset.mutate()}
            />
          ) : null}
        </View>
      }
      renderItem={({ item: entry }) => {
        const cat =
          entry.category ??
          categories.data?.find((c) => c.id === entry.categoryId);
        const name = cat?.name ?? t("list.uncategorized");
        const up = stepPlacement(ids, entry.categoryId, -1);
        const down = stepPlacement(ids, entry.categoryId, 1);
        return (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: theme.spacing.sm,
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius.md,
              paddingLeft: theme.spacing.md,
              minHeight: theme.touchTarget + 8,
            }}
          >
            <CatalogIcon iconKey={cat?.iconKey} size={32} />
            <View style={{ flex: 1 }}>
              <AppText>{name}</AppText>
              {entry.overridden ? (
                <AppText muted size={13}>
                  {t("catorder.custom")}
                </AppText>
              ) : null}
            </View>
            {canEdit ? (
              <View style={{ flexDirection: "row" }}>
                <IconButton
                  glyph="↑"
                  label={t("catorder.moveUp", { name })}
                  disabled={!up}
                  onPress={() =>
                    up &&
                    setOrder.mutate({
                      categoryId: entry.categoryId,
                      placement: up,
                    })
                  }
                />
                <IconButton
                  glyph="↓"
                  label={t("catorder.moveDown", { name })}
                  disabled={!down}
                  onPress={() =>
                    down &&
                    setOrder.mutate({
                      categoryId: entry.categoryId,
                      placement: down,
                    })
                  }
                />
              </View>
            ) : null}
          </View>
        );
      }}
    />
  );
}

export default function CategoryOrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RequireData>
      <CategoryOrder id={id ?? ""} />
    </RequireData>
  );
}
