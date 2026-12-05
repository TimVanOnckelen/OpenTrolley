import type { ActivityEvent } from "@opentrolley/api-client";

import {
  dictionaries,
  type Locale,
  type MessageKey,
  type Translator,
} from "./i18n";
import { formatQuantity } from "./items";

const text = (v: unknown) => (v === undefined || v === null ? "" : String(v));

/** Human sentence for an activity event; unknown actions (newer server) degrade gracefully. */
export function describeActivity(
  event: ActivityEvent,
  t: Translator,
  locale: Locale,
): string {
  const s = event.summary;
  const quantity = s.quantity
    ? formatQuantity(text(s.quantity), s.unit ? text(s.unit) : null, locale)
    : "";
  const key = `activity.${event.action}`;
  const known = Object.hasOwn(dictionaries.en, key);
  const vars = {
    actor: event.actor.name || t("activity.someone"),
    name: text(s.name),
    from: text(s.from),
    to: text(s.to),
    label: text(s.label),
    quantity,
    count: Number(s.count ?? 0),
    action: event.action,
  };
  return known ? t(key as MessageKey, vars) : t("activity.unknown", vars);
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

export function relativeTime(
  iso: string,
  locale: Locale,
  now = Date.now(),
): string {
  const diff = new Date(iso).getTime() - now;
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [unit, ms] of UNITS) {
    if (Math.abs(diff) >= ms) return rtf.format(Math.round(diff / ms), unit);
  }
  return rtf.format(0, "second");
}
