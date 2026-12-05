import type { ActivityEvent } from "@opentrolley/api-client";
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  Skeleton,
} from "@opentrolley/ui";
import { Link, useParams } from "react-router";

import { useActivity, useList } from "../api/hooks.js";
import { useI18n, type MessageKey } from "../i18n/index.js";
import { unitLabel } from "../lib/items.js";

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

function useDescribe() {
  const { t, locale, formatNumber } = useI18n();

  function describe(event: ActivityEvent): string {
    const s = event.summary as Record<string, unknown>;
    const text = (v: unknown) =>
      v === undefined || v === null ? "" : String(v);
    const quantity = s.quantity
      ? `${formatNumber(Number(s.quantity), { maximumFractionDigits: 6 })}${
          s.unit ? ` ${unitLabel(text(s.unit), text(s.quantity), locale)}` : ""
        }`
      : "";
    const key = `activity.${event.action}` as MessageKey;
    // `t` throws for keys missing from the dictionary (e.g. actions added by a newer server).
    const known = (() => {
      try {
        return typeof t(key) === "string";
      } catch {
        return false;
      }
    })();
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
    return known ? t(key, vars) : t("activity.unknown", vars);
  }

  return describe;
}

function useRelativeTime() {
  const { locale, formatDate } = useI18n();
  return (iso: string) => {
    const then = new Date(iso).getTime();
    const diff = then - Date.now();
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    for (const [unit, ms] of RELATIVE_UNITS) {
      if (Math.abs(diff) >= ms) return rtf.format(Math.round(diff / ms), unit);
    }
    if (Math.abs(diff) < 60_000) return rtf.format(0, "second");
    return formatDate(then);
  };
}

/** Cursor-paginated activity feed (household-wide, or for one list). */
export function ActivityFeed({ listId }: { listId: string | null }) {
  const { t, formatDate } = useI18n();
  const feed = useActivity(listId);
  const describe = useDescribe();
  const relative = useRelativeTime();
  const events = feed.data?.pages.flatMap((p) => p.events) ?? [];

  if (feed.isPending) {
    return (
      <div className="stack" aria-busy="true">
        <Skeleton height="3rem" />
        <Skeleton height="3rem" />
        <Skeleton height="3rem" />
      </div>
    );
  }
  if (feed.isError) {
    return (
      <ErrorState
        icon={<Icon name="alert" size={40} />}
        title={t("activity.error")}
        description={t("lists.errorText")}
        action={
          <Button variant="secondary" onClick={() => void feed.refetch()}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  }
  if (events.length === 0) {
    return (
      <EmptyState
        icon={<Icon name="pulse" size={40} />}
        title={t("activity.empty")}
        description={t("activity.emptyText")}
      />
    );
  }
  return (
    <>
      <ol className="plain activity">
        {events.map((event) => (
          <li key={event.id} className="activity__event">
            <span className="activity__icon" aria-hidden="true">
              <Icon name="pulse" size={18} />
            </span>
            <span className="activity__text">{describe(event)}</span>
            <time
              className="activity__time"
              dateTime={event.createdAt}
              title={formatDate(new Date(event.createdAt), {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            >
              {relative(event.createdAt)}
            </time>
          </li>
        ))}
      </ol>
      {feed.hasNextPage ? (
        <div className="section">
          <Button
            variant="secondary"
            loading={feed.isFetchingNextPage}
            loadingLabel={t("common.loading")}
            onClick={() => void feed.fetchNextPage()}
          >
            {t("common.loadMore")}
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** `/activity` (household) and `/lists/:id/activity` (one list). */
export function ActivityPage() {
  const { id } = useParams();
  const { t } = useI18n();
  const list = useList(id ?? "");
  return (
    <>
      {id ? (
        <p>
          <Link to={`/lists/${id}`}>{list.data?.name ?? t("list.back")}</Link>
        </p>
      ) : null}
      <h1>{id ? t("activity.listTitle") : t("activity.title")}</h1>
      <ActivityFeed listId={id ?? null} />
    </>
  );
}
