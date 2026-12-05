import {
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

import { TogglableProxy } from "./proxy.js";

export const BACKEND_PORT = Number(process.env.E2E_PORT ?? 3457);
export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
export const USER = {
  email: "e2e@example.test",
  password: "correct horse battery staple 42",
  displayName: "E2E Sam",
};
const SHOTS = process.env.E2E_SCREENSHOT_DIR;

export async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** First-run setup on the first call, sign-in afterwards (same cookie jar as the page). */
export async function signIn(api: APIRequestContext): Promise<void> {
  const setup = await api.post("/api/v1/setup", {
    data: { ...USER, householdName: "E2E household" },
  });
  if (setup.ok()) return;
  const login = await api.post("/api/v1/auth/login", {
    data: { email: USER.email, password: USER.password },
  });
  expect(login.ok(), await login.text()).toBe(true);
}

export const status = (page: Page) => page.getByTestId("sync-status");

export async function addItem(page: Page, text: string): Promise<void> {
  const input = page.getByRole("combobox", { name: "Add an item" });
  await input.fill(text);
  await input.press("Enter");
}

/** A browser profile ("device") behind its own network switch. */
export interface Device {
  context: BrowserContext;
  page: Page;
  setOffline(offline: boolean): Promise<void>;
  setWebSocketBlocked(blocked: boolean): void;
  close(): Promise<void>;
}

export async function newDevice(
  browser: Browser,
  signInAs: (api: APIRequestContext) => Promise<void> = signIn,
): Promise<Device> {
  const proxy = new TogglableProxy(BACKEND_PORT);
  const baseURL = await proxy.start();
  const context = await browser.newContext({ baseURL });
  await signInAs(context.request);
  const page = await context.newPage();
  return {
    context,
    page,
    /** Drops only WebSocket connections; REST keeps working. */
    setWebSocketBlocked: (blocked: boolean) =>
      proxy.setWebSocketBlocked(blocked),
    async setOffline(offline) {
      proxy.setOffline(offline);
      // Also flips navigator.onLine / online and offline events, like a real browser.
      await context.setOffline(offline);
    },
    async close() {
      await context.close();
      await proxy.stop();
    },
  };
}

export async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The app shell is precached; reload so the page is controlled by the worker.
  await page.waitForFunction(async () => (await caches.keys()).length > 0);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/** Ground truth straight from the backend, bypassing any device. */
export async function serverApi(): Promise<APIRequestContext> {
  const api = await playwrightRequest.newContext({ baseURL: BACKEND_URL });
  await signIn(api);
  return api;
}

export async function serverItems(api: APIRequestContext, name: string) {
  const lists = (await (await api.get("/api/v1/lists")).json()) as {
    lists: { id: string; name: string }[];
  };
  const id = lists.lists.find((l) => l.name === name)!.id;
  const res = await api.get(`/api/v1/lists/${id}/items`);
  const { items } = (await res.json()) as {
    items: { name: string; checked: boolean; quantity: string | null }[];
  };
  return items;
}

export async function createList(page: Page, name: string): Promise<void> {
  await page.goto("/lists");
  await page.getByRole("button", { name: "Create list" }).first().click();
  await page.getByLabel(/^List name/).fill(name);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("link", { name: new RegExp(name) }).click();
  await expect(status(page)).toHaveAttribute("data-state", "synced");
}
