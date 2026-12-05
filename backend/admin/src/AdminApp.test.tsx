import { ThemeProvider } from "@opentrolley/ui";
import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { AdminApp } from "./AdminApp.js";

function renderAt(path: string) {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <AdminApp />
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe("AdminApp", () => {
  it("redirects to Members and lists every section in the navigation", () => {
    renderAt("/");
    expect(
      screen.getByRole("heading", { level: 1, name: "Members" }),
    ).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Admin navigation" });
    for (const name of [
      "Members",
      "Invites",
      "Categories",
      "Settings",
      "Status",
    ]) {
      expect(nav).toHaveTextContent(name);
    }
  });

  it.each(["members", "invites", "categories", "settings", "status"])(
    "renders /%s without accessibility violations",
    async (section) => {
      const { container } = renderAt(`/${section}`);
      expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
      const results = await axe.run(container, {
        rules: { "color-contrast": { enabled: false } },
      });
      expect(results.violations.map((v) => v.id)).toEqual([]);
    },
  );
});
