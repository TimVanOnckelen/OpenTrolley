import { expect, test } from "@playwright/test";

import {
  addItem,
  createList,
  newDevice,
  serverApi,
  serverItems,
  shot,
  status,
  waitForServiceWorker,
} from "./helpers.js";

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
