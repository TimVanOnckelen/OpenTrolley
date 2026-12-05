import { describe, expect, it } from "vitest";

import {
  colors,
  contrastRatio,
  nativeThemes,
  nonTextContrastPairs,
  textContrastPairs,
  tokensCss,
  type ThemeName,
} from "./index.js";

const themes: ThemeName[] = ["light", "dark"];

describe("contrastRatio", () => {
  it("matches known WCAG values", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
    expect(contrastRatio("#fff", "#fff")).toBe(1);
  });
});

describe.each(themes)("%s theme contrast", (theme) => {
  it.each(textContrastPairs)("text token %s on %s reaches 4.5:1", (fg, bg) => {
    expect(
      contrastRatio(colors[theme][fg], colors[theme][bg]),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it.each(nonTextContrastPairs)(
    "non-text token %s on %s reaches 3:1",
    (fg, bg) => {
      expect(
        contrastRatio(colors[theme][fg], colors[theme][bg]),
      ).toBeGreaterThanOrEqual(3);
    },
  );
});

describe("outputs", () => {
  it("defines the same color keys for light and dark", () => {
    expect(Object.keys(colors.dark).sort()).toEqual(
      Object.keys(colors.light).sort(),
    );
  });

  it("emits CSS custom properties for both themes and reduced motion", () => {
    const css = tokensCss();
    expect(css).toContain("--ot-color-primary: #0b6b4f;");
    expect(css).toContain('[data-theme="dark"]');
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain("--ot-duration-normal: 200ms;");
  });

  it("emits native themes with numeric spacing and string font weights", () => {
    expect(nativeThemes.dark.colors.bg).toBe(colors.dark.bg);
    expect(nativeThemes.light.space[4]).toBe(16);
    expect(nativeThemes.light.fontWeight.bold).toBe("700");
  });
});
