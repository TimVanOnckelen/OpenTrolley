import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Lint-style scan: user-facing text in JSX must come from the dictionaries
 * (SPEC 6.4 / AGENTS.md "no hardcoded UI text").
 */
const ROOT = join(import.meta.dirname, "..");
const ATTRS =
  /\b(aria-label|aria-description|placeholder|title|alt)="([^"{]*[A-Za-z]{2,}[^"]*)"/g;
// Text node: `>Some words<`.
const TEXT = />\s*([A-Za-z][A-Za-z ,.'!?-]{2,})\s*</g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [p] : [];
  });
}

export function findLiterals(root: string): string[] {
  const found: string[] = [];
  for (const file of files(root)) {
    const src = readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/=>/g, "=@");
    for (const re of [ATTRS, TEXT]) {
      re.lastIndex = 0;
      for (let m = re.exec(src); m; m = re.exec(src)) {
        const line = src.slice(0, m.index).split("\n").length;
        found.push(`${relative(root, file)}:${line} ${m[0].trim()}`);
      }
    }
  }
  return found;
}

describe("no hardcoded user-facing strings in JSX", () => {
  it("finds none in web/src", () => {
    expect(findLiterals(ROOT)).toEqual([]);
  });
});
