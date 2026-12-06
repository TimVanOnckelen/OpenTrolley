import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../i18n/index.js";
import { ProgressiveItems } from "./ProgressiveItems.js";

const items = Array.from({ length: 1000 }, (_, i) => ({ id: `i${i}` }));

function renderList(locale: "en" | "nl" = "en") {
  return render(
    <I18nProvider initialLocale={locale}>
      <ul>
        <ProgressiveItems
          items={items}
          initial={20}
          step={20}
          renderItem={(item) => <li key={item.id}>{item.id}</li>}
        />
      </ul>
    </I18nProvider>,
  );
}

describe("ProgressiveItems", () => {
  it("renders every row when showAll is set (reorder mode)", () => {
    render(
      <I18nProvider initialLocale="en">
        <ul>
          <ProgressiveItems
            showAll
            items={items}
            initial={20}
            renderItem={(item) => <li key={item.id}>{item.id}</li>}
          />
        </ul>
      </I18nProvider>,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(1000);
  });

  it("renders only the first rows of a large list and loads more on request", async () => {
    renderList();
    // 20 rows plus the "show more" row.
    expect(screen.getAllByRole("listitem")).toHaveLength(21);
    const more = screen.getByRole("button", { name: "Show 980 more items" });
    await userEvent.click(more);
    expect(screen.getAllByRole("listitem")).toHaveLength(41);
    expect(
      screen.getByRole("button", { name: "Show 960 more items" }),
    ).toBeInTheDocument();
  });

  it("localizes the label and formats the number", () => {
    renderList("nl");
    expect(
      screen.getByRole("button", { name: "Toon nog 980 artikelen" }),
    ).toBeInTheDocument();
  });

  it("renders everything when the list is small", () => {
    render(
      <I18nProvider initialLocale="en">
        <ul>
          <ProgressiveItems
            items={items.slice(0, 5)}
            renderItem={(item) => <li key={item.id}>{item.id}</li>}
          />
        </ul>
      </I18nProvider>,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
