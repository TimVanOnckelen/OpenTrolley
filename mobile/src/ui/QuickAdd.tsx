import type { Suggestion } from "@opentrolley/api-client";
import { parseQuickAdd } from "@opentrolley/catalog";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";

import {
  canMerge,
  idleFlow,
  isUnitMismatch,
  openDuplicate,
  resolveDuplicate,
  type DuplicateChoice,
  type DuplicateFlow,
} from "../core/duplicate";
import { formatQuantity } from "../core/items";
import { textForSuggestion } from "../core/suggestions";
import { useQuickAdd, useSuggestions } from "../data/hooks";
import { tapHaptic } from "../platform/device";
import { useApp } from "../state/AppProvider";
import { MAX_FONT_SCALE } from "../theme/fontScale";
import { CatalogIcon } from "./CatalogIcon";
import { Button } from "./components";
import { Chip, Sheet } from "./controls";
import { AppText } from "./components";
import { useSnackbar } from "./Snackbar";

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Quick add field with debounced suggestions, favorites/recents chips and the equivalent-item dialog. */
export function QuickAdd({ listId }: { listId: string }) {
  const { theme, t, locale } = useApp();
  const snackbar = useSnackbar();
  const [text, setText] = useState("");
  const [flow, setFlow] = useState<DuplicateFlow>(idleFlow);
  const query = text.trim();
  const debounced = useDebounced(query, 200);
  const suggestions = useSuggestions(debounced, listId, locale);
  const favorites = useSuggestions("", listId, locale);
  const quickAdd = useQuickAdd(listId, locale);

  const showList = query.length > 0 && debounced === query;
  const options = showList ? suggestions.data : [];

  async function submit(
    sendText: string,
    categoryId: string | null,
    onDuplicate?: DuplicateChoice,
  ) {
    try {
      const result = await quickAdd.mutateAsync({
        text: sendText,
        categoryId,
        ...(onDuplicate ? { onDuplicate } : { onDuplicate: "ask" as const }),
      });
      if (result.kind === "duplicate") {
        setFlow(
          openDuplicate({
            text: sendText,
            categoryId,
            code: result.code,
            existing: result.existing,
            options: result.options,
          }),
        );
        return;
      }
      setFlow(idleFlow);
      setText("");
      tapHaptic("check");
      snackbar.show({
        message: t(result.response.merged ? "quick.merged" : "quick.added", {
          name: result.response.item.name,
        }),
        tone: "success",
        duration: 2500,
      });
    } catch {
      // The mutation's onError already surfaced the failure.
    }
  }

  const add = (sendText: string, categoryId: string | null) => {
    if (quickAdd.isPending) return;
    void submit(sendText, categoryId);
  };
  const addSuggestion = (s: Suggestion) =>
    add(textForSuggestion(text, s), s.categoryId);

  const pending = flow.state === "prompting" ? flow.pending : null;
  const dupName = pending?.existing?.name ?? pending?.text ?? "";
  const dupQty =
    pending?.existing?.quantity != null
      ? formatQuantity(pending.existing.quantity, pending.existing.unit, locale)
      : "";
  const dupMessage = isUnitMismatch(flow)
    ? t("quick.dupUnit", { name: dupName })
    : dupQty
      ? t("quick.dupTextQty", { name: dupName, quantity: dupQty })
      : t("quick.dupText", { name: dupName });

  const choose = (choice: DuplicateChoice) => {
    const retry = resolveDuplicate(flow, choice);
    if (retry) void submit(retry.text, retry.categoryId, retry.onDuplicate);
  };

  // Typed quantity is shown as a hint so users see how the text will be parsed.
  const parsed = query ? parseQuickAdd(query) : null;

  return (
    <View style={{ gap: theme.spacing.sm }}>
      <View
        style={{
          flexDirection: "row",
          gap: theme.spacing.sm,
          alignItems: "center",
        }}
      >
        <TextInput
          accessibilityLabel={t("quick.label")}
          placeholder={t("quick.placeholder")}
          placeholderTextColor={theme.colors.textMuted}
          value={text}
          onChangeText={setText}
          maxLength={300}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={() => query && add(query, null)}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{
            flex: 1,
            flexShrink: 1,
            minWidth: 0,
            minHeight: theme.touchTarget,
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.md,
            paddingHorizontal: theme.spacing.md,
            color: theme.colors.text,
            backgroundColor: theme.colors.surface,
            fontSize: 16,
          }}
        />
        <View style={{ flexShrink: 0 }}>
          <Button
            label={t("quick.add")}
            disabled={!query}
            loading={quickAdd.isPending}
            onPress={() => add(query, null)}
          />
        </View>
      </View>

      {parsed?.quantityDecimal ? (
        <AppText muted size={13}>
          {formatQuantity(parsed.quantityDecimal, parsed.unit, locale)} ·{" "}
          {parsed.name}
        </AppText>
      ) : null}

      {showList && options.length > 0 ? (
        <View
          accessibilityLabel={t("quick.suggestions")}
          style={{
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.md,
            backgroundColor: theme.colors.surface,
          }}
        >
          {options.map((s) => (
            <Pressable
              key={s.key}
              accessibilityRole="button"
              accessibilityLabel={[
                s.name,
                s.activeItemId ? t("quick.onList") : "",
                s.isFavorite ? t("quick.favorite") : "",
              ]
                .filter(Boolean)
                .join(", ")}
              onPress={() => addSuggestion(s)}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: theme.spacing.sm,
                minHeight: theme.touchTarget,
                paddingHorizontal: theme.spacing.md,
                paddingVertical: theme.spacing.xs,
                backgroundColor: pressed
                  ? theme.colors.surfaceAlt
                  : "transparent",
              })}
            >
              <CatalogIcon iconKey={s.iconKey} size={32} />
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ flex: 1, color: theme.colors.text, fontSize: 16 }}
              >
                {s.name}
              </Text>
              {s.activeItemId ? (
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ color: theme.colors.textMuted, fontSize: 13 }}
                >
                  {t("quick.onList")}
                </Text>
              ) : null}
              {s.isFavorite ? (
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ color: theme.colors.warning }}
                >
                  ★
                </Text>
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}
      {showList && options.length === 0 && !suggestions.isFetching ? (
        <AppText muted size={14}>
          {t("quick.noResults")}
        </AppText>
      ) : null}

      {!query && favorites.data.length > 0 ? (
        <View style={{ gap: theme.spacing.xs }}>
          <View accessibilityRole="header">
            <AppText muted size={13} bold>
              {t("quick.favorites")}
            </AppText>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: theme.spacing.sm }}
          >
            {favorites.data.map((s) => (
              <Chip
                key={s.key}
                label={s.name}
                accessibilityLabel={[
                  s.name,
                  s.activeItemId ? t("quick.onList") : "",
                ]
                  .filter(Boolean)
                  .join(", ")}
                left={<CatalogIcon iconKey={s.iconKey} size={24} />}
                onPress={() => addSuggestion(s)}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}

      <Sheet
        visible={pending !== null}
        variant="dialog"
        title={t("quick.dupTitle")}
        onClose={() => setFlow(idleFlow)}
        footer={
          <>
            <Button
              label={t("common.cancel")}
              variant="secondary"
              onPress={() => setFlow(idleFlow)}
            />
            <Button
              label={t("quick.duplicate")}
              variant="secondary"
              loading={quickAdd.isPending}
              onPress={() => choose("duplicate")}
            />
            {canMerge(flow) ? (
              <Button
                label={t("quick.merge")}
                loading={quickAdd.isPending}
                onPress={() => choose("merge")}
              />
            ) : null}
          </>
        }
      >
        <AppText>{dupMessage}</AppText>
      </Sheet>
    </View>
  );
}
