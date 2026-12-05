import { describe, expect, it } from "vitest";

import { createTranslator, dictionaries, resolveLocale } from "./i18n";

describe("i18n", () => {
  it("has identical keys in English and Dutch with no empty strings", () => {
    expect(Object.keys(dictionaries.nl).sort()).toEqual(
      Object.keys(dictionaries.en).sort(),
    );
    for (const dict of Object.values(dictionaries)) {
      for (const v of Object.values(dict)) expect(v.trim()).not.toBe("");
    }
  });

  it("keeps placeholders consistent across locales", () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of Object.keys(
      dictionaries.en,
    ) as (keyof typeof dictionaries.en)[]) {
      expect(ph(dictionaries.nl[k])).toBe(ph(dictionaries.en[k]));
    }
  });

  it("resolves device locales and interpolates", () => {
    expect(resolveLocale("nl-BE")).toBe("nl");
    expect(resolveLocale("en_US")).toBe("en");
    expect(resolveLocale("fr-FR")).toBe("en");
    expect(resolveLocale(undefined)).toBe("en");
    expect(createTranslator("nl")("login.server", { name: "Thuis" })).toBe(
      "Server: Thuis",
    );
  });
});
