import { compareRanked } from "@opentrolley/sync";
import { Button, Icon, IconButton, Sheet, Spinner } from "@opentrolley/ui";
import { useMemo } from "react";

import {
  useCategoryOrder,
  useResetCategoryOrder,
  useSetCategoryOrder,
} from "../api/hooks.js";
import { useI18n } from "../i18n/index.js";
import { useSyncStatus } from "../sync/SyncProvider.js";
import { placementFor, stepPlacement, useDragReorder } from "../lib/reorder.js";
import { CatalogIcon } from "./CatalogIcon.js";

/** Per-list category order editor (household defaults are untouched). */
export function CategoryOrderSheet({
  listId,
  open,
  onClose,
  canEdit,
}: {
  listId: string;
  open: boolean;
  onClose: () => void;
  canEdit: boolean;
}) {
  const { t, locale } = useI18n();
  const order = useCategoryOrder(listId, locale);
  const setOrder = useSetCategoryOrder(listId);
  const reset = useResetCategoryOrder(listId);
  const online = useSyncStatus().online;
  const canChange = canEdit && online;

  const entries = useMemo(
    () =>
      [...(order.data?.categories ?? [])]
        .filter((e) => !e.hidden)
        .sort((a, b) =>
          compareRanked(
            { rank: a.rank, id: a.categoryId },
            { rank: b.rank, id: b.categoryId },
          ),
        ),
    [order.data],
  );
  const ids = entries.map((e) => e.categoryId);
  const anyOverride = entries.some((e) => e.overridden);

  const move = (categoryId: string, placement: object | null) => {
    if (placement) setOrder.mutate({ categoryId, ...placement });
  };
  const rowProps = useDragReorder(canChange, (dragged, target) =>
    move(dragged, placementFor(ids, dragged, target)),
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      side="right"
      title={t("catorder.title")}
      closeLabel={t("common.close")}
      footer={
        canChange && anyOverride ? (
          <Button
            variant="secondary"
            loading={reset.isPending}
            loadingLabel={t("common.loading")}
            onClick={() => reset.mutate()}
          >
            {t("catorder.reset")}
          </Button>
        ) : undefined
      }
    >
      <p>{t("catorder.help")}</p>
      {canEdit && !online ? (
        <p className="hint">{t("catorder.offline")}</p>
      ) : null}
      {order.isPending ? <Spinner label={t("common.loading")} /> : null}
      {order.isError ? <p role="alert">{t("catorder.loadError")}</p> : null}
      <ul className="plain catorder">
        {entries.map((entry, index) => {
          const name = entry.category?.name ?? entry.categoryId;
          return (
            <li
              key={entry.categoryId}
              className="catorder__row"
              {...rowProps(entry.categoryId)}
            >
              <CatalogIcon iconKey={entry.category?.iconKey} size={28} />
              <span className="catorder__name">{name}</span>
              {entry.overridden ? (
                <span className="badge">{t("catorder.custom")}</span>
              ) : null}
              {canChange ? (
                <>
                  <IconButton
                    label={t("catorder.moveUp", { name })}
                    icon={<Icon name="up" size={18} />}
                    disabled={index === 0}
                    onClick={() =>
                      move(
                        entry.categoryId,
                        stepPlacement(ids, entry.categoryId, -1),
                      )
                    }
                  />
                  <IconButton
                    label={t("catorder.moveDown", { name })}
                    icon={<Icon name="down" size={18} />}
                    disabled={index === entries.length - 1}
                    onClick={() =>
                      move(
                        entry.categoryId,
                        stepPlacement(ids, entry.categoryId, 1),
                      )
                    }
                  />
                </>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
