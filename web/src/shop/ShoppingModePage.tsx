import type { Item } from "@opentrolley/api-client";
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  Skeleton,
  useToast,
} from "@opentrolley/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";

import {
  useCategories,
  useCategoryOrder,
  useCheckItem,
  useItems,
  useList,
} from "../api/hooks.js";
import { useSession } from "../auth/AuthProvider.js";
import { CatalogIcon } from "../components/CatalogIcon.js";
import { ProgressiveItems } from "../components/ProgressiveItems.js";
import { EntitySyncState, SyncStatusBar } from "../sync/SyncStatus.js";
import { useI18n } from "../i18n/index.js";
import {
  activeItems,
  completedItems,
  groupByCategory,
  unitLabel,
} from "../lib/items.js";

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}
interface WakeLockApi {
  request: (type: "screen") => Promise<WakeLockSentinelLike>;
}

function getWakeLock(): WakeLockApi | undefined {
  if (typeof navigator === "undefined") return undefined;
  return (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock;
}

/** Optional Screen Wake Lock; degrades to a disabled toggle where unsupported. */
export function useWakeLock() {
  const supported = getWakeLock() !== undefined;
  const [enabled, setEnabled] = useState(false);
  const [failed, setFailed] = useState(false);
  const sentinel = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    const wakeLock = getWakeLock();
    if (!enabled || !wakeLock) return;
    let cancelled = false;
    const acquire = async () => {
      try {
        const s = await wakeLock.request("screen");
        if (cancelled) void s.release().catch(() => undefined);
        else sentinel.current = s;
        setFailed(false);
      } catch {
        setFailed(true);
        setEnabled(false);
      }
    };
    void acquire();
    // The browser drops the lock when the tab is hidden; take it again when visible.
    const onVisible = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void sentinel.current?.release().catch(() => undefined);
      sentinel.current = null;
    };
  }, [enabled]);

  return { supported, enabled, failed, setEnabled };
}

export function ShoppingModePage() {
  const { id = "" } = useParams();
  const { t, locale, formatNumber } = useI18n();
  const toast = useToast();
  const session = useSession();
  const list = useList(id);
  const items = useItems(id);
  const categories = useCategories(locale);
  const order = useCategoryOrder(id, locale);
  const actor = session.user
    ? { id: session.user.id, name: session.user.displayName }
    : null;
  const check = useCheckItem(id, actor);
  const wake = useWakeLock();
  const canEdit = session.canEdit && !list.data?.archivedAt;

  const active = useMemo(() => activeItems(items.data ?? []), [items.data]);
  const completed = useMemo(
    () => completedItems(items.data ?? []),
    [items.data],
  );
  const groups = useMemo(
    () =>
      groupByCategory(
        active,
        order.data,
        categories.data,
        t("list.uncategorized"),
      ),
    [active, order.data, categories.data, t],
  );
  const total = active.length + completed.length;

  useEffect(() => {
    if (wake.failed)
      toast.show({ message: t("shop.wakeLockFailed"), tone: "danger" });
  }, [wake.failed]);

  const row = (item: Item) => {
    const qty = item.quantity
      ? `${formatNumber(Number(item.quantity), { maximumFractionDigits: 6 })}${
          item.unit ? ` ${unitLabel(item.unit, item.quantity, locale)}` : ""
        }`
      : "";
    return (
      <li key={item.id}>
        <label
          className="shopitem"
          data-checked={item.checked ? "true" : undefined}
        >
          <input
            type="checkbox"
            className="shopitem__input"
            checked={item.checked}
            disabled={!canEdit}
            onChange={(e) =>
              check.mutate({ id: item.id, checked: e.target.checked })
            }
          />
          <span className="item__box item__box--large" aria-hidden="true">
            <Icon name="check" size={28} />
          </span>
          <CatalogIcon iconKey={item.iconKey} size={44} />
          <span className="shopitem__text">
            <span className="shopitem__name">{item.name}</span>
            {qty || item.note ? (
              <span className="item__meta">
                {[qty, item.note].filter(Boolean).join(" · ")}
              </span>
            ) : null}
            <EntitySyncState entityId={item.id} />
          </span>
        </label>
      </li>
    );
  };

  return (
    <main className="shop" id="main">
      <header className="shop__header">
        <Link to={`/lists/${id}`} className="ot-button ot-button--secondary">
          <Icon name="close" size={20} />
          {t("shop.exit")}
        </Link>
        <div className="shop__title">
          <h1>{list.data?.name ?? <Skeleton width="10rem" height="2rem" />}</h1>
          {items.isSuccess && total > 0 ? (
            <p className="hint" role="status">
              {t("shop.progress", { done: completed.length, total })}
            </p>
          ) : null}
        </div>
        <label className="switch">
          <input
            type="checkbox"
            checked={wake.enabled}
            disabled={!wake.supported}
            aria-describedby={wake.supported ? undefined : "wake-hint"}
            onChange={(e) => wake.setEnabled(e.target.checked)}
          />
          <span>{t("shop.wakeLock")}</span>
        </label>
        {!wake.supported ? (
          <p id="wake-hint" className="hint">
            {t("shop.wakeLockUnsupported")}
          </p>
        ) : null}
      </header>

      <SyncStatusBar />

      {!session.canEdit ? (
        <p className="notice" role="note">
          {t("shop.readOnly")}
        </p>
      ) : null}

      {items.isPending ? (
        <div className="stack">
          <Skeleton height="4.5rem" />
          <Skeleton height="4.5rem" />
        </div>
      ) : null}
      {items.isError ? (
        <ErrorState
          icon={<Icon name="alert" size={40} />}
          title={t("list.itemsLoadError")}
          description={t("lists.errorText")}
          action={
            <Button variant="secondary" onClick={() => void items.refetch()}>
              {t("common.retry")}
            </Button>
          }
        />
      ) : null}
      {items.isSuccess && active.length === 0 ? (
        <EmptyState
          icon={<Icon name="cart" size={40} />}
          title={total > 0 ? t("shop.allDoneTitle") : t("list.emptyTitle")}
          description={total > 0 ? t("shop.allDoneText") : t("shop.emptyText")}
        />
      ) : null}

      {groups.map((group) => (
        <section key={group.id} className="group" aria-label={group.name}>
          <h2 className="group__title">
            <CatalogIcon iconKey={group.iconKey} size={24} />
            {group.name}
          </h2>
          <ul className="plain shoplist">
            <ProgressiveItems items={group.items} renderItem={row} />
          </ul>
        </section>
      ))}

      {completed.length > 0 ? (
        <section className="group section" aria-label={t("shop.recent")}>
          <h2 className="group__title">{t("shop.recent")}</h2>
          <ul className="plain shoplist">{completed.slice(0, 8).map(row)}</ul>
        </section>
      ) : null}
    </main>
  );
}
