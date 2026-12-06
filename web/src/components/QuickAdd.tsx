import type { Item, Suggestion } from "@opentrolley/api-client";
import { parseQuickAdd } from "@opentrolley/catalog";
import { Button, Dialog, Icon, useToast } from "@opentrolley/ui";
import { useId, useRef, useState, type KeyboardEvent } from "react";

import { useQuickAdd, useSuggestions } from "../api/hooks.js";
import { useI18n } from "../i18n/index.js";
import { useDebounced } from "../lib/useDebounced.js";
import { unitLabel } from "../lib/items.js";
import { CatalogIcon } from "./CatalogIcon.js";

interface PendingDuplicate {
  text: string;
  categoryId: string | null;
  code: string;
  existing: Item | null;
  options: string[];
}

/** Compose the text sent to quick add: keep a typed quantity when a suggestion is picked. */
function textForSuggestion(typed: string, suggestion: Suggestion): string {
  const parsed = parseQuickAdd(typed);
  if (parsed.quantityDecimal !== null) {
    return [parsed.quantityDecimal, parsed.unit, suggestion.name]
      .filter(Boolean)
      .join(" ");
  }
  return suggestion.name;
}

export function QuickAdd({ listId }: { listId: string }) {
  const { t, locale, formatNumber } = useI18n();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const inFlight = useRef(new Set<string>());
  const listboxId = useId();
  const [text, setText] = useState("");
  const [active, setActive] = useState(-1);
  const [dup, setDup] = useState<PendingDuplicate | null>(null);
  const query = text.trim();
  const debounced = useDebounced(query, 200);
  const suggestions = useSuggestions(debounced, listId, locale);
  const favorites = useSuggestions("", listId, locale);
  const quickAdd = useQuickAdd(listId, locale);

  const options = query ? (suggestions.data ?? []) : [];
  const showList = query.length > 0 && debounced === query;

  async function submit(
    sendText: string,
    categoryId: string | null,
    onDuplicate?: "merge" | "duplicate",
    typed: string = text,
  ) {
    const result = await quickAdd.mutateAsync({
      text: sendText,
      categoryId,
      ...(onDuplicate ? { onDuplicate } : {}),
    });
    if (result.kind === "duplicate") {
      setDup({
        text: sendText,
        categoryId,
        code: result.code,
        existing: result.existing,
        options: result.options,
      });
      return;
    }
    setDup(null);
    // Only clear what this submission sent: the user may already be typing the next item.
    setText((current) => (current === typed ? "" : current));
    setActive(-1);
    toast.show({
      message: t(result.response.merged ? "quick.merged" : "quick.added", {
        name: result.response.item.name,
      }),
      tone: "success",
      duration: 2500,
    });
    inputRef.current?.focus();
  }

  const add = (sendText: string, categoryId: string | null) => {
    // Ignore a repeat of a submission that is still in flight (double Enter or double tap),
    // but never drop a different item typed while an earlier one is being saved.
    const key = `${sendText}\u0000${categoryId ?? ""}`;
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    void submit(sendText, categoryId, undefined, text)
      .catch(() => undefined)
      .finally(() => inFlight.current.delete(key));
  };

  const addSuggestion = (s: Suggestion) =>
    add(textForSuggestion(text, s), s.categoryId);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" && options.length > 0) {
      e.preventDefault();
      setActive((a) => (a + 1) % options.length);
    } else if (e.key === "ArrowUp" && options.length > 0) {
      e.preventDefault();
      setActive((a) => (a <= 0 ? options.length - 1 : a - 1));
    } else if (e.key === "Escape") {
      setActive(-1);
      setText("");
    }
  }

  const activeOption = active >= 0 ? options[active] : undefined;
  const dupQty =
    dup?.existing?.quantity != null
      ? `${formatNumber(Number(dup.existing.quantity), { maximumFractionDigits: 6 })}${
          dup.existing.unit
            ? ` ${unitLabel(dup.existing.unit, dup.existing.quantity, locale)}`
            : ""
        }`
      : null;

  return (
    <section className="quickadd" aria-label={t("quick.label")}>
      <form
        className="quickadd__form"
        onSubmit={(e) => {
          e.preventDefault();
          if (activeOption) addSuggestion(activeOption);
          else if (query) add(query, null);
        }}
      >
        <div className="quickadd__field">
          <label htmlFor={`${listboxId}-input`} className="ot-visually-hidden">
            {t("quick.label")}
          </label>
          <input
            id={`${listboxId}-input`}
            ref={inputRef}
            className="ot-input quickadd__input"
            type="text"
            role="combobox"
            aria-expanded={showList && options.length > 0}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={
              activeOption ? `${listboxId}-${active}` : undefined
            }
            autoComplete="off"
            autoCapitalize="none"
            enterKeyHint="done"
            maxLength={300}
            placeholder={t("quick.placeholder")}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setActive(-1);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        <Button
          type="submit"
          startIcon={<Icon name="plus" size={20} />}
          disabled={!query}
        >
          {t("quick.add")}
        </Button>
      </form>

      <ul
        id={listboxId}
        role="listbox"
        aria-label={t("quick.suggestions")}
        className="suggestions"
        hidden={!(showList && options.length > 0)}
      >
        {options.map((s, i) => (
          <li
            key={s.key}
            id={`${listboxId}-${i}`}
            role="option"
            aria-selected={i === active}
            className="suggestions__option"
            data-active={i === active ? "true" : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => addSuggestion(s)}
          >
            <CatalogIcon iconKey={s.iconKey} size={32} />
            <span className="suggestions__name">{s.name}</span>
            {s.activeItemId ? (
              <span className="badge">{t("quick.onList")}</span>
            ) : null}
            {s.isFavorite ? (
              <Icon name="star" size={16} aria-label={t("quick.favorite")} />
            ) : null}
          </li>
        ))}
      </ul>
      {showList && options.length === 0 && !suggestions.isFetching ? (
        <p className="hint" role="status">
          {t("quick.noResults")}
        </p>
      ) : null}

      {!query && (favorites.data?.length ?? 0) > 0 ? (
        <div className="favorites">
          <h2 className="favorites__title">{t("quick.favorites")}</h2>
          <ul className="chips">
            {favorites.data!.map((s) => (
              <li key={s.key}>
                <button
                  type="button"
                  className="chip"
                  onClick={() => addSuggestion(s)}
                >
                  <CatalogIcon iconKey={s.iconKey} size={28} />
                  <span>{s.name}</span>
                  {s.isFavorite ? (
                    <Icon name="star" size={14} aria-hidden="true" />
                  ) : null}
                  {s.activeItemId ? (
                    <span className="badge">{t("quick.onList")}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Dialog
        open={dup !== null}
        onClose={() => setDup(null)}
        title={t("quick.dupTitle")}
        closeLabel={t("common.close")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDup(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                dup &&
                void submit(dup.text, dup.categoryId, "duplicate").catch(
                  () => undefined,
                )
              }
            >
              {t("quick.duplicate")}
            </Button>
            {dup?.options.includes("merge") ? (
              <Button
                onClick={() =>
                  void submit(dup.text, dup.categoryId, "merge").catch(
                    () => undefined,
                  )
                }
              >
                {t("quick.merge")}
              </Button>
            ) : null}
          </>
        }
      >
        <p>
          {dup?.code === "equivalent_item_unit_mismatch"
            ? t("quick.dupUnit", { name: dup.existing?.name ?? dup.text })
            : dupQty
              ? t("quick.dupTextQty", {
                  name: dup?.existing?.name ?? dup?.text ?? "",
                  quantity: dupQty,
                })
              : t("quick.dupText", {
                  name: dup?.existing?.name ?? dup?.text ?? "",
                })}
        </p>
      </Dialog>
    </section>
  );
}
