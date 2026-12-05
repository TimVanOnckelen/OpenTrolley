/**
 * Theme tokens for the native shell.
 *
 * TODO(design-tokens): `@opentrolley/design-tokens/native` is not published yet in
 * this branch. This file is the single adapter point: once the package exposes
 * native tokens, replace the literals below with imports and keep `Theme` unchanged.
 */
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

const shared = {
  spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  radius: { sm: 6, md: 12, lg: 20 },
  touchTarget: 48,
} as const;

export const lightTheme: Theme = {
  mode: "light",
  colors: {
    background: "#f6f7f4",
    surface: "#ffffff",
    surfaceAlt: "#eceee8",
    text: "#17211a",
    textMuted: "#4f5d53",
    border: "#c9d0c4",
    primary: "#1f6b43",
    onPrimary: "#ffffff",
    danger: "#b3261e",
    warning: "#8a5a00",
    success: "#1f6b43",
  },
  ...shared,
};

export const darkTheme: Theme = {
  mode: "dark",
  colors: {
    background: "#0f1511",
    surface: "#18201a",
    surfaceAlt: "#212b24",
    text: "#eef2ec",
    textMuted: "#a9b6ac",
    border: "#38443b",
    primary: "#6fd09a",
    onPrimary: "#08210f",
    danger: "#ff8f86",
    warning: "#f0c15a",
    success: "#6fd09a",
  },
  ...shared,
};

export function resolveTheme(
  preference: ThemePreference,
  system: ThemeMode | null | undefined,
): Theme {
  const mode: ThemeMode =
    preference === "system" ? (system ?? "light") : preference;
  return mode === "dark" ? darkTheme : lightTheme;
}
