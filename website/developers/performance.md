# Performance

SPEC 9.1 sets the release test profile (25 members, 100 lists, up to 1,000 active items per list, 50
connected devices, multi-year activity) with a p95 server handling target below 500 ms for core reads and
mutations on modest x86_64/ARM home-server hardware. This page lists the budgets, how they are measured and the
latest results. Offline startup shows cached content (IndexedDB replica) before any network refresh.

## Run it

```sh
# PostgreSQL on localhost (or set PERF_DATABASE_URL to an empty database); Chromium for the web metrics
npx playwright install chromium
npm run perf
```

`npm run perf` (not part of `npm run check`) builds the web app, admin UI and backend (release builds), checks the
bundle budget, recreates the database `ot_perf`, starts `backend/dist/server.js` (which serves the built PWA),
seeds a large household through the real API, then runs the API benchmark and the web metrics. It exits non-zero
when any budget is exceeded. Scripts live in `e2e/perf/`:

| Script              | Purpose                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------- |
| `bundle-budget.mjs` | gzip size budgets for the web and admin bundles (`node e2e/perf/bundle-budget.mjs` after a build)             |
| `seed.mjs`          | `PERF_LISTS=20 PERF_ITEMS=2000 PERF_ACTIVITY=5000` (defaults): half the items go to one "Huge list"           |
| `bench.mjs`         | serial (100 rounds) and 50-device concurrent p50/p95/max per endpoint, fails above `PERF_P95_BUDGET_MS` (500) |
| `web-vitals.mjs`    | Playwright (Chromium, 4x CPU throttle, 412 px viewport): FCP, LCP, interactive, TBT, DOM nodes, check latency |
| `run.mjs`           | orchestrates the above; `PERF_REUSE=1` keeps the seeded database and skips seeding                            |

For the full release profile use `PERF_LISTS=100 PERF_ITEMS=3000 PERF_ACTIVITY=50000 npm run perf` (a 1,000 item list is the
largest the seed creates when `PERF_ITEMS / 2 = 1000`).

## Budgets

| Area                         | Budget                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------- |
| API p95 (reads, serial)      | < 500 ms (SPEC 9.1), measured on a 1,000 item list, 2,000 items and 5,000 activity rows |
| API p95 (50 devices at once) | < 500 ms                                                                                |
| Web entry JS                 | <= 250 KB gzip (total JS <= 350 KB), CSS <= 30 KB                                       |
| Admin entry JS               | <= 200 KB gzip (total JS <= 250 KB), CSS <= 30 KB                                       |
| LCP (4x CPU throttle)        | <= 4 s                                                                                  |
| Time to interactive proxy    | quick-add input visible <= 5 s, items rendered <= 8 s                                   |
| Total blocking time          | <= 1.5 s on the 1,000 item list                                                         |
| DOM nodes                    | <= 30,000 on any page                                                                   |
| Check an item (huge list)    | click to rendered state <= 500 ms                                                       |

## Results

Environment: 4 vCPU, 16 GB RAM, Node 22, PostgreSQL 16 on the same host (so no network latency), release builds.
Seed: 20 lists, 2,000 items (1,000 in one list), about 5,000 activity rows.

API latency in ms (n = 100 per endpoint serial, 100 requests from 50 devices with random think time):

| Endpoint                       | serial p50 | serial p95 | 50 devices p95 |
| ------------------------------ | ---------: | ---------: | -------------: |
| `GET /lists`                   |          4 |          7 |             10 |
| `GET /lists/:id/items` (1,000) |         32 |         42 |            123 |
| `GET /suggestions?q=mi`        |         21 |         29 |             38 |
| `GET /suggestions` (empty)     |         20 |         26 |             51 |
| `GET /sync/pull` (first page)  |         14 |         21 |             38 |
| `GET /sync/pull` (up to date)  |         14 |         18 |             34 |
| `GET /activity`                |          4 |          4 |              7 |

Web (Chromium, 4x CPU throttle, 412 px wide, 1,000 item list):

| Metric                            | Before windowing |        After |
| --------------------------------- | ---------------: | -----------: |
| DOM nodes on list detail          |           20,954 |        1,668 |
| Total blocking time               |           917 ms |        61 ms |
| Check an item (click to rendered) |         1,980 ms |       277 ms |
| DOM nodes in shopping mode        |            9,905 |          724 |
| LCP list detail / lists           |     252 / 444 ms | 212 / 432 ms |

Bundles (gzip): web entry 148.5 KB, admin 105.1 KB.

## Optimizations found by these runs

- **Suggestions**: the "equivalent active item" lookup ran for every one of up to 500 learned candidates against
  all active items of the list (about 200 ms for an empty query, over 900 ms p95 with three concurrent
  requests). It now runs only for the returned suggestions (about 20 ms).
- **Web lists**: list detail and shopping mode render rows incrementally (`ProgressiveItems`: 60 rows, then more as
  the "Show more" row nears the viewport or when it is activated). Order, semantics and keyboard access are
  unchanged; the check interaction no longer re-renders 1,000 rows.
- **Mobile**: shopping mode is a windowed `SectionList` and list detail a `FlatList` (see [mobile.md](mobile.md)).

## Notes

- Authenticated endpoints are rate limited per user, not per IP: sync routes 600 requests per minute, suggestions 240
  per minute. The benchmark signs in as one user, so it keeps each of these below its limit (it pauses 61 s before the
  concurrent phase to let the window reset). Login and other unauthenticated routes are limited per client IP; behind a
  reverse proxy make sure the real client IP is forwarded.
- Numbers depend on the host. Re-run `npm run perf` on the target hardware (for example a Raspberry Pi 4/5 or an N100
  mini PC) and record the result in the release notes; adjust budgets only with a documented reason.
- Manual on-device checks (low-memory phone, years of retained activity, offline startup) are part of the release
  checklist in [accessibility.md](accessibility.md) and [mobile.md](mobile.md).
