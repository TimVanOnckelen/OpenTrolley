import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

import {
  addItem,
  createList,
  newDevice,
  serverApi,
  status,
  type Device,
} from "./helpers.js";

/**
 * Cross-client convergence (issue #17): several browser "devices" edit while
 * disconnected; afterwards every device's stored replica, a fresh server
 * snapshot and the server must hold identical canonical state.
 */

interface Canonical {
  [id: string]: {
    name: string;
    note: string | null;
    quantity: string | null;
    checked: boolean;
    deleted: boolean;
    rank: string;
  };
}

type ItemData = {
  id: string;
  name: string;
  note: string | null;
  quantity: string | null;
  checked: boolean;
  deletedAt: string | null;
  rank: string;
  listId: string;
};

function canonicalise(items: ItemData[], listId: string): Canonical {
  const out: Canonical = {};
  // Snapshots omit tombstones while replicas keep them; compare live state.
  for (const i of items.filter((x) => x.listId === listId && !x.deletedAt))
    out[i.id] = {
      name: i.name,
      note: i.note ?? null,
      quantity: i.quantity ?? null,
      checked: Boolean(i.checked),
      deleted: Boolean(i.deletedAt),
      rank: i.rank,
    };
  return out;
}

/** A fresh authorized snapshot straight from the server (what a new device would get). */
async function serverCanonical(
  api: APIRequestContext,
  listId: string,
): Promise<Canonical> {
  const res = await api.get("/api/v1/sync/snapshot");
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as { items: { data: ItemData }[] };
  return canonicalise(
    body.items.map((c) => c.data),
    listId,
  );
}

/** What the device persisted in IndexedDB (its replica of the server state). */
async function deviceCanonical(page: Page, listId: string): Promise<Canonical> {
  const items = await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    const name = dbs.find((d) => d.name?.startsWith("opentrolley:"))?.name;
    if (!name) return [];
    return await new Promise<unknown[]>((resolve, reject) => {
      const open = indexedDB.open(name);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const req = db.transaction("items").objectStore("items").getAll();
        req.onsuccess = () => {
          db.close();
          resolve(req.result);
        };
        req.onerror = () => reject(req.error);
      };
    });
  });
  return canonicalise(items as ItemData[], listId);
}

async function expectConverged(
  devices: Device[],
  server: APIRequestContext,
  listId: string,
): Promise<Canonical> {
  for (const d of devices)
    await expect(status(d.page)).toHaveAttribute("data-state", "synced", {
      timeout: 45_000,
    });
  const truth = await serverCanonical(server, listId);
  // A device may need one more pull for the other device's last push.
  for (const d of devices)
    await expect
      .poll(() => deviceCanonical(d.page, listId), { timeout: 30_000 })
      .toEqual(truth);
  // A brand-new device (empty replica) gets the very same state.
  const fresh = await serverApi();
  expect(await serverCanonical(fresh, listId)).toEqual(truth);
  await fresh.dispose();
  return truth;
}

async function setup(
  browser: Parameters<typeof newDevice>[0],
  listName: string,
  seed: string[],
) {
  const a = await newDevice(browser);
  const b = await newDevice(browser);
  const server = await serverApi();
  await createList(a.page, listName);
  const listUrl = new URL(a.page.url()).pathname;
  const listId = listUrl.split("/").pop()!;
  for (const text of seed) await addItem(a.page, text);
  await b.page.goto(listUrl);
  for (const text of seed)
    await expect(
      b.page.getByRole("checkbox", { name: new RegExp(text) }),
    ).toBeVisible();
  for (const d of [a, b])
    await expect(status(d.page)).toHaveAttribute("data-state", "synced");
  return { a, b, server, listId };
}

async function editItem(
  page: Page,
  name: string,
  fields: { note?: string; quantity?: string },
) {
  await page.getByRole("button", { name: `Edit ${name}` }).click();
  if (fields.quantity !== undefined)
    await page.getByLabel("Quantity", { exact: true }).fill(fields.quantity);
  if (fields.note !== undefined)
    await page.getByLabel("Note").fill(fields.note);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(status(page)).toHaveAttribute("data-pending", /[1-9]/);
}

test.describe.configure({ mode: "serial" });

test("concurrent offline edits of one item converge and different fields are both kept", async ({
  browser,
}) => {
  const { a, b, server, listId } = await setup(browser, "Convergence edits", [
    "Pasta",
  ]);
  await a.setOffline(true);
  await b.setOffline(true);
  // Same field (note): one deterministic winner. Different field (quantity): both survive.
  await editItem(a.page, "Pasta", { note: "whole wheat", quantity: "4" });
  await editItem(b.page, "Pasta", { note: "gluten free" });
  await a.setOffline(false);
  await b.setOffline(false);

  const state = await expectConverged([a, b], server, listId);
  const [pasta] = Object.values(state);
  expect(Object.keys(state)).toHaveLength(1);
  expect(pasta?.quantity).toBe("4"); // never lost to the concurrent note edit
  expect(["whole wheat", "gluten free"]).toContain(pasta?.note);
  await a.close();
  await b.close();
  await server.dispose();
});

test("a deletion racing an edit resolves identically everywhere", async ({
  browser,
}) => {
  const { a, b, server, listId } = await setup(
    browser,
    "Convergence tombstone",
    ["Butter", "Jam"],
  );
  await a.setOffline(true);
  await b.setOffline(true);
  await a.page.getByRole("button", { name: "Edit Butter" }).click();
  await a.page.getByRole("button", { name: "Delete item" }).click();
  await editItem(b.page, "Butter", { note: "salted" });
  await editItem(b.page, "Jam", { quantity: "2" });
  await a.setOffline(false);
  await b.setOffline(false);

  const state = await expectConverged([a, b], server, listId);
  const byName = (n: string) => Object.values(state).find((i) => i.name === n);
  expect(byName("Jam")?.quantity).toBe("2"); // unrelated item untouched by the race
  expect(byName("Jam")?.deleted).toBe(false);
  // Whatever the race resolved to (checked by expectConverged), Butter is
  // either deleted everywhere or live everywhere with its edit.
  const butter = byName("Butter");
  if (butter) expect(butter.note).toBe("salted");
  await a.close();
  await b.close();
  await server.dispose();
});

test("quantity survives a check/uncheck race on the same item", async ({
  browser,
}) => {
  const { a, b, server, listId } = await setup(
    browser,
    "Convergence quantity",
    ["Rice"],
  );
  await a.setOffline(true);
  await b.setOffline(true);
  await editItem(a.page, "Rice", { quantity: "7" });
  const box = b.page.getByRole("checkbox", { name: /Rice/ });
  await box.click();
  await box.click();
  await a.setOffline(false);
  await b.setOffline(false);

  const state = await expectConverged([a, b], server, listId);
  expect(Object.values(state)[0]?.quantity).toBe("7");
  await a.close();
  await b.close();
  await server.dispose();
});

test("a role downgraded to viewer while offline shows the pending changes as rejected", async ({
  browser,
}) => {
  const owner = await serverApi();
  const csrf = (
    (await (await owner.get("/api/v1/auth/session")).json()) as {
      csrfToken: string;
    }
  ).csrfToken;
  const invite = await owner.post("/api/v1/invitations", {
    headers: { "x-csrf-token": csrf },
    data: { role: "editor", label: "e2e editor" },
  });
  expect(invite.ok(), await invite.text()).toBe(true);
  const { token } = (await invite.json()) as { token: string };

  let editorId = "";
  const editor = await newDevice(browser, async (api) => {
    const res = await api.post("/api/v1/invitations/redeem", {
      data: {
        token,
        email: "editor@example.test",
        password: "another long passphrase 99",
        displayName: "Offline Ed",
      },
    });
    expect(res.ok(), await res.text()).toBe(true);
    editorId = ((await res.json()) as { user: { id: string } }).user.id;
  });
  const admin = await newDevice(browser);
  await createList(admin.page, "Convergence roles");
  await editor.page.goto(new URL(admin.page.url()).pathname);
  await expect(status(editor.page)).toHaveAttribute("data-state", "synced");

  await editor.setOffline(true);
  await addItem(editor.page, "Forbidden fruit");
  await expect(status(editor.page)).toHaveAttribute("data-pending", "1");

  const res = await owner.patch(`/api/v1/members/${editorId}`, {
    headers: { "x-csrf-token": csrf },
    data: { role: "viewer" },
  });
  expect(res.status(), await res.text()).toBe(204);

  await editor.setOffline(false);
  // The banner announces the rejection; "Review" lists it with recovery actions.
  const banner = editor.page
    .getByRole("alert")
    .filter({ hasText: /could not be synced/ });
  await expect(banner.first()).toBeVisible({ timeout: 30_000 });
  await banner.first().getByRole("button").click();
  const rejected = editor.page.getByTestId("rejected-mutation");
  await expect(rejected.first()).toBeVisible({ timeout: 30_000 });
  await expect(rejected.first()).toContainText("Forbidden fruit");
  await expect(rejected.first()).toContainText(/no longer have permission/i);
  await expect(
    rejected.first().getByRole("button", { name: "Dismiss" }),
  ).toBeVisible();
  await expect(
    rejected.first().getByRole("button", { name: "Try again" }),
  ).toBeVisible();

  // Nothing was applied on the server and the rejection is not silently dropped.
  const listId = new URL(admin.page.url()).pathname.split("/").pop()!;
  expect(
    Object.values(await serverCanonical(owner, listId)).map((i) => i.name),
  ).not.toContain("Forbidden fruit");
  await editor.close();
  await admin.close();
  await owner.dispose();
});

test("a WebSocket outage with working REST loses no accepted mutation", async ({
  browser,
}) => {
  const { a, b, server, listId } = await setup(browser, "Convergence ws", [
    "Salt",
  ]);
  b.setWebSocketBlocked(true);
  await addItem(b.page, "Pepper");
  await addItem(a.page, "Sugar");
  await addItem(b.page, "Flour");
  // Without hints B still catches up through REST (focus triggers a cycle).
  await b.page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(b.page.getByRole("checkbox", { name: /Sugar/ })).toBeVisible({
    timeout: 30_000,
  });
  await expect(a.page.getByRole("checkbox", { name: /Pepper/ })).toBeVisible({
    timeout: 30_000,
  });
  let state = await expectConverged([a, b], server, listId);
  expect(
    Object.values(state)
      .map((i) => i.name)
      .sort(),
  ).toEqual(["Flour", "Pepper", "Salt", "Sugar"]);

  // WebSocket back: hints resume without a manual refresh.
  b.setWebSocketBlocked(false);
  await addItem(a.page, "Honey");
  await expect(b.page.getByRole("checkbox", { name: /Honey/ })).toBeVisible({
    timeout: 60_000,
  });
  state = await expectConverged([a, b], server, listId);
  expect(Object.values(state)).toHaveLength(5);
  await a.close();
  await b.close();
  await server.dispose();
});
