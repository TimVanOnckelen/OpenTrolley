import { describe, expect, it } from "vitest";

import { en } from "./en.js";
import { format } from "./index.js";
import { nl } from "./nl.js";

const placeholders = (s: string) =>
  [...s.matchAll(/\{(\w+)(?:,\s*plural)?/g)]
    .map((m) => m[1])
    .sort()
    .join();
const pluralsUseNumber = (s: string) =>
  [...s.matchAll(/\{\w+, plural, one \{([^}]*)\} other \{([^}]*)\}\}/g)].every(
    (m) => (m[1] ?? "").includes("#") && (m[2] ?? "").includes("#"),
  );

describe("web localization completeness", () => {
  it("has the same keys in English and Dutch, none empty", () => {
    expect(Object.keys(nl).sort()).toEqual(Object.keys(en).sort());
    for (const dict of [en, nl]) {
      for (const [k, v] of Object.entries(dict)) {
        expect(v.trim(), k).not.toBe("");
      }
    }
  });

  it("keeps placeholders and plural forms consistent", () => {
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      expect(placeholders(nl[k]), k).toBe(placeholders(en[k]));
      expect(pluralsUseNumber(en[k]) && pluralsUseNumber(nl[k]), k).toBe(true);
    }
  });

  it("applies locale plural and number rules", () => {
    expect(format(en["lists.itemCount"], "en", { count: 1 })).toBe("1 item");
    expect(format(en["lists.itemCount"], "en", { count: 2 })).toBe("2 items");
    expect(format(nl["lists.itemCount"], "nl", { count: 1 })).toBe("1 artikel");
    expect(format(nl["lists.itemCount"], "nl", { count: 0 })).toBe(
      "0 artikelen",
    );
    expect(format(nl["lists.itemCount"], "nl", { count: 1500 })).toBe(
      "1.500 artikelen",
    );
  });
});
