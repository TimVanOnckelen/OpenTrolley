import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { en, type Dictionary, type MessageKey } from "./en.js";
import { nl } from "./nl.js";

export type Locale = "en" | "nl";
export const LOCALES: readonly Locale[] = ["en", "nl"];
export const LOCALE_STORAGE_KEY = "opentrolley.locale";

const dictionaries: Record<Locale, Dictionary> = { en, nl };

export type { MessageKey };

export function detectLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored === "en" || stored === "nl") return stored;
  } catch {
    // ignore unavailable storage
  }
  const languages =
    typeof navigator === "undefined" ? [] : (navigator.languages ?? []);
  for (const tag of languages) {
    const base = tag.toLowerCase().split("-")[0];
    if (base === "nl" || base === "en") return base;
  }
  return "en";
}

/**
 * Minimal message formatter: `{name}` substitution plus ICU-style `{count, plural, one {...} other {...}}`
 * (with `#` replaced by the localized number). Enough for the shell; swap for a full ICU library
 * later without changing call sites.
 */
export function format(
  template: string,
  locale: Locale,
  vars: Record<string, string | number> = {},
): string {
  const plural = /\{(\w+), plural, one \{([^}]*)\} other \{([^}]*)\}\}/g;
  const withPlurals = template.replace(
    plural,
    (_m, name: string, one: string, other: string) => {
      const n = Number(vars[name] ?? 0);
      const rule = new Intl.PluralRules(locale).select(n);
      return (rule === "one" ? one : other).replace(
        "#",
        new Intl.NumberFormat(locale).format(n),
      );
    },
  );
  return withPlurals.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in vars ? String(vars[name]) : m,
  );
}

export interface I18nValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDate: (
    value: Date | number,
    options?: Intl.DateTimeFormatOptions,
  ) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({
  children,
  initialLocale,
}: {
  children: ReactNode;
  initialLocale?: Locale;
}) {
  const [locale, setLocaleState] = useState<Locale>(
    () => initialLocale ?? detectLocale(),
  );

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // ignore unavailable storage
    }
  }, []);

  const value = useMemo<I18nValue>(
    () => ({
      locale,
      setLocale,
      t: (key, vars) => format(dictionaries[locale][key], locale, vars),
      formatNumber: (n, options) =>
        new Intl.NumberFormat(locale, options).format(n),
      formatDate: (d, options) =>
        new Intl.DateTimeFormat(locale, options).format(d),
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}
