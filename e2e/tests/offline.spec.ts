import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

import { TogglableProxy } from "./proxy.js";

const BACKEND_PORT = Number(process.env.E2E_PORT ?? 3457);
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
const USER = {
  email: "e2e@example.test",
  password: "correct horse battery staple 42",
  displayName: "E2E Sam",
};
const SHOTS = process.env.E2E_SCREENSHOT_DIR;

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** First-run setup on the first call, sign-in afterwards (same cookie jar as the page). */
async function signIn(api: APIRequestContext): Promise<void> {
  const setup = await api.post("/api/v1/setup", {
    data: { ...USER, householdName: "E2E household" },
  });
  if (setup.ok()) return;
  const login = await api.post("/api/v1/auth/login", {
    data: { email: USER.email, password: USER.password },
  });
  expect(login.ok(), await login.text()).toBe(true);
}

const status = (page: Page) => page.getByTestId("sync-status");

async function addItem(page: Page, text: string): Promise<void> {
  const input = page.getByRole("combobox", { name: "Add an item" });
  await input.fill(text);
  await input.press("Enter");
}

/** A browser profile ("device") behind its own network switch. */
interface Device {
  context: BrowserContext;
  page: Page;
  setOffline(offline: boolean): Promise<void>;
  close(): Promise<void>;
}

async function newDevice(browser: Browser): Promise<Device> {
  const proxy = new TogglableProxy(BACKEND_PORT);
  const baseURL = await proxy.start();
  const context = await browser.newContext({ baseURL });
  await signIn(context.request);
  const page = await context.newPage();
  return {
    context,
    page,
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

async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The app shell is precached; reload so the page is controlled by the worker.
  await page.waitForFunction(async () => (await caches.keys()).length > 0);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/** Ground truth straight from the backend, bypassing any device. */
async function serverApi(): Promise<APIRequestContext> {
  const api = await playwrightRequest.newContext({ baseURL: BACKEND_URL });
  await signIn(api);
  return api;
}

async function serverItems(api: APIRequestContext, name: string) {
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

async function createList(page: Page, name: string): Promise<void> {
  await page.goto("/lists");
  await page.getByRole("button", { name: "Create list" }).first().click();
  await page.getByLabel(/^List name/).fill(name);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("link", { name: new RegExp(name) }).click();
  await expect(status(page)).toHaveAttribute("data-state", "synced");
}

test.describe.configure({ mode: "serial" });

test("works offline, survives a reload and syncs exactly once when back online", async ({
  browser,
}) => {
  const device = await newDevice(browser);
  const { page } = device;
  const server = await serverApi();
  await createList(page, "Offline weekend");
  await waitForServiceWorker(page);
  await expect(status(page)).toHaveAttribute("data-state", "synced");

  // Connection lost.
  await device.setOffline(true);
  await addItem(page, "3 kg potatoes");
  await addItem(page, "Milk");
  await expect(page.getByRole("checkbox", { name: /Milk/ })).toBeVisible();
  await page.getByRole("checkbox", { name: /Milk/ }).click();
  await expect(status(page)).toHaveAttribute("data-state", "offline");
  await expect(status(page)).toHaveAttribute("data-pending", "3");
  await shot(page, "offline-1-queued");

  // Reload while offline: the app shell (service worker) and replica (IndexedDB) answer.
  await page.reload();
  await expect(page.getByRole("checkbox", { name: /Milk/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /potatoes/i })).toBeVisible();
  await expect(status(page)).toHaveAttribute("data-state", "offline");
  await expect(status(page)).toHaveAttribute("data-pending", "3");
  await shot(page, "offline-2-after-reload");
  expect(await serverItems(server, "Offline weekend")).toEqual([]);

  // Back online: replayed once, server state matches.
  await device.setOffline(false);
  await expect(status(page)).toHaveAttribute("data-state", "synced", {
    timeout: 30_000,
  });
  const items = await serverItems(server, "Offline weekend");
  expect(items.map((i) => i.name.toLowerCase()).sort()).toEqual([
    "milk",
    "potatoes",
  ]);
  expect(items.find((i) => i.name === "Milk")?.checked).toBe(true);
  expect(items.find((i) => /potatoes/i.test(i.name))?.quantity).toBe("3");
  await device.close();
  await server.dispose();
});

test("two devices converge, including edits made while one is offline", async ({
  browser,
}) => {
  const a = await newDevice(browser);
  const b = await newDevice(browser);
  const server = await serverApi();

  await createList(a.page, "Shared");
  const listUrl = new URL(a.page.url()).pathname;
  await b.page.goto(listUrl);
  await expect(status(b.page)).toHaveAttribute("data-state", "synced");

  // Realtime: B sees A's item without a reload or polling.
  await addItem(a.page, "Eggs");
  await expect(b.page.getByRole("checkbox", { name: /Eggs/ })).toBeVisible();

  // B goes offline and checks Eggs while A keeps adding.
  await b.setOffline(true);
  await b.page.getByRole("checkbox", { name: /Eggs/ }).click();
  await addItem(b.page, "Bread");
  await addItem(a.page, "Cheese");
  await expect(a.page.getByRole("checkbox", { name: /Cheese/ })).toBeVisible();
  await shot(b.page, "offline-3-second-device");

  await b.setOffline(false);
  for (const page of [a.page, b.page]) {
    await expect(status(page)).toHaveAttribute("data-state", "synced", {
      timeout: 30_000,
    });
    for (const name of [/Eggs/, /Bread/, /Cheese/])
      await expect(page.getByRole("checkbox", { name })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /Eggs/ })).toBeChecked();
  }
  const items = await serverItems(server, "Shared");
  expect(items.map((i) => i.name).sort()).toEqual(["Bread", "Cheese", "Eggs"]);
  expect(items.find((i) => i.name === "Eggs")?.checked).toBe(true);
  await a.close();
  await b.close();
  await server.dispose();
});
