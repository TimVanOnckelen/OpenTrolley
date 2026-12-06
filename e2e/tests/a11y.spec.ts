import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

import { addItem, createList, shot, signIn, status } from "./helpers.js";

/**
 * Accessibility (issue #26, SPEC 6.4): axe scans of every web and admin route in
 * light and dark, reflow at 320 CSS px (= 200% zoom of a 640 px viewport), and a
 * keyboard-only walkthrough of the core flow. Needs a fresh database (first-run setup).
 */
test.describe.configure({ mode: "serial" });

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SCHEMES = ["light", "dark"] as const;
const NARROW = { width: 320, height: 640 };
const WIDE = { width: 1280, height: 800 };

let listId = "";

async function scan(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({
    // @axe-core/playwright bundles its own playwright-core typings.
    page: page as unknown as ConstructorParameters<
      typeof AxeBuilder
    >[0]["page"],
  })
    .withTags(TAGS)
    .analyze();
  const summary = results.violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(" "))
        .join("\n  ")}`,
  );
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

async function noHorizontalScroll(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(
    overflow.scroll,
    `horizontal scroll on ${label} (${overflow.scroll} > ${overflow.client})`,
  ).toBeLessThanOrEqual(overflow.client);
}

async function newPage(
  browser: Browser,
  opts: {
    colorScheme?: "light" | "dark";
    viewport?: { width: number; height: number };
    reducedMotion?: "reduce";
  } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    colorScheme: opts.colorScheme ?? "light",
    viewport: opts.viewport ?? WIDE,
    ...(opts.reducedMotion ? { reducedMotion: opts.reducedMotion } : {}),
  });
  await signIn(context.request);
  return { context, page: await context.newPage() };
}

test("public pages have no violations (first-run setup, sign in)", async ({
  browser,
}) => {
  // Before anything signs in: the setup flow is still available on a fresh database.
  for (const scheme of SCHEMES) {
    const context = await browser.newContext({ colorScheme: scheme });
    const page = await context.newPage();
    await page.goto("/setup");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await scan(page, `/setup (${scheme})`);
    await context.close();
  }
});

test("seed a list with items", async ({ browser }) => {
  const { context, page } = await newPage(browser);
  await createList(page, "Accessibility groceries");
  listId = /\/lists\/([^/?#]+)/.exec(page.url())?.[1] ?? "";
  expect(listId).not.toBe("");
  for (const text of ["2 l milk", "Bread", "1.5 kg apple", "Cheese"]) {
    await addItem(page, text);
    await expect(
      page.getByRole("checkbox", {
        name: new RegExp(text.split(" ").pop()!, "i"),
      }),
    ).toBeVisible();
  }
  await context.close();
});

const webRoutes = (): [string, string][] => [
  ["lists", "/lists"],
  ["list detail", `/lists/${listId}`],
  ["shopping mode", `/lists/${listId}/shop`],
  ["list activity", `/lists/${listId}/activity`],
  ["activity", "/activity"],
  ["settings", "/settings"],
  ["not found", "/this-route-does-not-exist"],
];

for (const scheme of SCHEMES) {
  test(`web routes pass axe in ${scheme} mode`, async ({ browser }) => {
    const { context, page } = await newPage(browser, { colorScheme: scheme });
    for (const [name, path] of webRoutes()) {
      await page.goto(path);
      await expect(page.getByRole("main")).toBeVisible();
      await page.waitForLoadState("networkidle");
      await scan(page, `${name} (${scheme})`);
    }
    await context.close();
  });

  test(`web routes reflow at 320 px / 200% zoom in ${scheme} mode`, async ({
    browser,
  }) => {
    const { context, page } = await newPage(browser, {
      colorScheme: scheme,
      viewport: NARROW,
    });
    for (const [name, path] of webRoutes()) {
      await page.goto(path);
      await expect(page.getByRole("main")).toBeVisible();
      await page.waitForLoadState("networkidle");
      await noHorizontalScroll(page, name);
      await scan(page, `${name} at 320 px (${scheme})`);
    }
    await context.close();
  });
}

test("narrow quick add keeps the Add button fully visible", async ({
  browser,
}) => {
  const { context, page } = await newPage(browser, { viewport: NARROW });
  await page.goto(`/lists/${listId}`);
  const input = page.getByRole("combobox", { name: "Add an item" });
  await expect(input).toBeVisible();
  await shot(page, "a11y-quick-add-320");
  const add = page.getByRole("button", { name: "Add", exact: true });
  const box = await add.boundingBox();
  const inputBox = await input.boundingBox();
  expect(box).not.toBeNull();
  expect(inputBox).not.toBeNull();
  expect(box!.x + box!.width).toBeLessThanOrEqual(NARROW.width);
  expect(inputBox!.x + inputBox!.width).toBeLessThanOrEqual(box!.x + 1);
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  // With the Dutch label (longer) as well.
  await page.evaluate(() => localStorage.setItem("opentrolley.locale", "nl"));
  await page.reload();
  const addNl = page.getByRole("button", { name: "Toevoegen", exact: true });
  const nlBox = await addNl.boundingBox();
  expect(nlBox!.x + nlBox!.width).toBeLessThanOrEqual(NARROW.width);
  await shot(page, "a11y-quick-add-320-nl");
  await context.close();
});

test("reduced motion removes animations and transitions", async ({
  browser,
}) => {
  const { context, page } = await newPage(browser, {
    reducedMotion: "reduce",
  });
  await page.goto(`/lists/${listId}`);
  await expect(page.getByRole("main")).toBeVisible();
  const offenders = await page.evaluate(() => {
    const seconds = (v: string) =>
      v
        .split(",")
        .map((x) => parseFloat(x) * (x.trim().endsWith("ms") ? 0.001 : 1));
    return Array.from(document.querySelectorAll("*"))
      .filter((el) => {
        const s = getComputedStyle(el);
        return (
          seconds(s.transitionDuration).some((d) => d > 0.01) ||
          seconds(s.animationDuration).some((d) => d > 0.01)
        );
      })
      .map((el) => el.tagName + "." + el.className)
      .slice(0, 5);
  });
  expect(offenders).toEqual([]);
  await context.close();
});

/** Tab until the focused element matches, asserting each stop has a visible focus indicator. */
async function tabTo(
  page: Page,
  matches: (el: { name: string; role: string; tag: string }) => boolean,
  max = 60,
  key = "Tab",
): Promise<void> {
  const seen: string[] = [];
  for (let i = 0; i < max; i++) {
    await page.keyboard.press(key);
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const outline =
        cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2;
      const shadow = cs.boxShadow !== "none";
      const border = el.matches("input,select,textarea");
      return {
        name:
          (el.getAttribute("aria-label") ??
            ((el as HTMLInputElement).labels?.[0]?.textContent ?? "").trim()) ||
          (el.textContent ?? "").trim().slice(0, 80),
        role: el.getAttribute("role") ?? "",
        tag: el.tagName.toLowerCase(),
        visible: outline || shadow || border,
      };
    });
    if (!info) continue;
    expect(info.visible, `focus indicator on ${info.tag} "${info.name}"`).toBe(
      true,
    );
    seen.push(`${info.tag}:${info.name}`);
    if (matches(info)) return;
  }
  throw new Error(
    `element not reachable with the keyboard; visited: ${seen.join(" | ")}`,
  );
}

test("core flow works with the keyboard only, with visible focus", async ({
  browser,
}) => {
  const { context, page } = await newPage(browser);
  await page.goto("/lists");
  await expect(page.getByRole("main")).toBeVisible();

  // Skip link is the first stop and moves focus into the content.
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" }),
  ).toBeFocused();

  // Create a list.
  await tabTo(page, (e) => e.tag === "button" && /Create list/.test(e.name));
  await page.keyboard.press("Enter");
  await expect(page.getByLabel(/^List name/)).toBeFocused();
  await page.keyboard.type("Keyboard only list");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("link", { name: /Keyboard only list/ }),
  ).toBeVisible();
  await tabTo(page, (e) => e.tag === "a" && /Keyboard only list/.test(e.name));
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveAttribute("data-state", "synced");

  // Quick add with the keyboard.
  await tabTo(page, (e) => e.role === "combobox");
  await page.keyboard.type("3 apples");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("checkbox", { name: /apple/i })).toBeVisible();
  // Focus returns to the input after adding, so a second item can follow at once.
  await expect(
    page.getByRole("combobox", { name: "Add an item" }),
  ).toBeFocused();
  await page.keyboard.type("bananas");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("checkbox", { name: /banana/i })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /apple/i })).toBeVisible();

  // Check the item with Space.
  await tabTo(page, (e) => /apple/i.test(e.name) || e.tag === "input");
  const apples = page.getByRole("checkbox", { name: /apple/i });
  for (
    let i = 0;
    i < 10 && !(await apples.evaluate((e) => e === document.activeElement));
    i++
  ) {
    await tabTo(page, () => true, 1);
  }
  await expect(apples).toBeFocused();
  await page.keyboard.press("Space");
  await expect(apples).toBeChecked();

  // Shopping mode.
  await tabTo(page, (e) => /Shopping mode/.test(e.name), 60, "Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("link", { name: "Exit shopping mode" }),
  ).toBeVisible();
  await shot(page, "a11y-keyboard-shopping-mode");
  await tabTo(page, (e) => /banana/i.test(e.name));
  await page.keyboard.press("Space");
  await expect(page.getByRole("checkbox", { name: /banana/i })).toBeChecked();
  await tabTo(page, (e) => /Exit shopping mode/.test(e.name), 60, "Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("combobox", { name: "Add an item" }),
  ).toBeVisible();
  await context.close();
});

test("admin routes pass axe in light and dark and reflow at 320 px", async ({
  browser,
}) => {
  const routes = [
    "members",
    "invites",
    "recovery",
    "categories",
    "settings",
    "status",
  ];
  for (const scheme of SCHEMES) {
    for (const viewport of [WIDE, NARROW]) {
      const { context, page } = await newPage(browser, {
        colorScheme: scheme,
        viewport,
      });
      for (const route of routes) {
        await page.goto(`/admin/${route}`);
        await expect(page.getByRole("main")).toBeVisible();
        await page.waitForLoadState("networkidle");
        const label = `admin/${route} (${scheme}, ${viewport.width}px)`;
        if (viewport.width === NARROW.width) {
          await noHorizontalScroll(page, label);
        }
        await scan(page, label);
      }
      await context.close();
    }
  }
});
