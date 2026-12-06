import type { Item } from "@opentrolley/api-client";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, SectionList, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  activeItems,
  completedItems,
  formatQuantity,
  groupByCategory,
} from "../../../src/core/items";
import { useSessionUser } from "../../../src/data/DataProvider";
import {
  useCategories,
  useCategoryOrder,
  useCheckItem,
  useItems,
  useList,
} from "../../../src/data/hooks";
import { tapHaptic } from "../../../src/platform/device";
import { useApp } from "../../../src/state/AppProvider";
import { MAX_FONT_SCALE } from "../../../src/theme/fontScale";
import { CatalogIcon } from "../../../src/ui/CatalogIcon";
import { AppText, Button, Notice, StateView } from "../../../src/ui/components";
import { Checkbox } from "../../../src/ui/ItemRow";
import { RequireData } from "../../../src/ui/RequireData";
import { useSnackbar } from "../../../src/ui/Snackbar";

const KEEP_AWAKE_TAG = "opentrolley-shopping-mode";
const RECENT_LIMIT = 8;

interface ShopSection {
  key: string;
  title: string;
  iconKey: string | null | undefined;
  recent: boolean;
  data: Item[];
}

/** Optional screen wake lock; released on toggle-off and when leaving the screen. */
function useKeepAwakeToggle(onError: () => void) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {
      if (!cancelled) {
        setEnabled(false);
        onError();
      }
    });
    return () => {
      cancelled = true;
      void deactivateKeepAwake(KEEP_AWAKE_TAG);
    };
  }, [enabled]);
  return [enabled, setEnabled] as const;
}

function ShoppingMode({ id }: { id: string }) {
  const { t, theme, locale } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const snackbar = useSnackbar();
  const { user, canEdit: roleCanEdit } = useSessionUser();
  const list = useList(id);
  // Collaborator changes arrive without manual refresh while the screen is open.
  const items = useItems(id, { poll: 5_000 });
  const categories = useCategories(locale);
  const order = useCategoryOrder(id, locale);
  const check = useCheckItem(
    id,
    user ? { id: user.id, name: user.displayName } : null,
  );
  const [keepAwake, setKeepAwake] = useKeepAwakeToggle(() =>
    snackbar.show({ message: t("shop.keepAwakeFailed"), tone: "danger" }),
  );
  const canEdit = roleCanEdit && !list.data?.archivedAt;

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
  const total = active.length + completed.length;
  const sections = useMemo<ShopSection[]>(
    () => [
      ...groups.map((g) => ({
        key: g.id,
        title: g.name,
        iconKey: g.iconKey,
        recent: false,
        data: g.items,
      })),
      ...(completed.length > 0
        ? [
            {
              key: "recent",
              title: t("shop.recent"),
              iconKey: undefined,
              recent: true,
              data: completed.slice(0, RECENT_LIMIT),
            },
          ]
        : []),
    ],
    [groups, completed, t],
  );

  const row = (item: Item) => {
    const qty = formatQuantity(item.quantity, item.unit, locale);
    const meta = [qty, item.note].filter(Boolean).join(" · ");
    const toggle = () => {
      tapHaptic(item.checked ? "uncheck" : "check");
      check.mutate({ id: item.id, checked: !item.checked });
    };
    return (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={[item.name, meta].filter(Boolean).join(", ")}
        accessibilityState={{ checked: item.checked, disabled: !canEdit }}
        disabled={!canEdit}
        onPress={toggle}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.md,
          minHeight: 76,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
          borderRadius: theme.radius.lg,
          backgroundColor: pressed
            ? theme.colors.surfaceAlt
            : theme.colors.surface,
          borderWidth: 1,
          borderColor: theme.colors.border,
          opacity: item.checked ? 0.6 : 1,
        })}
      >
        {/* The row itself is the control; the box is a visual indicator. */}
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
        >
          <Checkbox
            size={40}
            checked={item.checked}
            label={item.name}
            onPress={() => undefined}
          />
        </View>
        <CatalogIcon iconKey={item.iconKey} size={48} />
        <View style={{ flex: 1 }}>
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{
              color: theme.colors.text,
              fontSize: 22,
              fontWeight: "600",
              textDecorationLine: item.checked ? "line-through" : "none",
            }}
          >
            {item.name}
          </Text>
          {meta ? (
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ color: theme.colors.textMuted, fontSize: 17 }}
            >
              {meta}
            </Text>
          ) : null}
        </View>
      </Pressable>
    );
  };

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.background,
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <View
        style={{
          padding: theme.spacing.md,
          gap: theme.spacing.sm,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.md,
          }}
        >
          <View style={{ flex: 1 }} accessibilityRole="header">
            <AppText bold size={22}>
              {list.data?.name ?? t("shop.title")}
            </AppText>
            {items.isSuccess && total > 0 ? (
              <AppText muted size={15}>
                {t("shop.progress", { done: completed.length, total })}
              </AppText>
            ) : null}
          </View>
          <Button
            label={t("shop.exit")}
            variant="secondary"
            onPress={() => router.back()}
          />
        </View>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.sm,
          }}
        >
          <View style={{ flex: 1 }}>
            <AppText>{t("shop.keepAwake")}</AppText>
          </View>
          <Switch
            accessibilityLabel={t("shop.keepAwake")}
            value={keepAwake}
            onValueChange={setKeepAwake}
            trackColor={{
              true: theme.colors.primary,
              false: theme.colors.border,
            }}
          />
        </View>
      </View>

      {!roleCanEdit ? (
        <View style={{ padding: theme.spacing.md }}>
          <Notice kind="warning">{t("shop.readOnly")}</Notice>
        </View>
      ) : null}
      {items.isError && items.data ? (
        <View style={{ padding: theme.spacing.md }}>
          <Notice kind="error">{t("list.offlineBanner")}</Notice>
        </View>
      ) : null}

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
        <SectionList<Item, ShopSection>
          sections={sections}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => row(item)}
          renderSectionHeader={({ section }) => (
            <View
              accessibilityRole="header"
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: theme.spacing.sm,
                paddingTop: theme.spacing.sm,
                paddingBottom: theme.spacing.xs,
                backgroundColor: theme.colors.background,
              }}
            >
              {section.iconKey !== undefined ? (
                <CatalogIcon iconKey={section.iconKey} size={28} />
              ) : null}
              <AppText bold muted={section.recent} size={18}>
                {section.title}
              </AppText>
            </View>
          )}
          ItemSeparatorComponent={() => (
            <View style={{ height: theme.spacing.sm }} />
          )}
          ListHeaderComponent={
            active.length === 0 ? (
              <StateView
                kind="empty"
                title={
                  total > 0 ? t("shop.allDoneTitle") : t("list.emptyTitle")
                }
                body={total > 0 ? t("shop.allDoneText") : t("shop.emptyText")}
              />
            ) : undefined
          }
          stickySectionHeadersEnabled={false}
          // Large lists: only render what is on screen (a few windows ahead).
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={7}
          removeClippedSubviews
          contentContainerStyle={{
            padding: theme.spacing.md,
            paddingBottom: Math.max(insets.bottom, theme.spacing.md),
          }}
        />
      )}
    </View>
  );
}

export default function ShoppingModeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RequireData topInset>
      <ShoppingMode id={id ?? ""} />
    </RequireData>
  );
}
