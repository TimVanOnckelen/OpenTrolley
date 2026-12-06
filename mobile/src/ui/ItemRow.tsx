import type { Item } from "@opentrolley/api-client";
import { memo } from "react";
import { Pressable, Text, View } from "react-native";

import { adjustQuantity, formatQuantity } from "../core/items";
import { tapHaptic } from "../platform/device";
import { useApp } from "../state/AppProvider";
import { MAX_FONT_SCALE } from "../theme/fontScale";
import { CatalogIcon } from "./CatalogIcon";
import { IconButton } from "./controls";

function Checkbox({
  checked,
  label,
  disabled,
  onPress,
  size,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onPress: () => void;
  size: number;
}) {
  const { theme } = useApp();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={{
        minWidth: Math.max(size, theme.touchTarget),
        minHeight: Math.max(size, theme.touchTarget),
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 4,
          borderWidth: 2,
          borderColor: checked ? theme.colors.success : theme.colors.border,
          backgroundColor: checked ? theme.colors.success : "transparent",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {checked ? (
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{
              color: theme.colors.onPrimary,
              fontSize: size * 0.65,
              fontWeight: "700",
            }}
          >
            ✓
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export const ItemRow = memo(function ItemRow({
  item,
  canEdit,
  pending,
  rejected,
  reorder,
  onToggle,
  onQuantity,
  onEdit,
}: {
  item: Item;
  canEdit: boolean;
  pending?: boolean;
  /** A local change to this item was rejected by the server (see the sync banner). */
  rejected?: boolean;
  /** When set, shows move up/down buttons (null = not possible in that direction). */
  reorder?: { up: (() => void) | null; down: (() => void) | null };
  onToggle: (item: Item) => void;
  onQuantity: (item: Item, quantity: string | null) => void;
  onEdit: (item: Item) => void;
}) {
  const { theme, t, locale } = useApp();
  const qty = formatQuantity(item.quantity, item.unit, locale);
  const meta = [qty, item.note].filter(Boolean).join(" · ");
  const checkedBy = item.checked && item.checkedBy ? item.checkedBy.name : null;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.xs,
        minHeight: theme.touchTarget + 8,
        opacity: item.checked ? 0.65 : 1,
      }}
    >
      <Checkbox
        size={28}
        checked={item.checked}
        disabled={!canEdit}
        label={t(item.checked ? "item.uncheck" : "item.check", {
          name: item.name,
        })}
        onPress={() => {
          tapHaptic(item.checked ? "uncheck" : "check");
          onToggle(item);
        }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("item.edit", { name: item.name })}
        accessibilityHint={meta || undefined}
        onPress={() => onEdit(item)}
        style={{
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.sm,
          minHeight: theme.touchTarget,
          paddingVertical: theme.spacing.xs,
        }}
      >
        <CatalogIcon iconKey={item.iconKey} size={36} />
        <View style={{ flex: 1 }}>
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{
              color: theme.colors.text,
              fontSize: 17,
              textDecorationLine: item.checked ? "line-through" : "none",
            }}
          >
            {item.name}
          </Text>
          {meta || checkedBy || pending || rejected ? (
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ color: theme.colors.textMuted, fontSize: 14 }}
            >
              {[
                meta,
                checkedBy ? t("list.checkedBy", { name: checkedBy }) : "",
                pending ? t("item.pending") : "",
                rejected ? t("item.rejected") : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {!item.checked && canEdit && !reorder ? (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <IconButton
            glyph="−"
            label={t("item.decrease", { name: item.name })}
            disabled={Number(item.quantity ?? 1) <= 1}
            onPress={() => onQuantity(item, adjustQuantity(item.quantity, -1))}
          />
          <IconButton
            glyph="+"
            label={t("item.increase", { name: item.name })}
            onPress={() => onQuantity(item, adjustQuantity(item.quantity, 1))}
          />
        </View>
      ) : null}
      {reorder ? (
        <View style={{ flexDirection: "row" }}>
          <IconButton
            glyph="↑"
            label={t("list.moveItemUp", { name: item.name })}
            disabled={!reorder.up}
            onPress={() => reorder.up?.()}
          />
          <IconButton
            glyph="↓"
            label={t("list.moveItemDown", { name: item.name })}
            disabled={!reorder.down}
            onPress={() => reorder.down?.()}
          />
        </View>
      ) : null}
    </View>
  );
});

export { Checkbox };
