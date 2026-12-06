// Seeds a large household through the real API so every invariant (ranks, sequence
// numbers, activity rows) is produced by the server itself.
//
//   PERF_LISTS=20 PERF_ITEMS=2000 PERF_ACTIVITY=5000 node e2e/perf/seed.mjs
//
// PERF_ITEMS is the total number of items; the first list gets half of them (the
// "huge list" used for rendering tests), the rest is spread over the other lists.
// Check/uncheck toggles top the activity log up to PERF_ACTIVITY rows.
import { writeFileSync } from "node:fs";
import { Api, pool } from "./lib.mjs";

const LISTS = Number(process.env.PERF_LISTS ?? 20);
const ITEMS = Number(process.env.PERF_ITEMS ?? 2000);
const ACTIVITY = Number(process.env.PERF_ACTIVITY ?? 5000);
const CONCURRENCY = Number(process.env.PERF_CONCURRENCY ?? 8);
const OUT = process.env.PERF_STATE ?? "e2e/perf/.state.json";

const WORDS = [
  "milk",
  "bread",
  "apples",
  "cheese",
  "pasta",
  "rice",
  "tomatoes",
  "onions",
  "butter",
  "yogurt",
  "coffee",
  "tea",
  "flour",
  "sugar",
  "carrots",
  "chicken",
  "eggs",
  "bananas",
  "soap",
  "paper",
];

export async function seed() {
  const api = new Api();
  await api.signIn();
  const started = Date.now();

  const lists = [];
  for (let i = 0; i < LISTS; i++) {
    const res = await api.request("POST", "/api/v1/lists", {
      name: i === 0 ? "Huge list" : `List ${i + 1}`,
    });
    if (!res.ok) throw new Error(`create list: ${JSON.stringify(res.json)}`);
    lists.push(res.json.list ?? res.json);
  }

  const bigShare = Math.floor(ITEMS / 2);
  const rest = LISTS > 1 ? Math.ceil((ITEMS - bigShare) / (LISTS - 1)) : 0;
  const items = [];
  const tasks = [];
  for (let n = 0; n < ITEMS; n++) {
    const list =
      n < bigShare || LISTS === 1 ? lists[0] : lists[1 + (n % (LISTS - 1))];
    const name = `${WORDS[n % WORDS.length]} ${n}`;
    tasks.push(async () => {
      const res = await api.request("POST", `/api/v1/lists/${list.id}/items`, {
        name,
        quantity: String((n % 5) + 1),
      });
      if (!res.ok) throw new Error(`create item: ${JSON.stringify(res.json)}`);
      items.push((res.json.item ?? res.json).id);
    });
  }
  await pool(tasks, CONCURRENCY);

  // Each item creation is one activity row; toggle until the target is reached.
  let activity = items.length + lists.length;
  const toggles = [];
  for (let i = 0; activity + toggles.length < ACTIVITY; i++) {
    const id = items[i % items.length];
    const verb = Math.floor(i / items.length) % 2 === 0 ? "check" : "uncheck";
    toggles.push(async () => {
      const res = await api.request("POST", `/api/v1/items/${id}/${verb}`, {});
      if (!res.ok && res.status !== 409) {
        throw new Error(`${verb}: ${JSON.stringify(res.json)}`);
      }
    });
  }
  await pool(toggles, CONCURRENCY);

  const state = {
    lists: lists.map((l) => l.id),
    hugeListId: lists[0].id,
    items: items.length,
    perListItems: rest,
  };
  writeFileSync(OUT, JSON.stringify(state, null, 2));
  console.log(
    `seeded ${lists.length} lists, ${items.length} items, ~${activity + toggles.length} activity rows in ${((Date.now() - started) / 1000).toFixed(1)}s`,
  );
  return state;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await seed();
}
