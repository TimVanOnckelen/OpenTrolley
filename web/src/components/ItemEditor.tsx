import type { Category, Item } from "@opentrolley/api-client";
import { Button, Icon, Sheet, TextField } from "@opentrolley/ui";
import { useState, type FormEvent } from "react";

import type { ItemPatch } from "../api/hooks.js";
import { useI18n } from "../i18n/index.js";
import {
  catalogUnitOptions,
  itemIconKeys,
  parseQuantityInput,
} from "../lib/items.js";
import { CatalogIcon } from "./CatalogIcon.js";

export interface ItemEditorProps {
  item: Item | null;
  categories: readonly Category[];
  onClose: () => void;
  onSave: (item: Item, patch: ItemPatch) => void;
  onDelete: (item: Item) => void;
  onFavorite: (item: Item) => void;
}

export function ItemEditor(props: ItemEditorProps) {
  const { item, onClose } = props;
  const { t } = useI18n();
  return (
    <Sheet
      open={item !== null}
      onClose={onClose}
      side="bottom"
      title={t("editor.title")}
      closeLabel={t("common.close")}
    >
      {item ? <EditorForm key={item.id} {...props} item={item} /> : null}
    </Sheet>
  );
}

function EditorForm({
  item,
  categories,
  onClose,
  onSave,
  onDelete,
  onFavorite,
}: ItemEditorProps & { item: Item }) {
  const { t, locale } = useI18n();
  const [name, setName] = useState(item.name);
  const [quantity, setQuantity] = useState(item.quantity ?? "");
  const [unit, setUnit] = useState(item.unit ?? "");
  const [categoryId, setCategoryId] = useState(item.categoryId ?? "");
  const [note, setNote] = useState(item.note ?? "");
  const [iconKey, setIconKey] = useState(item.iconKey ?? "");
  const [errors, setErrors] = useState<{ name?: string; quantity?: string }>(
    {},
  );

  function submit(e: FormEvent) {
    e.preventDefault();
    const nextErrors: typeof errors = {};
    const trimmed = name.trim();
    if (!trimmed) nextErrors.name = t("editor.nameRequired");
    const parsedQty = parseQuantityInput(quantity);
    if (parsedQty === undefined)
      nextErrors.quantity = t("editor.quantityInvalid");
    setErrors(nextErrors);
    if (nextErrors.name || nextErrors.quantity) return;

    const patch: ItemPatch = { expectedVersion: item.version };
    if (trimmed !== item.name) patch.name = trimmed;
    if ((parsedQty ?? null) !== item.quantity)
      patch.quantity = parsedQty ?? null;
    if ((unit || null) !== item.unit) patch.unit = unit || null;
    if ((categoryId || null) !== item.categoryId)
      patch.categoryId = categoryId || null;
    if ((note.trim() || null) !== item.note) patch.note = note.trim() || null;
    if ((iconKey || null) !== item.iconKey) patch.iconKey = iconKey || null;
    if (Object.keys(patch).length > 1) onSave(item, patch);
    onClose();
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <TextField
        label={t("editor.name")}
        value={name}
        maxLength={200}
        required
        error={errors.name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="field-grid">
        <TextField
          label={t("editor.quantity")}
          value={quantity}
          inputMode="decimal"
          error={errors.quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
        <div className="ot-field">
          <label className="ot-field__label" htmlFor="editor-unit">
            {t("editor.unit")}
          </label>
          <select
            id="editor-unit"
            className="ot-input"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
          >
            <option value="">{t("editor.noUnit")}</option>
            {catalogUnitOptions.map((u) => (
              <option key={u.key} value={u.key}>
                {u.plural[locale]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="ot-field">
        <label className="ot-field__label" htmlFor="editor-category">
          {t("editor.category")}
        </label>
        <select
          id="editor-category"
          className="ot-input"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
        >
          <option value="">—</option>
          {categories
            .filter((c) => !c.hidden || c.id === item.categoryId)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>
      </div>
      <div className="ot-field">
        <label className="ot-field__label" htmlFor="editor-note">
          {t("editor.note")}
        </label>
        <textarea
          id="editor-note"
          className="ot-input ot-textarea"
          rows={2}
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <div className="ot-field">
        <label className="ot-field__label" htmlFor="editor-icon">
          {t("editor.icon")}
        </label>
        <div className="row row--center">
          <CatalogIcon iconKey={iconKey || item.iconKey} size={40} />
          <select
            id="editor-icon"
            className="ot-input"
            value={iconKey}
            onChange={(e) => setIconKey(e.target.value)}
          >
            <option value="">—</option>
            {itemIconKeys.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="row editor__actions">
        <Button type="submit">{t("editor.save")}</Button>
        <Button
          variant="secondary"
          startIcon={<Icon name="star" size={18} />}
          onClick={() => onFavorite(item)}
        >
          {t("editor.favorite")}
        </Button>
        <Button
          variant="danger"
          startIcon={<Icon name="trash" size={18} />}
          onClick={() => {
            onDelete(item);
            onClose();
          }}
        >
          {t("editor.delete")}
        </Button>
      </div>
    </form>
  );
}
