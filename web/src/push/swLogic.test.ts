import { describe, expect, it, vi } from "vitest";

import {
  buildNotification,
  handleNotificationClick,
  parsePush,
  safeTarget,
  targetUrl,
} from "./swLogic.js";

const ID = "10000000-0000-4000-8000-000000000001";

describe("service worker push logic", () => {
  it("builds a notification with topic tag, renotify false and a list url", () => {
    const spec = buildNotification(
      parsePush(
        JSON.stringify({
          title: "Groceries",
          body: "3 items added",
          data: { v: 1, kind: "list", listId: ID, counts: { item_added: 3 } },
        }),
      ),
    );
    expect(spec.title).toBe("Groceries");
    expect(spec.options.body).toBe("3 items added");
    expect(spec.options.tag).toBe(`list-${ID}`);
    expect(spec.options.renotify).toBe(false);
    expect(spec.options.data.url).toBe(`/lists/${ID}`);
  });

  it("survives malformed payloads and rejects non-uuid list ids", () => {
    expect(parsePush("not json").title).toBe("OpenTrolley");
    expect(parsePush(null).body).toBe("");
    expect(targetUrl({ listId: "../../evil" })).toBe("/lists");
    expect(targetUrl({ listId: null })).toBe("/lists");
  });

  it("never opens foreign origins or non-list paths from notification data", async () => {
    const o = "https://t.example";
    expect(safeTarget("https://evil.example/lists", o)).toBe("/lists");
    expect(safeTarget("//evil.example/lists", o)).toBe("/lists");
    expect(safeTarget("/admin", o)).toBe("/lists");
    expect(safeTarget("/lists/not-a-uuid", o)).toBe("/lists");
    expect(safeTarget("javascript:alert(1)", o)).toBe("/lists");
    expect(safeTarget(`/lists/${ID}`, o)).toBe(`/lists/${ID}`);
    const openWindow = vi.fn(async () => undefined);
    await handleNotificationClick("https://evil.example/", o, {
      matchAll: async () => [],
      openWindow,
    });
    expect(openWindow).toHaveBeenCalledWith("https://t.example/lists");
    expect(parsePush('{"title":"x","data":[1]}').data).toEqual({});
  });

  it("focuses and navigates an open window, otherwise opens one", async () => {
    const focus = vi.fn(async () => undefined);
    const navigate = vi.fn(async () => undefined);
    const openWindow = vi.fn(async () => undefined);
    await handleNotificationClick(`/lists/${ID}`, "https://t.example", {
      matchAll: async () => [
        { url: "https://t.example/lists", focus, navigate },
      ],
      openWindow,
    });
    expect(navigate).toHaveBeenCalledWith(`https://t.example/lists/${ID}`);
    expect(focus).toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
    await handleNotificationClick(`/lists/${ID}`, "https://t.example", {
      matchAll: async () => [],
      openWindow,
    });
    expect(openWindow).toHaveBeenCalledWith(`https://t.example/lists/${ID}`);
  });
});
