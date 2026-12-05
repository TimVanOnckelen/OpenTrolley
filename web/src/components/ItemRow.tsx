import type { Item } from "@opentrolley/api-client";
import { Icon, IconButton } from "@opentrolley/ui";
import type { HTMLAttributes } from "react";

import { useI18n } from "../i18n/index.js";
import { unitLabel } from "../lib/items.js";
import { EntitySyncState } from "../sync/SyncStatus.js";
import { CatalogIcon } from "./CatalogIcon.js";

export interface RowReorder {
  active: boolean;
  canUp: boolean;
  canDown: boolean;
  onUp: () => void;
  onDown: () => void;
  rowProps: HTMLAttributes<HTMLLIElement>;
}

export interface ItemRowProps {
  item: Item;
  canEdit: boolean;
  onToggle: (checked: boolean) => void;
  onQuantity?: (delta: 1 | -1) => void;
  onEdit?: () => void;
  reorder?: RowReorder;
}

export function ItemRow({
  item,
  canEdit,
  onToggle,
  onQuantity,
  onEdit,
  reorder,
}: ItemRowProps) {
  const { t, formatNumber, locale } = useI18n();
  const showSteppers =
    canEdit && !item.checked && onQuantity && !reorder?.active;
  const qty = item.quantity;
  const unit = unitLabel(item.unit, qty, locale);
  const qtyText = qty
    ? `${formatNumber(Number(qty), { maximumFractionDigits: 6 })}${unit ? ` ${unit}` : ""}`
    : "";

  return (
    <li
      className="item"
      data-checked={item.checked ? "true" : undefined}
      {...reorder?.rowProps}
    >
      <label className="item__check">
        <input
          type="checkbox"
          checked={item.checked}
          disabled={!canEdit}
          aria-label={item.name}
          onChange={(e) => onToggle(e.target.checked)}
        />
        <span className="item__box" aria-hidden="true">
          <Icon name="check" size={20} />
        </span>
      </label>
      <CatalogIcon iconKey={item.iconKey} size={36} />
      <div className="item__main">
        <span className="item__name">{item.name}</span>
        {qtyText && !showSteppers ? (
          <span className="item__meta">{qtyText}</span>
        ) : null}
        {item.checked && item.checkedBy ? (
          <span className="item__meta">
            {t("list.checkedBy", { name: item.checkedBy.name })}
          </span>
        ) : null}
        {item.note ? <span className="item__meta">{item.note}</span> : null}
        <EntitySyncState entityId={item.id} />
      </div>
      {showSteppers ? (
        <div
          className="stepper"
          role="group"
          aria-label={t("item.quantity", { name: item.name })}
        >
          <IconButton
            label={t("item.decrease", { name: item.name })}
            icon={<Icon name="minus" size={18} />}
            variant="secondary"
            disabled={qty === null || Number(qty) <= 1}
            onClick={() => onQuantity(-1)}
          />
          <span className="stepper__value" aria-live="polite">
            {qtyText || "1"}
          </span>
          <IconButton
            label={t("item.increase", { name: item.name })}
            icon={<Icon name="plus" size={18} />}
            variant="secondary"
            onClick={() => onQuantity(1)}
          />
        </div>
      ) : null}
      {reorder?.active ? (
        <div className="item__reorder">
          <span
            className="item__grip"
            aria-hidden="true"
            title={t("list.dragItem", { name: item.name })}
          >
            <Icon name="grip" size={20} />
          </span>
          <IconButton
            label={t("list.moveItemUp", { name: item.name })}
            icon={<Icon name="up" size={18} />}
            disabled={!reorder.canUp}
            onClick={reorder.onUp}
          />
          <IconButton
            label={t("list.moveItemDown", { name: item.name })}
            icon={<Icon name="down" size={18} />}
            disabled={!reorder.canDown}
            onClick={reorder.onDown}
          />
        </div>
      ) : canEdit && onEdit && !item.checked ? (
        <IconButton
          label={t("item.edit", { name: item.name })}
          icon={<Icon name="edit" size={20} />}
          onClick={onEdit}
        />
      ) : null}
    </li>
  );
}
