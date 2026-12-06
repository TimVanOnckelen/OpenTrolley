// Lighthouse-like metrics for the production web build, measured with Playwright
// against the seeded "huge list" (cold load with an empty HTTP cache, 4x CPU throttle
// optional via PERF_CPU_THROTTLE). Fails when a budget is exceeded.
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { Api, BASE_URL } from "./lib.mjs";

const STATE = process.env.PERF_STATE ?? "e2e/perf/.state.json";
const OUT = process.env.PERF_VITALS ?? "e2e/perf/.web-results.json";
const THROTTLE = Number(process.env.PERF_CPU_THROTTLE ?? 4);
// Budgets (ms / count) on a 4x throttled CPU, roughly a mid-range phone.
const BUDGET = {
  lcp: 4000,
  interactive: 5000,
  itemsRendered: 8000,
  totalBlockingTime: 1500,
  domNodes: 30000,
  checkLatency: 500,
};

const state = JSON.parse(readFileSync(STATE, "utf8"));
const api = new Api();
await api.signIn();

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 412, height: 915 },
});
const cookies = api.cookie.split("; ").map((c) => {
  const [name, ...rest] = c.split("=");
  return { name, value: rest.join("="), url: BASE_URL };
});
await context.addCookies(cookies);
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
if (THROTTLE > 1)
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });

await page.addInitScript(() => {
  window.__perf = { lcp: 0, longTasks: [] };
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) window.__perf.lcp = e.startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((l) => {
    for (const e of l.getEntries())
      window.__perf.longTasks.push([e.startTime, e.duration]);
  }).observe({ type: "longtask", buffered: true });
});

async function load(path, readySelector, minItems = 0) {
  const t0 = Date.now();
  await page.goto(`${BASE_URL}${path}`, { waitUntil: "commit" });
  await page
    .locator(readySelector)
    .first()
    .waitFor({ state: "visible", timeout: 60000 });
  const interactive = Date.now() - t0;
  if (minItems > 0) {
    await page.waitForFunction(
      (n) => document.querySelectorAll('input[type="checkbox"]').length >= n,
      minItems,
      { timeout: 60000 },
    );
  }
  const itemsRendered = Date.now() - t0;
  await page.waitForLoadState("networkidle");
  const m = await page.evaluate(() => {
    const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    const tbt = window.__perf.longTasks
      .filter(([start]) => start >= (fcp?.startTime ?? 0))
      .reduce((n, [, d]) => n + Math.max(0, d - 50), 0);
    return {
      fcp: Math.round(fcp?.startTime ?? 0),
      lcp: Math.round(window.__perf.lcp),
      totalBlockingTime: Math.round(tbt),
      domNodes: document.querySelectorAll("*").length,
    };
  });
  return { path, interactive, itemsRendered, ...m };
}

const results = [];
results.push({
  name: "lists",
  ...(await load("/lists", "main h1")),
});
results.push({
  name: `list detail (${(state.items / 2) | 0}+ items)`,
  ...(await load(
    `/lists/${state.hugeListId}`,
    '[role="combobox"]',
    50, // first window; the rest renders on demand
  )),
});

// Interaction: time from click until the item is rendered as completed (it leaves the
// active list, so the number of checked boxes grows by one).
const countChecked = () =>
  page.evaluate(
    () => document.querySelectorAll('input[type="checkbox"]:checked').length,
  );
const before = await countChecked();
const box = page.locator('input[type="checkbox"]:not(:checked)').nth(5);
const t0 = Date.now();
await box.click();
await page.waitForFunction(
  (n) => document.querySelectorAll('input[type="checkbox"]:checked').length > n,
  before,
);
const checkLatency = Date.now() - t0;
results.push({ name: "check an item in the huge list", checkLatency });

results.push({
  name: "shopping mode (huge list)",
  ...(await load(`/lists/${state.hugeListId}/shop`, "main h1", 20)),
});

await browser.close();
console.log(JSON.stringify(results, null, 2));
writeFileSync(OUT, JSON.stringify(results, null, 2));

const over = [];
for (const r of results) {
  for (const key of Object.keys(BUDGET)) {
    if (typeof r[key] === "number" && r[key] > BUDGET[key]) {
      over.push(`${r.name}: ${key} ${r[key]} > ${BUDGET[key]}`);
    }
  }
}
if (over.length > 0) {
  console.error(`\nFAIL web budgets:\n  ${over.join("\n  ")}`);
  process.exit(1);
}
console.log("\nOK: web budgets met");
