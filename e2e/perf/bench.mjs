// API latency benchmark against a seeded server (see seed.mjs / run.mjs).
// Fails (exit 1) when any p95 exceeds PERF_P95_BUDGET_MS (SPEC 9.1: 500 ms).
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { Api, pool, percentile, timed } from "./lib.mjs";

const BUDGET_MS = Number(process.env.PERF_P95_BUDGET_MS ?? 500);
const ROUNDS = Number(process.env.PERF_ROUNDS ?? 100);
const DEVICES = Number(process.env.PERF_DEVICES ?? 50);
const STATE = process.env.PERF_STATE ?? "e2e/perf/.state.json";
const OUT = process.env.PERF_RESULTS ?? "e2e/perf/.api-results.json";

const state = JSON.parse(readFileSync(STATE, "utf8"));
const api = new Api();
await api.signIn();

const first = await api.request("GET", "/api/v1/sync/pull?limit=500");
const cursor = first.json.cursor;

const scenarios = [
  ["GET /lists", () => api.request("GET", "/api/v1/lists")],
  [
    "GET list detail (huge list items)",
    () => api.request("GET", `/api/v1/lists/${state.hugeListId}/items`),
  ],
  [
    "GET suggestions q=mi",
    () =>
      api.request(
        "GET",
        `/api/v1/suggestions?q=mi&listId=${state.hugeListId}&locale=en`,
      ),
  ],
  [
    "GET suggestions (empty query)",
    () =>
      api.request(
        "GET",
        `/api/v1/suggestions?q=&listId=${state.hugeListId}&locale=en`,
      ),
  ],
  [
    "GET sync/pull (first page, limit 200)",
    () => api.request("GET", "/api/v1/sync/pull?limit=200"),
  ],
  [
    "GET sync/pull (incremental, up to date)",
    () => api.request("GET", `/api/v1/sync/pull?cursor=${cursor}`),
  ],
  ["GET activity", () => api.request("GET", "/api/v1/activity?limit=50")],
];

function summarize(label, samples, failures) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    label,
    n: samples.length,
    failures,
    p50: Math.round(percentile(sorted, 50)),
    p95: Math.round(percentile(sorted, 95)),
    max: Math.round(sorted[sorted.length - 1] ?? 0),
  };
}

const rows = [];
for (const [label, run] of scenarios) {
  await run(); // warm-up (JIT, connection, prepared statements)
  const samples = [];
  let failures = 0;
  for (let i = 0; i < ROUNDS; i++) {
    const { ms, result } = await timed(run);
    if (!result.ok) failures++;
    samples.push(ms);
  }
  rows.push({ phase: "serial", ...summarize(label, samples, failures) });
}

// The suggestions (240/min) and sync (600/min) routes are rate limited per user and the benchmark
// uses a single user: let the one-minute window reset so the concurrent phase is not throttled.
console.log("waiting 61 s for the per-user rate limit window to reset...");
await sleep(61_000);

// 50 devices polling at once: each runs the whole read mix a few times.
for (const [label, run] of scenarios) {
  const samples = [];
  let failures = 0;
  const statuses = new Set();
  // Devices do not hammer in lockstep: each request starts after a random think time
  // (0-2 s, ~50 requests/s overall for 50 devices, far above realistic polling).
  // 2 requests per device per endpoint keeps the sync routes under their per-user rate limits (sync 600/min, suggestions 240/min).
  const tasks = Array.from({ length: DEVICES * 2 }, () => async () => {
    await sleep(Math.random() * 2000);
    const { ms, result } = await timed(run);
    if (!result.ok) {
      failures++;
      statuses.add(result.status);
    }
    samples.push(ms);
  });
  await pool(tasks, DEVICES);
  rows.push({
    phase: `${DEVICES} concurrent`,
    ...summarize(label, samples, failures),
    statuses: [...statuses],
  });
}

console.log(
  "\nphase".padEnd(20) +
    "endpoint".padEnd(44) +
    "n".padStart(5) +
    "p50".padStart(7) +
    "p95".padStart(7) +
    "max".padStart(7),
);
for (const r of rows) {
  console.log(
    r.phase.padEnd(20) +
      r.label.padEnd(44) +
      String(r.n).padStart(5) +
      String(r.p50).padStart(7) +
      String(r.p95).padStart(7) +
      String(r.max).padStart(7) +
      (r.failures
        ? `  ${r.failures} FAILED (HTTP ${r.statuses?.join(",")})`
        : ""),
  );
}
writeFileSync(OUT, JSON.stringify(rows, null, 2));

const bad = rows.filter((r) => r.p95 > BUDGET_MS || r.failures > 0);
if (bad.length > 0) {
  console.error(
    `\nFAIL: ${bad.length} scenario(s) over the ${BUDGET_MS} ms p95 budget or failing.`,
  );
  process.exit(1);
}
console.log(`\nOK: all p95 <= ${BUDGET_MS} ms`);
