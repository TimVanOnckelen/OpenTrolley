import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useApp } from "../state/AppProvider";
import { MAX_FONT_SCALE } from "../theme/fontScale";

export function Screen({
  children,
  scroll = true,
}: {
  children: ReactNode;
  scroll?: boolean;
}) {
  const { theme } = useApp();
  const insets = useSafeAreaInsets();
  const pad = {
    paddingLeft: Math.max(insets.left, theme.spacing.md),
    paddingRight: Math.max(insets.right, theme.spacing.md),
    paddingBottom: Math.max(insets.bottom, theme.spacing.md),
    paddingTop: theme.spacing.md,
  };
  if (!scroll) {
    return (
      <View
        style={[{ flex: 1, backgroundColor: theme.colors.background }, pad]}
      >
        {children}
      </View>
    );
  }
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={[{ gap: theme.spacing.md }, pad]}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export function AppText({
  children,
  muted,
  bold,
  size = 16,
  color,
}: {
  children: ReactNode;
  muted?: boolean;
  bold?: boolean;
  size?: number;
  color?: string;
}) {
  const { theme } = useApp();
  return (
    <Text
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={{
        color: color ?? (muted ? theme.colors.textMuted : theme.colors.text),
        fontSize: size,
        fontWeight: bold ? "600" : "400",
      }}
    >
      {children}
    </Text>
  );
}

export function Button({
  label,
  onPress,
  variant = "primary",
  disabled,
  loading,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger";
  disabled?: boolean;
  loading?: boolean;
}) {
  const { theme } = useApp();
  const c = theme.colors;
  const bg =
    variant === "primary"
      ? c.primary
      : variant === "danger"
        ? c.danger
        : c.surfaceAlt;
  const fg =
    variant === "secondary"
      ? c.text
      : variant === "danger"
        ? c.background
        : c.onPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{
        disabled: !!disabled || !!loading,
        busy: !!loading,
      }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          minHeight: theme.touchTarget,
          backgroundColor: bg,
          borderRadius: theme.radius.md,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{
            color: fg,
            fontSize: 16,
            fontWeight: "600",
            flexShrink: 1,
            textAlign: "center",
          }}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const { theme } = useApp();
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <AppText muted size={14}>
        {label}
      </AppText>
      <TextInput
        accessibilityLabel={label}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        placeholderTextColor={theme.colors.textMuted}
        {...props}
        style={{
          minHeight: theme.touchTarget,
          borderWidth: 1,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.md,
          paddingHorizontal: theme.spacing.md,
          color: theme.colors.text,
          backgroundColor: theme.colors.surface,
          fontSize: 16,
        }}
      />
    </View>
  );
}

export function Card({ children }: { children: ReactNode }) {
  const { theme } = useApp();
  return (
    <View
      style={{
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.md,
        borderWidth: 1,
        borderColor: theme.colors.border,
        padding: theme.spacing.md,
        gap: theme.spacing.sm,
      }}
    >
      {children}
    </View>
  );
}

/** Banner for errors/warnings; text plus a prefix so status is never colour-only. */
export function Notice({
  kind,
  children,
}: {
  kind: "error" | "warning";
  children: ReactNode;
}) {
  const { theme } = useApp();
  const color = kind === "error" ? theme.colors.danger : theme.colors.warning;
  return (
    <View
      accessibilityRole="alert"
      style={{
        borderLeftWidth: 4,
        borderLeftColor: color,
        backgroundColor: theme.colors.surfaceAlt,
        padding: theme.spacing.md,
        borderRadius: theme.radius.sm,
      }}
    >
      <AppText color={color} bold>
        {kind === "error" ? "! " : "⚠ "}
        {children}
      </AppText>
    </View>
  );
}

/** Shared loading / empty / error presentation. */
export function StateView({
  kind,
  title,
  body,
  actionLabel,
  onAction,
}: {
  kind: "loading" | "empty" | "error";
  title?: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { theme } = useApp();
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: theme.spacing.md,
        padding: theme.spacing.lg,
      }}
    >
      {kind === "loading" ? (
        <ActivityIndicator
          color={theme.colors.primary}
          size="large"
          accessibilityLabel={title}
        />
      ) : null}
      {title ? (
        <AppText
          bold
          size={18}
          color={kind === "error" ? theme.colors.danger : undefined}
        >
          {title}
        </AppText>
      ) : null}
      {body ? <AppText muted>{body}</AppText> : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} onPress={onAction} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
});
