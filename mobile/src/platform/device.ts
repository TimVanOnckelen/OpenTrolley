import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/** Light tap for check/uncheck. Failures (unsupported hardware, simulators) are ignored. */
export function tapHaptic(kind: "check" | "uncheck" | "error" = "check"): void {
  const run =
    kind === "check"
      ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      : kind === "uncheck"
        ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
        : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  void run.catch(() => undefined);
}

/** Tracks the OS "reduce motion" setting. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (alive) setReduced(v);
    });
    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduced,
    );
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduced;
}
