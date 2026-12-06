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
import { MAX_FONT_SCALE } from "../theme/fontScale";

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

interface SnackbarInternals extends SnackbarApi {
  current: SnackbarOptions | null;
  /** Modals register while open: the snackbar is then drawn inside them (above the modal layer). */
  registerModal(): () => void;
}

const SnackbarContext = createContext<SnackbarInternals | null>(null);

export function useSnackbar(): SnackbarApi {
  const ctx = useContext(SnackbarContext);
  if (!ctx)
    throw new Error("useSnackbar must be used inside <SnackbarProvider>");
  return ctx;
}

/** Registers an open modal so the snackbar renders inside it; call with the modal's visibility. */
export function useSnackbarModal(visible: boolean) {
  const ctx = useContext(SnackbarContext);
  const register = ctx?.registerModal;
  useEffect(() => {
    if (!visible || !register) return;
    return register();
  }, [visible, register]);
}

export function SnackbarProvider({ children }: { children: ReactNode }) {
  const [modals, setModals] = useState(0);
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
  const registerModal = useCallback(() => {
    setModals((n) => n + 1);
    return () => setModals((n) => n - 1);
  }, []);
  const api = useMemo(
    () => ({ show, dismiss, current, registerModal }),
    [show, dismiss, current, registerModal],
  );

  return (
    <SnackbarContext.Provider value={api}>
      {children}
      {modals === 0 ? <SnackbarView placement="bottom" /> : null}
    </SnackbarContext.Provider>
  );
}

/** The visible snackbar. Rendered by the provider, and inside each open modal (placement "top"). */
export function SnackbarView({ placement }: { placement: "bottom" | "top" }) {
  const { theme, t } = useApp();
  const insets = useSafeAreaInsets();
  const ctx = useContext(SnackbarContext);
  if (!ctx) return null;
  const { current, dismiss } = ctx;

  const bg =
    current?.tone === "danger" ? theme.colors.danger : theme.colors.text; // inverse surface
  const fg =
    current?.tone === "danger"
      ? theme.colors.onPrimary
      : theme.colors.background;

  return (
    <>
      {current ? (
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            left: Math.max(insets.left, theme.spacing.md),
            right: Math.max(insets.right, theme.spacing.md),
            ...(placement === "bottom"
              ? { bottom: Math.max(insets.bottom, theme.spacing.md) + 56 }
              : { top: Math.max(insets.top, theme.spacing.md) }),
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
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ color: fg, flex: 1, fontSize: 15 }}
            >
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
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ color: fg, fontWeight: "700", fontSize: 15 }}
                >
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
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ color: fg, fontSize: 18 }}
                >
                  ×
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      ) : null}
    </>
  );
}
