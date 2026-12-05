import {
  breakpoint,
  colors,
  duration,
  elevation,
  fontSize,
  fontWeight,
  lineHeight,
  radius,
  space,
  touchTarget,
  type ColorTokens,
  type ThemeName,
} from "./tokens.js";

/**
 * React Native-consumable tokens: plain numbers (dp) and color strings only,
 * no CSS units, no `rem`, no shadow strings. Safe to import from Expo/Metro.
 */
export interface NativeTheme {
  colors: ColorTokens;
  space: typeof space;
  radius: typeof radius;
  fontSize: typeof fontSize;
  fontWeight: { [K in keyof typeof fontWeight]: `${(typeof fontWeight)[K]}` };
  lineHeight: typeof lineHeight;
  duration: typeof duration;
  elevation: typeof elevation;
  breakpoint: typeof breakpoint;
  touchTarget: number;
}

export function nativeTheme(theme: ThemeName): NativeTheme {
  return {
    colors: colors[theme],
    space,
    radius,
    fontSize,
    // React Native expects string font weights.
    fontWeight: Object.fromEntries(
      Object.entries(fontWeight).map(([k, v]) => [k, String(v)]),
    ) as NativeTheme["fontWeight"],
    lineHeight,
    duration,
    elevation,
    breakpoint,
    touchTarget,
  };
}

export const nativeThemes: Record<ThemeName, NativeTheme> = {
  light: nativeTheme("light"),
  dark: nativeTheme("dark"),
};
