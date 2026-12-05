/**
 * Single source of truth for OpenTrolley design tokens.
 * Everything else (CSS custom properties, React Native object) is derived from this file.
 * All values are original to OpenTrolley.
 */

export type ThemeName = "light" | "dark";

export interface ColorTokens {
  /** App background. */
  bg: string;
  /** Cards, sheets, inputs. */
  surface: string;
  /** Subtle fills, hovered rows, skeletons. */
  surfaceMuted: string;
  /** Decorative borders and dividers (not required for identifying controls). */
  border: string;
  /** Borders of interactive controls (>= 3:1 against surfaces). */
  borderStrong: string;
  text: string;
  textMuted: string;
  primary: string;
  primaryHover: string;
  onPrimary: string;
  /** Tinted primary background for selected items. */
  primarySoft: string;
  onPrimarySoft: string;
  accent: string;
  onAccent: string;
  danger: string;
  onDanger: string;
  dangerSoft: string;
  onDangerSoft: string;
  success: string;
  onSuccess: string;
  successSoft: string;
  onSuccessSoft: string;
  warningSoft: string;
  onWarningSoft: string;
  focusRing: string;
  overlay: string;
}

const light: ColorTokens = {
  bg: "#f6f8f4",
  surface: "#ffffff",
  surfaceMuted: "#e9efe9",
  border: "#cfd9d1",
  borderStrong: "#68796f",
  text: "#14211b",
  textMuted: "#475950",
  primary: "#0b6b4f",
  primaryHover: "#085540",
  onPrimary: "#ffffff",
  primarySoft: "#d6efe3",
  onPrimarySoft: "#073d2d",
  accent: "#a8420b",
  onAccent: "#ffffff",
  danger: "#b3261e",
  onDanger: "#ffffff",
  dangerSoft: "#fbe3e0",
  onDangerSoft: "#6b1410",
  success: "#1b6e3a",
  onSuccess: "#ffffff",
  successSoft: "#dcf2e2",
  onSuccessSoft: "#0f4122",
  warningSoft: "#fdefc9",
  onWarningSoft: "#5c3d00",
  focusRing: "#1d4ed8",
  overlay: "rgba(10, 20, 15, 0.55)",
};

const dark: ColorTokens = {
  bg: "#0e1612",
  surface: "#16211c",
  surfaceMuted: "#202e27",
  border: "#2e4037",
  borderStrong: "#7d9387",
  text: "#e9f1eb",
  textMuted: "#a6b8ad",
  primary: "#5fd3a3",
  primaryHover: "#7ee0b8",
  onPrimary: "#05271b",
  primarySoft: "#1a4234",
  onPrimarySoft: "#c5f2de",
  accent: "#ffb48a",
  onAccent: "#3a1700",
  danger: "#ff9a92",
  onDanger: "#3d0905",
  dangerSoft: "#4a1c19",
  onDangerSoft: "#ffd9d5",
  success: "#7fdc9b",
  onSuccess: "#06220f",
  successSoft: "#17402a",
  onSuccessSoft: "#cdf3d9",
  warningSoft: "#473613",
  onWarningSoft: "#fbe3a8",
  focusRing: "#8cb4ff",
  overlay: "rgba(0, 0, 0, 0.65)",
};

export const colors: Record<ThemeName, ColorTokens> = { light, dark };

/** Pairs of [foreground, background] tokens that must meet WCAG AA for text (4.5:1). */
export const textContrastPairs: ReadonlyArray<
  readonly [keyof ColorTokens, keyof ColorTokens]
> = [
  ["text", "bg"],
  ["text", "surface"],
  ["text", "surfaceMuted"],
  ["textMuted", "bg"],
  ["textMuted", "surface"],
  ["textMuted", "surfaceMuted"],
  ["onPrimary", "primary"],
  ["onPrimary", "primaryHover"],
  ["onPrimarySoft", "primarySoft"],
  ["onAccent", "accent"],
  ["onDanger", "danger"],
  ["onDangerSoft", "dangerSoft"],
  ["onSuccess", "success"],
  ["onSuccessSoft", "successSoft"],
  ["onWarningSoft", "warningSoft"],
  ["primary", "bg"],
  ["primary", "surface"],
  ["danger", "surface"],
  ["success", "surface"],
];

/** Pairs that must meet the 3:1 non-text contrast requirement (WCAG 1.4.11). */
export const nonTextContrastPairs: ReadonlyArray<
  readonly [keyof ColorTokens, keyof ColorTokens]
> = [
  ["borderStrong", "bg"],
  ["borderStrong", "surface"],
  ["focusRing", "bg"],
  ["focusRing", "surface"],
  ["primary", "surface"],
];

export const fontFamily = {
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
} as const;

/** Font sizes in px; line heights are unitless multipliers. */
export const fontSize = {
  xs: 12,
  sm: 14,
  md: 16,
  lg: 18,
  xl: 22,
  "2xl": 28,
  "3xl": 36,
} as const;

export const fontWeight = {
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
} as const;
export const lineHeight = { tight: 1.2, normal: 1.5 } as const;

/** Spacing scale in px (4px base). */
export const space = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
} as const;

export const radius = { sm: 6, md: 10, lg: 16, xl: 24, full: 9999 } as const;

/** Minimum interactive target size in px (WCAG 2.2 AA requires 24; we use 44 for one-handed use). */
export const touchTarget = 44;

/** CSS box-shadows. Native consumers derive elevation from the numeric `elevation` map. */
export const shadow: Record<ThemeName, { sm: string; md: string; lg: string }> =
  {
    light: {
      sm: "0 1px 2px rgba(20, 33, 27, 0.12)",
      md: "0 4px 12px rgba(20, 33, 27, 0.14)",
      lg: "0 12px 32px rgba(20, 33, 27, 0.2)",
    },
    dark: {
      sm: "0 1px 2px rgba(0, 0, 0, 0.5)",
      md: "0 4px 12px rgba(0, 0, 0, 0.5)",
      lg: "0 12px 32px rgba(0, 0, 0, 0.6)",
    },
  };
export const elevation = { sm: 1, md: 4, lg: 12 } as const;

/** Motion durations in ms. All collapse to 0 when reduced motion is requested. */
export const duration = { fast: 100, normal: 200, slow: 350 } as const;
export const easing = {
  standard: "cubic-bezier(0.2, 0, 0, 1)",
  emphasized: "cubic-bezier(0.3, 0, 0, 1)",
} as const;

/** Responsive breakpoints in px. Bottom navigation below `md`, side navigation from `md`. */
export const breakpoint = { sm: 480, md: 768, lg: 1100 } as const;
