import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Static accessibility audit over the React Native screens and UI components
 * (WCAG 2.2 AA / VoiceOver / TalkBack). It cannot replace device testing
 * (website/developers/accessibility.md) but catches the regressions that are cheap to catch:
 * interactive elements without role/label, unlabelled inputs and fixed heights.
 */
const ROOT = join(import.meta.dirname, "..");
const DIRS = ["app", "src/ui"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx$/.test(name) ? [p] : [];
  });
}

/** Opening tags of `<Name ... >` with their full attribute text (brace aware). */
function tags(source: string, name: string): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = [];
  const re = new RegExp(`<${name}(?=[\\s>/])`, "g");
  for (let m = re.exec(source); m; m = re.exec(source)) {
    let depth = 0;
    let i = m.index + m[0].length;
    for (; i < source.length; i++) {
      const c = source[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0 && source[i - 1] !== "=") break;
    }
    out.push({
      text: source.slice(m.index, i + 1),
      line: source.slice(0, m.index).split("\n").length,
    });
  }
  return out;
}

const sources = DIRS.flatMap((d) => files(join(ROOT, d))).map((file) => ({
  file: relative(ROOT, file),
  source: readFileSync(file, "utf8"),
}));

function violations(name: string, ok: (tag: string) => boolean): string[] {
  return sources.flatMap(({ file, source }) =>
    tags(source, name)
      .filter((t) => !ok(t.text))
      .map((t) => `${file}:${t.line} <${name}>`),
  );
}

describe("mobile accessibility audit", () => {
  it("every Pressable has a role and a label (or is explicitly hidden)", () => {
    expect(
      violations(
        "Pressable",
        (t) =>
          /accessibilityRole=/.test(t) &&
          (/accessibilityLabel=/.test(t) || /accessible=\{false\}/.test(t)),
      ),
    ).toEqual([]);
  });

  it("toggle-like controls expose accessibilityState", () => {
    expect(
      violations(
        "Pressable",
        (t) =>
          !/accessibilityRole="(checkbox|switch|radio|tab)"/.test(t) ||
          /accessibilityState=/.test(t),
      ),
    ).toEqual([]);
  });

  it("every TextInput and Switch is labelled", () => {
    expect([
      ...violations("TextInput", (t) => /accessibilityLabel=/.test(t)),
      ...violations("Switch", (t) => /accessibilityLabel=/.test(t)),
    ]).toEqual([]);
  });

  it("no fixed text heights that would clip large dynamic type", () => {
    const bad = sources.flatMap(({ file, source }) =>
      tags(source, "Text")
        .filter(
          (t) =>
            /[^n]\bheight:\s*\d+/.test(t.text) && !/minHeight/.test(t.text),
        )
        .map((t) => `${file}:${t.line}`),
    );
    expect(bad).toEqual([]);
  });

  it("font scaling is capped, never disabled", () => {
    const all = sources.map((s) => s.source).join("\n");
    expect(all).not.toMatch(/allowFontScaling=\{false\}/);
    expect(all).toMatch(/maxFontSizeMultiplier=\{MAX_FONT_SCALE\}/);
  });

  it("the shopping mode list is virtualized", () => {
    const shop = readFileSync(join(ROOT, "app/list/[id]/shop.tsx"), "utf8");
    expect(shop).toMatch(/<SectionList/);
    expect(shop).not.toMatch(/<ScrollView/);
  });
});
