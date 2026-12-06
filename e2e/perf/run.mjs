// `npm run perf`: release-build performance run.
//   1. bundle size budget (needs built web + admin)
//   2. fresh PostgreSQL database `ot_perf`, built backend (dist/) serving the built PWA
//   3. seed a large household, API p95 benchmark, Playwright web metrics
// Not part of `npm run check`. See website/developers/performance.md.
import { execFileSync, spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

process.chdir(new URL("../..", import.meta.url).pathname);

const PORT = process.env.PERF_PORT ?? "3458";
const DB = process.env.PERF_DB ?? "ot_perf";
const PG = {
  user: process.env.PGUSER ?? "opentrolley",
  password: process.env.PGPASSWORD ?? "opentrolley",
  host: process.env.PGHOST ?? "localhost",
};
const DATABASE_URL =
  process.env.PERF_DATABASE_URL ??
  `postgresql://${PG.user}:${PG.password}@${PG.host}:5432/${DB}`;
const env = { ...process.env, PERF_BASE_URL: `http://127.0.0.1:${PORT}` };

function sh(cmd, args, opts = {}) {
  execFileSync(cmd, args, { stdio: "inherit", env, ...opts });
}

console.log("== bundle budget");
sh("node", ["e2e/perf/bundle-budget.mjs"]);

const reuse = process.env.PERF_REUSE === "1"; // keep the seeded database from the last run
if (!process.env.PERF_DATABASE_URL && !reuse) {
  const pgEnv = { ...env, PGPASSWORD: PG.password };
  const args = ["-h", PG.host, "-U", PG.user];
  sh("dropdb", [...args, "--if-exists", "--force", DB], { env: pgEnv });
  sh("createdb", [...args, DB], { env: pgEnv });
}

console.log("== starting the built backend");
const server = spawn("node", ["backend/dist/server.js"], {
  env: {
    ...env,
    NODE_ENV: "development",
    HOST: "127.0.0.1",
    PORT,
    DATABASE_URL,
    LOG_LEVEL: "warn",
    DATA_DIR: ".perf-data",
    JOBS_ENABLED: "false",
    LOGIN_RATE_LIMIT_MAX: "100000",
  },
  stdio: ["ignore", "inherit", "inherit"],
});
let exitCode = 0;
try {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/healthz`);
      if (res.ok) break;
    } catch {
      // not up yet
    }
    if (i > 120) throw new Error("backend did not start");
    await sleep(500);
  }
  if (!reuse) {
    console.log("== seeding");
    sh("node", ["e2e/perf/seed.mjs"]);
  }
  console.log("== API latency");
  sh("node", ["e2e/perf/bench.mjs"]);
  console.log("== web metrics");
  sh("node", ["e2e/perf/web-vitals.mjs"]);
} catch {
  exitCode = 1;
} finally {
  server.kill("SIGTERM");
}
process.exit(exitCode);
