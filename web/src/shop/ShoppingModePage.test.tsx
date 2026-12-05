import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  CAT,
  installFakeServer,
  makeItem,
  makeList,
} from "../test/fakeServer.js";
import { renderApp } from "../test/render.js";

function setup(role: "editor" | "viewer" = "editor") {
  const list = makeList("Weekly groceries");
  const server = installFakeServer({
    role,
    lists: [list],
    items: [
      makeItem(list.id, "Bread", { categoryId: CAT.bakery }),
      makeItem(list.id, "Apples", { quantity: "2" }),
      makeItem(list.id, "Milk", { categoryId: CAT.dairy }),
      makeItem(list.id, "Eggs", {
        categoryId: CAT.dairy,
        checked: true,
        checkedAt: "2026-01-02T00:00:00.000Z",
      }),
    ],
  });
  return { list, server };
}

describe("shopping mode", () => {
  it("lists unchecked items grouped in category order with completed items last", async () => {
    const { list } = setup();
    renderApp(`/lists/${list.id}/shop`);
    await screen.findByRole("checkbox", { name: /Apples/ });
    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    expect(headings).toEqual([
      "Fruit & vegetables",
      "Dairy & eggs",
      "Bakery",
      "Recently completed",
    ]);
    const boxes = screen
      .getAllByRole("checkbox")
      .map((b) => b.closest("label")?.textContent);
    // Wake lock switch first, then groups in order, then the completed item.
    expect(boxes.slice(1).map((t) => t?.trim())).toEqual([
      "Apples2",
      "Milk",
      "Bread",
      "Eggs",
    ]);
    expect(screen.getByRole("status")).toHaveTextContent("1 of 4 done");
  });

  it("follows a custom per-list category order", async () => {
    const { list, server } = setup();
    server.categoryRanks[CAT.bakery] = "Z0";
    renderApp(`/lists/${list.id}/shop`);
    await screen.findByRole("checkbox", { name: /Apples/ });
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)[0],
    ).toBe("Bakery");
  });

  it("checks and restores items with a single tap", async () => {
    const { list, server } = setup();
    const user = userEvent.setup();
    renderApp(`/lists/${list.id}/shop`);
    await user.click(await screen.findByRole("checkbox", { name: /Milk/ }));
    await waitFor(() =>
      expect(
        server.called(`POST /items/${server.items[2]!.id}/check`),
      ).toHaveLength(1),
    );
    const recent = screen.getByRole("region", { name: "Recently completed" });
    await user.click(within(recent).getByRole("checkbox", { name: /Eggs/ }));
    await waitFor(() =>
      expect(
        server.called(`POST /items/${server.items[3]!.id}/uncheck`),
      ).toHaveLength(1),
    );
  });

  it("degrades gracefully without the Wake Lock API", async () => {
    const { list } = setup();
    renderApp(`/lists/${list.id}/shop`);
    const toggle = await screen.findByRole("checkbox", {
      name: "Keep screen on",
    });
    expect(toggle).toBeDisabled();
    expect(
      screen.getByText("Keeping the screen on is not supported here."),
    ).toBeInTheDocument();
  });

  it("requests a screen wake lock when supported", async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockResolvedValue({ release });
    vi.stubGlobal("navigator", {
      ...navigator,
      wakeLock: { request },
      languages: ["en"],
    });
    const { list } = setup();
    const user = userEvent.setup();
    const { unmount } = renderApp(`/lists/${list.id}/shop`);
    await user.click(
      await screen.findByRole("checkbox", { name: "Keep screen on" }),
    );
    await waitFor(() => expect(request).toHaveBeenCalledWith("screen"));
    unmount();
    await waitFor(() => expect(release).toHaveBeenCalled());
  });

  it("is read-only for viewers", async () => {
    const { list } = setup("viewer");
    renderApp(`/lists/${list.id}/shop`);
    expect(
      await screen.findByRole("checkbox", { name: /Apples/ }),
    ).toBeDisabled();
    expect(screen.getByRole("note")).toHaveTextContent("Read-only");
  });
});
