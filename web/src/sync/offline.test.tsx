import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { resetApiClient } from "../api/client.js";
import {
  CAT,
  installFakeServer,
  makeItem,
  makeList,
} from "../test/fakeServer.js";
import { renderApp } from "../test/render.js";
import { SESSION_CACHE_KEY } from "./session.js";

function setup() {
  const list = makeList("Weekly groceries");
  const server = installFakeServer({
    lists: [list],
    items: [
      makeItem(list.id, "Apples", { catalogId: "apple", quantity: "2" }),
      makeItem(list.id, "Milk", { categoryId: CAT.dairy, catalogId: "milk" }),
    ],
  });
  return { list, server, user: userEvent.setup() };
}

const status = () => screen.getByTestId("sync-status");

describe("offline use", () => {
  it("opens from the device while offline, queues changes across a reload and replays them once", async () => {
    const { list, server, user } = setup();
    const first = renderApp(`/lists/${list.id}`);
    await screen.findByRole("checkbox", { name: "Apples" });
    await waitFor(() =>
      expect(status()).toHaveAttribute("data-state", "synced"),
    );
    first.unmount();

    // Connection lost, app restarted: everything comes from the local replica.
    server.offline = true;
    resetApiClient(); // also forget the CSRF token like a fresh page load
    const offline = renderApp(`/lists/${list.id}`);
    await user.click(await screen.findByRole("checkbox", { name: "Apples" }));
    await waitFor(() =>
      expect(status()).toHaveAttribute("data-state", "offline"),
    );
    expect(status()).toHaveTextContent(/Offline/);

    const input = await screen.findByRole("combobox", { name: "Add an item" });
    await user.type(input, "ban");
    // Suggestions come from the bundled catalog, no server needed.
    const option = await screen.findByRole("option", { name: /Banana/ });
    await user.click(option);
    await screen.findByRole("checkbox", { name: /Banana/ });
    await waitFor(() => expect(status()).toHaveAttribute("data-pending", "2"));
    expect(
      screen.getAllByRole("img", { name: "Waiting to sync" }).length,
    ).toBeGreaterThan(0);
    expect(server.pushed).toHaveLength(0);

    // "Reload" the page while still offline: the outbox survived.
    offline.unmount();
    renderApp(`/lists/${list.id}`);
    await screen.findByRole("checkbox", { name: /Banana/ });
    expect(screen.getByRole("checkbox", { name: "Apples" })).toBeChecked();
    await waitFor(() => expect(status()).toHaveAttribute("data-pending", "2"));

    // Back online: each mutation reaches the server exactly once.
    server.offline = false;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() =>
      expect(status()).toHaveAttribute("data-state", "synced"),
    );
    expect(server.pushed.map((m) => m.op)).toEqual(["check", "create"]);
    expect(server.items.find((i) => i.name === "Apples")?.checked).toBe(true);
    expect(server.items.some((i) => /banana/i.test(i.name))).toBe(true);
  });

  it("shows Dutch status text", async () => {
    const { list, server } = setup();
    const first = renderApp(`/lists/${list.id}`, "nl");
    await screen.findByRole("checkbox", { name: "Apples" });
    first.unmount();
    server.offline = true;
    renderApp(`/lists/${list.id}`, "nl");
    await screen.findByRole("checkbox", { name: "Apples" });
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        "Offline. Wijzigingen worden op dit apparaat bewaard.",
      ),
    );
  });

  it("makes category order an online-only action", async () => {
    const { list, server, user } = setup();
    const first = renderApp(`/lists/${list.id}`);
    await screen.findByRole("checkbox", { name: "Apples" });
    first.unmount();
    server.offline = true;
    renderApp(`/lists/${list.id}`);
    await user.click(
      await screen.findByRole("button", { name: "Category order" }),
    );
    const sheet = await screen.findByRole("dialog", { name: "Category order" });
    expect(sheet).toHaveTextContent("needs a connection");
    expect(
      within(sheet).queryByRole("button", { name: /Move .* up/ }),
    ).toBeNull();
  });
});

describe("sign out", () => {
  it("warns about unsynced changes and wipes local data only after confirmation", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    const milk = await screen.findByRole("checkbox", { name: "Milk" });
    server.failPush = 503; // the change cannot reach the server
    await user.click(milk);
    await waitFor(() => expect(status()).toHaveAttribute("data-pending", "1"));
    expect((await indexedDB.databases()).length).toBe(1);

    await user.click(screen.getByRole("link", { name: "Settings" }));
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Sign out of this device?",
    });
    expect(dialog).toHaveTextContent("1 change has not been synced yet");

    // Cancel keeps everything.
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(server.called("POST /auth/logout")).toHaveLength(0);
    expect((await indexedDB.databases()).length).toBe(1);
    expect(window.localStorage.getItem(SESSION_CACHE_KEY)).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Sign out and delete local data",
      }),
    );
    await waitFor(() =>
      expect(server.called("POST /auth/logout")).toHaveLength(1),
    );
    await waitFor(async () =>
      expect((await indexedDB.databases()).length).toBe(0),
    );
    expect(window.localStorage.getItem(SESSION_CACHE_KEY)).toBeNull();
    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
  });
});
