// Bundle size budget for the production web build and admin UI (gzip).
// Usage: node e2e/perf/bundle-budget.mjs   (run `npm run build` first)
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const KB = 1024;
const targets = [
  {
    name: "web",
    dir: "web/dist/assets",
    // Main entry chunk, total JS and CSS (gzip bytes).
    budgets: { entryJs: 250 * KB, totalJs: 350 * KB, css: 30 * KB },
  },
  {
    name: "admin",
    dir: "backend/admin/dist/assets",
    budgets: { entryJs: 200 * KB, totalJs: 250 * KB, css: 30 * KB },
  },
];

let failed = false;
for (const t of targets) {
  const files = readdirSync(t.dir).map((f) => ({
    f,
    gz: gzipSync(readFileSync(join(t.dir, f))).length,
  }));
  const js = files.filter((x) => x.f.endsWith(".js"));
  const css = files.filter((x) => x.f.endsWith(".css"));
  const entry = js
    .filter((x) => x.f.startsWith("index-"))
    .sort((a, b) => b.gz - a.gz)[0];
  const sum = (xs) => xs.reduce((n, x) => n + x.gz, 0);
  const checks = [
    ["entry JS", entry?.gz ?? 0, t.budgets.entryJs],
    ["total JS", sum(js), t.budgets.totalJs],
    ["CSS", sum(css), t.budgets.css],
  ];
  for (const [label, size, budget] of checks) {
    const ok = size <= budget;
    if (!ok) failed = true;
    console.log(
      `${ok ? "ok  " : "FAIL"} ${t.name} ${label}: ${(size / KB).toFixed(1)} KB gzip (budget ${(budget / KB).toFixed(0)} KB)`,
    );
  }
}
process.exit(failed ? 1 : 0);
