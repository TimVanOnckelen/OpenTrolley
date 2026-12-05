import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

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
      makeItem(list.id, "Apples", {
        iconKey: "apple",
        quantity: "2",
        catalogId: "apple",
      }),
      makeItem(list.id, "Milk", { categoryId: CAT.dairy }),
      makeItem(list.id, "Bread", {
        categoryId: CAT.bakery,
        catalogId: "bread",
      }),
      makeItem(list.id, "Old cheese", {
        categoryId: CAT.dairy,
        checked: true,
        checkedAt: "2026-01-02T00:00:00.000Z",
        checkedBy: { id: "u1", name: "Sam" },
      }),
    ],
  });
  return { list, server, user: userEvent.setup() };
}

const textOf = (els: HTMLElement[]) => els.map((e) => e.textContent);

describe("list detail", () => {
  it("groups by category in the list order and can switch to a flat view", async () => {
    const { list, user } = setup();
    renderApp(`/lists/${list.id}`);
    await screen.findByRole("checkbox", { name: "Apples" });
    const headings = screen
      .getAllByRole("heading", { level: 3 })
      .map((h) => h.textContent);
    expect(headings).toEqual(["Fruit & vegetables", "Dairy & eggs", "Bakery"]);

    await user.click(screen.getByRole("button", { name: "Flat list" }));
    expect(screen.queryAllByRole("heading", { level: 3 })).toHaveLength(0);
    expect(window.localStorage.getItem(`opentrolley.view.${list.id}`)).toBe(
      "flat",
    );
  });

  it("quick-adds typed text with Enter", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    const input = await screen.findByRole("combobox", { name: "Add an item" });
    await user.type(input, "3 kg potatoes{Enter}");
    await waitFor(() => expect(server.pushedOps("create")).toHaveLength(1));
    expect(server.pushedOps("create")[0]?.payload).toMatchObject({
      listId: list.id,
      name: expect.stringMatching(/potatoes/i),
      quantity: "3",
      unit: "kg",
      originalText: "3 kg potatoes",
    });
    await waitFor(() =>
      expect(
        screen.getByRole("checkbox", { name: /potatoes/i }),
      ).toBeInTheDocument(),
    );
    expect(input).toHaveValue("");
  });

  it("shows icon-backed live suggestions and adds one with a click", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    const input = await screen.findByRole("combobox", { name: "Add an item" });
    await user.type(input, "ban");
    const option = await screen.findByRole("option", { name: /Bananas/ });
    expect(option.querySelector("svg")).not.toBeNull();
    await user.click(option);
    await waitFor(() =>
      expect(server.pushedOps("create")[0]?.payload).toMatchObject({
        name: expect.stringMatching(/banana/i),
        categoryId: CAT.produce,
      }),
    );
    expect(
      await screen.findByRole("checkbox", { name: /banana/i }),
    ).toBeInTheDocument();
  });

  it("adds a highlighted suggestion with the keyboard", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    const input = await screen.findByRole("combobox", { name: "Add an item" });
    await user.type(input, "ban");
    await screen.findByRole("option", { name: /Bananas/ });
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() =>
      expect(server.pushedOps("create")[0]?.payload).toMatchObject({
        name: expect.stringMatching(/banana/i),
      }),
    );
  });

  it("offers favorites when the input is empty", async () => {
    const { list, user } = setup();
    renderApp(`/lists/${list.id}`);
    const chip = await screen.findByRole("button", { name: /^Milk/ });
    await user.click(chip);
    // Milk already on list => duplicate dialog
    expect(
      await screen.findByRole("dialog", { name: "Already on your list" }),
    ).toBeInTheDocument();
  });

  it("asks what to do with a duplicate and merges quantities", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    const input = await screen.findByRole("combobox", { name: "Add an item" });
    await user.type(input, "apples{Enter}");
    const dialog = await screen.findByRole("dialog", {
      name: "Already on your list",
    });
    expect(dialog).toHaveTextContent("Apples (2) is already on this list.");
    await user.click(
      within(dialog).getByRole("button", { name: "Add to existing amount" }),
    );
    await waitFor(() =>
      expect(server.pushedOps("update", server.items[0]!.id)).toHaveLength(1),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(server.items.find((i) => i.name === "Apples")?.quantity).toBe("3");
    expect(server.pushedOps("create")).toHaveLength(0);
  });

  it("can add a duplicate as a separate item", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    const input = await screen.findByRole("combobox", { name: "Add an item" });
    await user.type(input, "Bread{Enter}");
    const dialog = await screen.findByRole("dialog", {
      name: "Already on your list",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Add as separate item" }),
    );
    await waitFor(() =>
      expect(server.items.filter((i) => i.name === "Bread")).toHaveLength(2),
    );
  });

  it("checks an item into the completed section and restores it", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    await user.click(await screen.findByRole("checkbox", { name: "Milk" }));
    const completed = screen.getByRole("region", { name: /Completed/ });
    await waitFor(() =>
      expect(
        within(completed).getByRole("checkbox", { name: "Milk" }),
      ).toBeChecked(),
    );
    await waitFor(() =>
      expect(server.pushedOps("check", server.items[1]!.id)).toHaveLength(1),
    );

    await user.click(
      within(completed).getByRole("checkbox", { name: "Old cheese" }),
    );
    await waitFor(() =>
      expect(server.pushedOps("uncheck", server.items[3]!.id)).toHaveLength(1),
    );
    await waitFor(() =>
      expect(
        within(screen.getByRole("region", { name: /Completed/ })).queryByRole(
          "checkbox",
          {
            name: "Old cheese",
          },
        ),
      ).toBeNull(),
    );
  });

  it("keeps a rejected change visible and offers retry and dismiss", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    const box = await screen.findByRole("checkbox", { name: "Milk" });
    server.reject = (m) => (m.op === "check" ? "validation_error" : null);
    await user.click(box);
    const issue = await screen.findByTestId("rejected-mutation");
    expect(issue).toHaveTextContent("Check Milk");
    expect(issue).toHaveTextContent("The server found a problem");
    // The rejected change is not applied locally.
    expect(screen.getByRole("checkbox", { name: "Milk" })).not.toBeChecked();
    expect(
      await screen.findByText(/1 change could not be synced/),
    ).toBeVisible();

    server.reject = null;
    await user.click(within(issue).getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(screen.getByRole("checkbox", { name: "Milk" })).toBeChecked(),
    );
    expect(screen.queryByTestId("rejected-mutation")).toBeNull();

    server.reject = (m) => (m.op === "uncheck" ? "insufficient_role" : null);
    await user.click(
      within(screen.getByRole("region", { name: /Completed/ })).getByRole(
        "checkbox",
        { name: "Milk" },
      ),
    );
    const again = await screen.findByTestId("rejected-mutation");
    await user.click(within(again).getByRole("button", { name: "Dismiss" }));
    await waitFor(() =>
      expect(screen.queryByTestId("rejected-mutation")).toBeNull(),
    );
  });

  it("adjusts quantity inline", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    await user.click(
      await screen.findByRole("button", {
        name: "Increase quantity of Apples",
      }),
    );
    const id = server.items[0]!.id;
    await waitFor(() => expect(server.pushedOps("update", id)).toHaveLength(1));
    expect(server.pushedOps("update", id)[0]?.payload).toEqual({
      quantity: "3",
    });
    await user.click(
      screen.getByRole("button", { name: "Decrease quantity of Apples" }),
    );
    await waitFor(() => expect(server.pushedOps("update", id)).toHaveLength(2));
    expect(server.pushedOps("update", id)[1]?.payload).toEqual({
      quantity: "2",
    });
  });

  it("clears completed items and undoes it", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    await user.click(
      await screen.findByRole("button", { name: "Clear completed" }),
    );
    await waitFor(() =>
      expect(server.pushedOps("delete", server.items[3]!.id)).toHaveLength(1),
    );
    expect(
      await screen.findByText("1 completed item cleared"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Old cheese" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(server.pushedOps("restore", server.items[3]!.id)).toHaveLength(1),
    );
    expect(
      await screen.findByRole("checkbox", { name: "Old cheese" }),
    ).toBeInTheDocument();
  });

  it("edits an item in the sheet and deletes with undo", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    await user.click(await screen.findByRole("button", { name: "Edit Bread" }));
    const sheet = await screen.findByRole("dialog", { name: "Edit item" });
    const name = within(sheet).getByLabelText(/^Name/);
    await user.clear(name);
    await user.type(name, "Rye bread");
    await user.type(within(sheet).getByLabelText("Quantity"), "1,5");
    await user.click(
      within(sheet).getByRole("button", { name: "Save changes" }),
    );
    const id = server.items[2]!.id;
    await waitFor(() => expect(server.pushedOps("update", id)).toHaveLength(1));
    expect(server.pushedOps("update", id)[0]?.payload).toEqual({
      name: "Rye bread",
      quantity: "1.5",
    });

    await user.click(
      await screen.findByRole("button", { name: "Edit Rye bread" }),
    );
    await user.click(
      within(
        await screen.findByRole("dialog", { name: "Edit item" }),
      ).getByRole("button", {
        name: "Delete item",
      }),
    );
    await waitFor(() => expect(server.pushedOps("delete", id)).toHaveLength(1));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(server.pushedOps("restore", id)).toHaveLength(1),
    );
  });

  it("validates the quantity in the editor", async () => {
    const { list, user } = setup();
    renderApp(`/lists/${list.id}`);
    await user.click(await screen.findByRole("button", { name: "Edit Bread" }));
    const sheet = await screen.findByRole("dialog", { name: "Edit item" });
    await user.type(within(sheet).getByLabelText("Quantity"), "abc");
    await user.click(
      within(sheet).getByRole("button", { name: "Save changes" }),
    );
    expect(
      within(sheet).getByText(/Enter a number above 0/),
    ).toBeInTheDocument();
  });

  it("reorders items with keyboard-accessible buttons", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    await user.click(await screen.findByRole("button", { name: "Flat list" }));
    await user.click(screen.getByRole("button", { name: "Reorder items" }));
    await user.click(screen.getByRole("button", { name: "Move Milk up" }));
    const moved = server.items[1]!.id;
    await waitFor(() =>
      expect(server.pushedOps("move", moved)).toHaveLength(1),
    );
    expect(server.pushedOps("move", moved)[0]?.payload).toEqual({
      beforeId: server.items[0]!.id,
    });
  });

  it("edits the per-list category order", async () => {
    const { list, server, user } = setup();
    renderApp(`/lists/${list.id}`);
    await user.click(
      await screen.findByRole("button", { name: "Category order" }),
    );
    const sheet = await screen.findByRole("dialog", { name: "Category order" });
    await user.click(
      await within(sheet).findByRole("button", { name: "Move Bakery up" }),
    );
    await waitFor(() =>
      expect(
        server.called(`PUT /lists/${list.id}/category-order/${CAT.bakery}`)[0]
          ?.body,
      ).toEqual({ beforeId: CAT.dairy }),
    );
  });

  it("is read-only for viewers", async () => {
    const { list } = setup("viewer");
    renderApp(`/lists/${list.id}`);
    const box = await screen.findByRole("checkbox", { name: "Apples" });
    expect(box).toBeDisabled();
    expect(screen.getByRole("note")).toHaveTextContent("read-only");
    expect(screen.queryByRole("combobox", { name: "Add an item" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit Apples" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Clear completed" }),
    ).toBeNull();
    expect(textOf(screen.getAllByRole("link"))).toContain("Shopping mode");
  });

  it("shows Dutch strings", async () => {
    const { list } = setup();
    renderApp(`/lists/${list.id}`, "nl");
    expect(
      await screen.findByRole("combobox", { name: "Artikel toevoegen" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Afgeronde wissen" }),
    ).toBeInTheDocument();
  });
});
