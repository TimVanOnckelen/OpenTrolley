import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useReducedMotion } from "../platform/device";
import { useApp } from "../state/AppProvider";
import { MAX_FONT_SCALE } from "../theme/fontScale";
import { AppText, Button } from "./components";
import { SnackbarView, useSnackbarModal } from "./Snackbar";

/** Small tappable control (>= touch target) with a text glyph and a mandatory accessible label. */
export function IconButton({
  glyph,
  label,
  onPress,
  disabled,
  selected,
  size,
}: {
  glyph: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
  size?: number;
}) {
  const { theme } = useApp();
  const box = size ?? theme.touchTarget;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!selected }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => ({
        minWidth: box,
        minHeight: box,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: theme.radius.md,
        backgroundColor: selected ? theme.colors.primary : "transparent",
        opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
      })}
    >
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{
          fontSize: 22,
          color: selected ? theme.colors.onPrimary : theme.colors.text,
        }}
      >
        {glyph}
      </Text>
    </Pressable>
  );
}

/** Selectable pill used for category/unit/icon pickers and status tabs. */
export function Chip({
  label,
  selected,
  onPress,
  left,
  accessibilityLabel,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  left?: ReactNode;
  accessibilityLabel?: string;
}) {
  const { theme } = useApp();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: theme.touchTarget,
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.sm,
        paddingHorizontal: theme.spacing.md,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: selected ? theme.colors.primary : theme.colors.border,
        backgroundColor: selected ? theme.colors.primary : theme.colors.surface,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      {left}
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{
          color: selected ? theme.colors.onPrimary : theme.colors.text,
          fontSize: 15,
          flexShrink: 1,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Modal surface: bottom sheet (default) or centred dialog. Avoids the keyboard, honours safe
 * areas and the OS reduce-motion setting (no slide animation when enabled).
 */
export function Sheet({
  visible,
  title,
  onClose,
  children,
  footer,
  variant = "sheet",
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  variant?: "sheet" | "dialog";
}) {
  const { theme, t } = useApp();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const dialog = variant === "dialog";
  useSnackbarModal(visible);
  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? "none" : dialog ? "fade" : "slide"}
      onRequestClose={onClose}
      accessibilityViewIsModal
      supportedOrientations={["portrait", "landscape"]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{
          flex: 1,
          justifyContent: dialog ? "center" : "flex-end",
          backgroundColor: "rgba(0,0,0,0.45)",
          padding: dialog ? theme.spacing.lg : 0,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
          onPress={onClose}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        />
        <View
          style={{
            backgroundColor: theme.colors.surface,
            borderRadius: dialog ? theme.radius.lg : 0,
            borderTopLeftRadius: theme.radius.lg,
            borderTopRightRadius: theme.radius.lg,
            maxHeight: "90%",
            paddingBottom: dialog
              ? 0
              : Math.max(insets.bottom, theme.spacing.md),
            paddingLeft: dialog ? 0 : insets.left,
            paddingRight: dialog ? 0 : insets.right,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: theme.spacing.md,
              paddingTop: theme.spacing.sm,
            }}
          >
            <View style={{ flex: 1 }} accessibilityRole="header">
              <AppText bold size={18}>
                {title}
              </AppText>
            </View>
            <IconButton glyph="✕" label={t("common.close")} onPress={onClose} />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              padding: theme.spacing.md,
              gap: theme.spacing.md,
            }}
          >
            {children}
          </ScrollView>
          {footer ? (
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: theme.spacing.sm,
                justifyContent: "flex-end",
                padding: theme.spacing.md,
              }}
            >
              {footer}
            </View>
          ) : null}
        </View>
        <SnackbarView placement="top" />
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Confirmation dialog for destructive actions. */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useApp();
  return (
    <Sheet
      visible={visible}
      variant="dialog"
      title={title}
      onClose={onCancel}
      footer={
        <>
          <Button
            label={t("common.cancel")}
            variant="secondary"
            onPress={onCancel}
          />
          <Button label={confirmLabel} variant="danger" onPress={onConfirm} />
        </>
      }
    >
      <AppText>{message}</AppText>
    </Sheet>
  );
}
