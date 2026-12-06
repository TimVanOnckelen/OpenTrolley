import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { installFakeServer, makeList } from "../test/fakeServer.js";
import { renderApp } from "../test/render.js";

const event = (
  n: number,
  action: string,
  summary: Record<string, unknown>,
  listId: string | null = null,
) => ({
  id: `e${n}`,
  serverSeq: String(100 - n),
  createdAt: new Date(Date.now() - n * 3_600_000).toISOString(),
  action,
  targetType: action.startsWith("list") ? "list" : "item",
  targetId: "t",
  listId,
  actor: { id: "u1", name: "Sam" },
  summary,
});

describe("activity feed", () => {
  it("renders localized sentences and paginates with load more", async () => {
    const list = makeList("Weekly");
    const server = installFakeServer({ lists: [list] });
    server.events = [
      event(0, "item.checked", { name: "Milk" }, list.id),
      event(1, "item.merged", { name: "Apples", quantity: "3" }, list.id),
      event(2, "list.renamed", { from: "Food", to: "Weekly" }),
      event(3, "mystery.action", {}),
    ];
    const user = userEvent.setup();
    renderApp("/activity");
    expect(await screen.findByText("Sam checked off Milk")).toBeInTheDocument();
    expect(screen.getByText("Sam increased Apples to 3")).toBeInTheDocument();
    expect(screen.queryByText(/renamed/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(
      await screen.findByText("Sam renamed the list “Food” to “Weekly”"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Sam made a change (mystery.action)"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
    expect(screen.getAllByText(/ago/).length).toBeGreaterThan(0);
  });

  it("filters to one list and renders Dutch", async () => {
    const list = makeList("Weekly");
    const server = installFakeServer({ lists: [list] });
    server.events = [event(0, "item.created", { name: "Brood" }, list.id)];
    renderApp(`/lists/${list.id}/activity`, "nl");
    expect(
      await screen.findByText("Sam heeft Brood toegevoegd"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(server.called("GET /activity")[0]?.search.get("listId")).toBe(
        list.id,
      ),
    );
  });

  it("shows an empty state", async () => {
    installFakeServer();
    renderApp("/activity");
    expect(
      await screen.findByRole("heading", { name: "No activity yet" }),
    ).toBeInTheDocument();
  });
});
