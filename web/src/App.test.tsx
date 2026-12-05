import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { format } from "./i18n/index.js";
import { installFakeServer, makeItem, makeList } from "./test/fakeServer.js";
import { renderApp, violations } from "./test/render.js";

describe("routes", () => {
  it("redirects / to /lists", async () => {
    installFakeServer({ lists: [makeList("Weekly groceries")] });
    renderApp("/");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Shopping lists" }),
    ).toBeInTheDocument();
  });

  it("sends signed-out visitors to /login", async () => {
    installFakeServer({ role: null });
    renderApp("/lists");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeInTheDocument();
  });

  it.each([["/setup", "Set up your household"]])(
    "renders %s accessibly",
    async (path, heading) => {
      installFakeServer();
      const { container } = renderApp(path);
      expect(
        await screen.findByRole("heading", { level: 1, name: heading }),
      ).toBeInTheDocument();
      expect(await violations(container)).toEqual([]);
    },
  );

  it("renders the main screens accessibly", async () => {
    const list = makeList("Weekly groceries");
    const server = installFakeServer({
      lists: [list],
      items: [
        makeItem(list.id, "Apples"),
        makeItem(list.id, "Milk", {
          checked: true,
          checkedAt: "2026-01-02T00:00:00Z",
        }),
      ],
    });
    server.events = [];
    for (const [path, heading] of [
      ["/lists", "Shopping lists"],
      [`/lists/${list.id}`, "Weekly groceries"],
      [`/lists/${list.id}/shop`, "Weekly groceries"],
      ["/activity", "Activity"],
      ["/settings", "Settings"],
    ] as const) {
      const { container, unmount } = renderApp(path);
      await screen.findByRole("heading", { level: 1, name: heading });
      await waitFor(() =>
        expect(screen.queryByRole("status", { name: "Loading" })).toBeNull(),
      );
      expect(await violations(container)).toEqual([]);
      unmount();
    }
  });

  it("shows navigation with the current page marked", async () => {
    installFakeServer();
    renderApp("/settings");
    expect(
      await screen.findByRole("link", { name: "Settings" }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Lists" })).not.toHaveAttribute(
      "aria-current",
    );
  });
});

describe("i18n", () => {
  it("renders Dutch and switches language from settings", async () => {
    installFakeServer();
    const user = userEvent.setup();
    renderApp("/settings", "nl");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Instellingen" }),
    ).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Taal"), "en");
    expect(
      screen.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
    expect(window.localStorage.getItem("opentrolley.locale")).toBe("en");
  });

  it("formats plurals per locale", () => {
    const tpl = "{count, plural, one {# item} other {# items}}";
    expect(format(tpl, "en", { count: 1 })).toBe("1 item");
    expect(format(tpl, "en", { count: 3 })).toBe("3 items");
    expect(format("Hi {name}", "nl", { name: "Sam" })).toBe("Hi Sam");
  });

  it("theme selection persists", async () => {
    installFakeServer();
    const user = userEvent.setup();
    renderApp("/settings");
    await user.click(await screen.findByRole("radio", { name: "Dark" }));
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(window.localStorage.getItem("opentrolley.theme")).toBe("dark");
  });
});
