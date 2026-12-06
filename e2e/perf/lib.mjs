// Shared helpers for the release-profile performance scripts (not part of `npm run check`).
import { performance } from "node:perf_hooks";

export const BASE_URL = process.env.PERF_BASE_URL ?? "http://127.0.0.1:3458";
export const OWNER = {
  email: "perf@example.test",
  password: "correct horse battery staple 42",
  displayName: "Perf Owner",
};

/** Minimal cookie-session client with the CSRF header on mutations. */
export class Api {
  cookie = "";
  csrf = "";

  async request(method, path, body) {
    const headers = { "content-type": "application/json" };
    if (this.cookie) headers.cookie = this.cookie;
    if (this.csrf && method !== "GET") headers["x-csrf-token"] = this.csrf;
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length > 0) {
      this.cookie = set.map((c) => c.split(";")[0]).join("; ");
    }
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    return { status: res.status, ok: res.ok, json };
  }

  async signIn() {
    const setup = await this.request("POST", "/api/v1/setup", {
      ...OWNER,
      householdName: "Perf household",
    });
    const res = setup.ok
      ? setup
      : await this.request("POST", "/api/v1/auth/login", {
          email: OWNER.email,
          password: OWNER.password,
        });
    if (!res.ok) throw new Error(`sign-in failed: ${JSON.stringify(res.json)}`);
    this.csrf = res.json.csrfToken;
    return res.json;
  }
}

/** Run `tasks` (functions returning promises) with at most `limit` in flight. */
export async function pool(tasks, limit) {
  let next = 0;
  const workers = Array.from({ length: limit }, async () => {
    while (next < tasks.length) {
      const i = next++;
      await tasks[i]();
    }
  });
  await Promise.all(workers);
}

export function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.ceil((p / 100) * sorted.length) - 1,
  );
  return sorted[Math.max(0, idx)];
}

export async function timed(fn) {
  const start = performance.now();
  const result = await fn();
  return { ms: performance.now() - start, result };
}
