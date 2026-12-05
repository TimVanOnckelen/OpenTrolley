import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { installFakeServer, makeItem, makeList } from "../test/fakeServer.js";
import { renderApp } from "../test/render.js";

describe("lists overview", () => {
  it("shows lists with progress, and an empty state", async () => {
    const weekly = makeList("Weekly groceries");
    const server = installFakeServer({
      lists: [weekly],
      items: [
        makeItem(weekly.id, "Apples"),
        makeItem(weekly.id, "Milk", { checked: true }),
      ],
    });
    renderApp("/lists");
    const link = await screen.findByRole("link", { name: /Weekly groceries/ });
    expect(link).toHaveTextContent("2 items");
    expect(link).toHaveTextContent("1 of 2 done");

    server.lists.length = 0;
    await userEvent.click(screen.getByRole("button", { name: "Archived" }));
    expect(
      await screen.findByRole("heading", { name: "No archived lists" }),
    ).toBeInTheDocument();
  });

  it("shows an error state with retry", async () => {
    const server = installFakeServer({ lists: [] });
    server.fetch.mockImplementationOnce(
      async () => new Response("nope", { status: 500 }),
    );
    // First call is the session lookup; make it succeed, the lists call fail.
    server.fetch.mockReset();
    let sessionDone = false;
    server.fetch.mockImplementation(async (req: Request) => {
      const url = new URL(req.url);
      if (url.pathname.endsWith("/auth/session")) {
        sessionDone = true;
        return new Response(
          JSON.stringify({
            user: {
              id: "u",
              email: "e",
              displayName: "S",
              householdId: "h",
              role: "editor",
            },
            session: {},
            csrfToken: "c",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ error: { code: "boom", message: "boom" } }),
        {
          status: 500,
          headers: { "content-type": "application/json" },
        },
      );
    });
    renderApp("/lists");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not load your lists",
    );
    expect(sessionDone).toBe(true);
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });

  it("creates a list", async () => {
    const server = installFakeServer({ lists: [] });
    const user = userEvent.setup();
    renderApp("/lists");
    await user.click(
      (await screen.findAllByRole("button", { name: "Create list" }))[0]!,
    );
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^List name/), "Barbecue");
    await user.click(within(dialog).getByRole("button", { name: "Create" }));
    await waitFor(() =>
      expect(server.called("POST /lists")[0]?.body).toEqual({
        name: "Barbecue",
      }),
    );
    expect(
      await screen.findByRole("link", { name: /Barbecue/ }),
    ).toBeInTheDocument();
  });

  it("confirms deletion and offers undo", async () => {
    const list = makeList("Hardware");
    const server = installFakeServer({ lists: [list] });
    const user = userEvent.setup();
    renderApp("/lists");
    await user.click(
      await screen.findByRole("button", { name: "Delete: Hardware" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Delete this list?",
    });
    expect(server.called(`DELETE /lists/${list.id}`)).toHaveLength(0);
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(server.called(`DELETE /lists/${list.id}`)).toHaveLength(1),
    );
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(server.called(`POST /lists/${list.id}/restore`)).toHaveLength(1),
    );
    expect(
      await screen.findByRole("link", { name: /Hardware/ }),
    ).toBeInTheDocument();
  });

  it("archives a list and moves lists with the keyboard-accessible buttons", async () => {
    const a = makeList("Alpha");
    const b = makeList("Beta");
    const server = installFakeServer({ lists: [a, b] });
    const user = userEvent.setup();
    renderApp("/lists");
    await user.click(
      await screen.findByRole("button", { name: "Reorder lists" }),
    );
    await user.click(screen.getByRole("button", { name: "Move Beta up" }));
    await waitFor(() =>
      expect(server.called(`POST /lists/${b.id}/move`)).toHaveLength(1),
    );
    expect(server.called(`POST /lists/${b.id}/move`)[0]?.body).toEqual({
      beforeId: a.id,
    });
    await user.click(screen.getByRole("button", { name: "Done reordering" }));
    await user.click(screen.getByRole("button", { name: "Archive: Alpha" }));
    await waitFor(() =>
      expect(server.called(`POST /lists/${a.id}/archive`)).toHaveLength(1),
    );
  });

  it("is read-only for viewers", async () => {
    installFakeServer({ role: "viewer", lists: [makeList("Weekly")] });
    renderApp("/lists");
    expect(
      await screen.findByRole("link", { name: /Weekly/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("read-only");
    expect(screen.queryByRole("button", { name: "Create list" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull();
  });
});
