import axe from "axe-core";
import { expect } from "vitest";

/**
 * Runs axe-core against a rendered subtree and fails with a readable list of violations.
 * `color-contrast` is disabled because jsdom has no layout/CSS engine; contrast is covered by
 * the design-token unit tests.
 */
export async function expectNoA11yViolations(
  node: Element = document.body,
): Promise<void> {
  const results = await axe.run(node, {
    rules: { "color-contrast": { enabled: false } },
  });
  const summary = results.violations.map(
    (v) =>
      `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`,
  );
  expect(summary).toEqual([]);
}
