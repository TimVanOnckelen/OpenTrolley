import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AccessibilityInfo, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useApp } from "../state/AppProvider";

export interface SnackbarOptions {
  message: string;
  tone?: "default" | "danger" | "success";
  action?: { label: string; onPress: () => void };
  /** Milliseconds; defaults to 4000 (10 000 when an undo action is offered). */
  duration?: number;
}

interface SnackbarApi {
  show(options: SnackbarOptions): void;
  dismiss(): void;
}

const SnackbarContext = createContext<SnackbarApi | null>(null);

export function useSnackbar(): SnackbarApi {
  const ctx = useContext(SnackbarContext);
  if (!ctx)
    throw new Error("useSnackbar must be used inside <SnackbarProvider>");
  return ctx;
}

export function SnackbarProvider({ children }: { children: ReactNode }) {
  const { theme, t } = useApp();
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState<SnackbarOptions | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const dismiss = useCallback(() => {
    clearTimeout(timer.current);
    setCurrent(null);
  }, []);

  const show = useCallback((options: SnackbarOptions) => {
    clearTimeout(timer.current);
    setCurrent(options);
    // Screen readers get the message announced even though focus does not move.
    AccessibilityInfo.announceForAccessibility(options.message);
    timer.current = setTimeout(
      () => setCurrent(null),
      options.duration ?? (options.action ? 10_000 : 4_000),
    );
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);
  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  const bg =
    current?.tone === "danger" ? theme.colors.danger : theme.colors.text; // inverse surface
  const fg =
    current?.tone === "danger"
      ? theme.colors.onPrimary
      : theme.colors.background;

  return (
    <SnackbarContext.Provider value={api}>
      {children}
      {current ? (
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            left: Math.max(insets.left, theme.spacing.md),
            right: Math.max(insets.right, theme.spacing.md),
            bottom: Math.max(insets.bottom, theme.spacing.md) + 56,
          }}
        >
          <View
            accessibilityLiveRegion="polite"
            style={{
              backgroundColor: bg,
              borderRadius: theme.radius.md,
              padding: theme.spacing.md,
              flexDirection: "row",
              alignItems: "center",
              gap: theme.spacing.md,
            }}
          >
            <Text style={{ color: fg, flex: 1, fontSize: 15 }}>
              {current.message}
            </Text>
            {current.action ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={current.action.label}
                hitSlop={8}
                onPress={() => {
                  const run = current.action?.onPress;
                  dismiss();
                  run?.();
                }}
                style={{
                  minHeight: theme.touchTarget,
                  minWidth: theme.touchTarget,
                  justifyContent: "center",
                  alignItems: "center",
                  paddingHorizontal: theme.spacing.sm,
                }}
              >
                <Text style={{ color: fg, fontWeight: "700", fontSize: 15 }}>
                  {current.action.label}
                </Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("common.close")}
                onPress={dismiss}
                style={{
                  minHeight: theme.touchTarget,
                  minWidth: theme.touchTarget,
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <Text style={{ color: fg, fontSize: 18 }}>×</Text>
              </Pressable>
            )}
          </View>
        </View>
      ) : null}
    </SnackbarContext.Provider>
  );
}
