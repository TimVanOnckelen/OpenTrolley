import type { ActivityEvent } from "@opentrolley/api-client";
import { describe, expect, it } from "vitest";

import { describeActivity, relativeTime } from "./activity";
import { createTranslator } from "./i18n";

const ev = (
  action: string,
  summary: Record<string, unknown> = {},
  actor = "Sam",
): ActivityEvent => ({
  id: "1",
  serverSeq: "1",
  createdAt: "2026-01-01T00:00:00Z",
  action,
  targetType: "item",
  targetId: "t",
  listId: "l",
  actor: { id: "u", name: actor },
  summary,
});

describe("describeActivity", () => {
  const en = createTranslator("en");
  const nl = createTranslator("nl");
  it("describes known actions in both languages", () => {
    expect(
      describeActivity(ev("item.checked", { name: "Milk" }), en, "en"),
    ).toBe("Sam checked off Milk");
    expect(
      describeActivity(ev("item.checked", { name: "Melk" }), nl, "nl"),
    ).toBe("Sam vinkte Melk af");
  });
  it("formats merged quantities with units", () => {
    expect(
      describeActivity(
        ev("item.merged", { name: "Rice", quantity: "1.5", unit: "kg" }),
        nl,
        "nl",
      ),
    ).toBe("Sam verhoogde Rice naar 1,5 kg");
  });
  it("falls back for unknown actions and anonymous actors", () => {
    expect(describeActivity(ev("future.thing"), en, "en")).toBe(
      "Sam made a change (future.thing)",
    );
    expect(
      describeActivity(ev("item.created", { name: "Tea" }, ""), en, "en"),
    ).toBe("Someone added Tea");
    expect(describeActivity(ev("constructor"), en, "en")).toContain(
      "made a change",
    );
  });
});

describe("relativeTime", () => {
  const now = Date.parse("2026-01-02T00:00:00Z");
  it("uses the largest fitting unit", () => {
    expect(relativeTime("2026-01-01T00:00:00Z", "en", now)).toBe("yesterday");
    expect(relativeTime("2026-01-01T22:00:00Z", "en", now)).toBe("2 hours ago");
    expect(relativeTime("2026-01-01T23:59:30Z", "en", now)).toBe("now");
  });
});
