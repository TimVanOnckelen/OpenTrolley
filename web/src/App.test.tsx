import { ThemeProvider } from "@opentrolley/ui";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { App } from "./App.js";
import { I18nProvider, format, type Locale } from "./i18n/index.js";

function renderAt(path: string, locale: Locale = "en") {
  return render(
    <ThemeProvider>
      <I18nProvider initialLocale={locale}>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </I18nProvider>
    </ThemeProvider>,
  );
}

async function violations(node: Element) {
  const results = await axe.run(node, {
    rules: { "color-contrast": { enabled: false } },
  });
  return results.violations.map((v) => v.id);
}

describe("routes", () => {
  it("redirects / to /lists", () => {
    renderAt("/");
    expect(
      screen.getByRole("heading", { level: 1, name: "Shopping lists" }),
    ).toBeInTheDocument();
  });

  it.each([
    ["/setup", "Set up your household"],
    ["/login", "Sign in"],
    ["/lists", "Shopping lists"],
    ["/lists/weekly", "List weekly"],
    ["/settings", "Settings"],
  ])("renders %s accessibly", async (path, heading) => {
    const { container } = renderAt(path);
    expect(
      screen.getByRole("heading", { level: 1, name: heading }),
    ).toBeInTheDocument();
    expect(await violations(container)).toEqual([]);
  });

  it("shows navigation with the current page marked", () => {
    renderAt("/settings");
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Lists" })).not.toHaveAttribute(
      "aria-current",
    );
  });
});

describe("demo states", () => {
  it("switches between loading, empty and error", async () => {
    const user = userEvent.setup();
    renderAt("/lists");
    await user.click(screen.getByRole("button", { name: "Loading" }));
    expect(screen.getByRole("status")).toHaveTextContent("Loading your lists");
    await user.click(screen.getByRole("button", { name: "Empty" }));
    expect(
      screen.getByRole("heading", { name: "No lists yet" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Error" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not load your lists",
    );
  });
});

describe("i18n", () => {
  it("renders Dutch and switches language from settings", async () => {
    const user = userEvent.setup();
    renderAt("/settings", "nl");
    expect(
      screen.getByRole("heading", { level: 1, name: "Instellingen" }),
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
    const user = userEvent.setup();
    renderAt("/settings");
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(window.localStorage.getItem("opentrolley.theme")).toBe("dark");
  });
});
