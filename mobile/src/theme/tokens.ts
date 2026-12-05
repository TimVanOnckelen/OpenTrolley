import { nativeThemes } from "@opentrolley/design-tokens/native";

/** Native theme adapter: all values come from `@opentrolley/design-tokens/native`. */
export type ThemeMode = "light" | "dark";
export type ThemePreference = "system" | ThemeMode;

export interface Theme {
  mode: ThemeMode;
  colors: {
    background: string;
    surface: string;
    surfaceAlt: string;
    text: string;
    textMuted: string;
    border: string;
    primary: string;
    onPrimary: string;
    danger: string;
    warning: string;
    success: string;
  };
  spacing: { xs: number; sm: number; md: number; lg: number; xl: number };
  radius: { sm: number; md: number; lg: number };
  /** Minimum touch target (WCAG 2.2 target size). */
  touchTarget: number;
}

function fromNative(mode: ThemeMode): Theme {
  const n = nativeThemes[mode];
  const c = n.colors;
  return {
    mode,
    colors: {
      background: c.bg,
      surface: c.surface,
      surfaceAlt: c.surfaceMuted,
      text: c.text,
      textMuted: c.textMuted,
      // Controls need a visible (>= 3:1) edge; decorative dividers use `border`.
      border: c.borderStrong,
      primary: c.primary,
      onPrimary: c.onPrimary,
      danger: c.danger,
      // The token set has no solid warning colour; the accent is the closest AA-safe match.
      warning: c.accent,
      success: c.success,
    },
    spacing: {
      xs: n.space[1],
      sm: n.space[2],
      md: n.space[4],
      lg: n.space[6],
      xl: n.space[8],
    },
    radius: { sm: n.radius.sm, md: n.radius.md, lg: n.radius.lg },
    touchTarget: n.touchTarget,
  };
}

export const lightTheme: Theme = fromNative("light");
export const darkTheme: Theme = fromNative("dark");

export function resolveTheme(
  preference: ThemePreference,
  system: ThemeMode | null | undefined,
): Theme {
  const mode: ThemeMode =
    preference === "system" ? (system ?? "light") : preference;
  return mode === "dark" ? darkTheme : lightTheme;
}
