import type { Category, Item } from "@opentrolley/api-client";
import { useEffect, useState } from "react";
import { FlatList, Pressable, ScrollView, View } from "react-native";

import {
  adjustQuantity,
  catalogUnitOptions,
  itemIconKeys,
  parseQuantityInput,
} from "../core/items";
import type { ItemPatch } from "../core/repository";
import { useApp } from "../state/AppProvider";
import { CatalogIcon } from "./CatalogIcon";
import { AppText, Button, Field } from "./components";
import { Chip, IconButton, Sheet } from "./controls";

function Section({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  const { theme } = useApp();
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <AppText muted size={14}>
        {label}
      </AppText>
      {children}
    </View>
  );
}

/** Bottom-sheet editor with every item field; viewers get a read-only view. */
export function ItemEditor({
  item,
  categories,
  canEdit,
  onClose,
  onSave,
  onDelete,
  onFavorite,
}: {
  item: Item | null;
  categories: readonly Category[];
  canEdit: boolean;
  onClose: () => void;
  onSave: (id: string, patch: ItemPatch) => void;
  onDelete: (item: Item) => void;
  onFavorite: (item: Item) => void;
}) {
  const { theme, t, locale } = useApp();
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [iconKey, setIconKey] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!item) return;
    setName(item.name);
    setQuantity(item.quantity ?? "");
    setUnit(item.unit);
    setNote(item.note ?? "");
    setCategoryId(item.categoryId);
    setIconKey(item.iconKey);
    setTouched(false);
  }, [item]);

  const parsedQty = parseQuantityInput(quantity);
  const nameError =
    touched && name.trim() === "" ? t("editor.nameRequired") : null;
  const qtyError = parsedQty === undefined ? t("editor.quantityInvalid") : null;

  function save() {
    setTouched(true);
    if (!item || name.trim() === "" || parsedQty === undefined) return;
    onSave(item.id, {
      name: name.trim(),
      quantity: parsedQty,
      unit: parsedQty === null ? null : unit,
      note: note.trim() === "" ? null : note.trim(),
      categoryId,
      iconKey,
      expectedVersion: item.version,
    });
    onClose();
  }

  return (
    <Sheet
      visible={item !== null}
      title={t("editor.title")}
      onClose={onClose}
      footer={
        canEdit && item ? (
          <>
            <Button
              label={t("editor.delete")}
              variant="danger"
              onPress={() => onDelete(item)}
            />
            <Button label={t("editor.save")} onPress={save} />
          </>
        ) : (
          <Button
            label={t("common.close")}
            variant="secondary"
            onPress={onClose}
          />
        )
      }
    >
      {item ? (
        <>
          <Field
            label={t("editor.name")}
            value={name}
            onChangeText={(v) => {
              setName(v);
              setTouched(true);
            }}
            editable={canEdit}
            maxLength={200}
          />
          {nameError ? (
            <AppText color={theme.colors.danger} size={14}>
              {nameError}
            </AppText>
          ) : null}

          <Section label={t("editor.quantity")}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: theme.spacing.sm,
              }}
            >
              <IconButton
                glyph="−"
                label={t("item.decrease", { name: item.name })}
                disabled={!canEdit || parsedQty === undefined}
                onPress={() =>
                  setQuantity(adjustQuantity(parsedQty ?? null, -1) ?? "")
                }
              />
              <View style={{ flex: 1 }}>
                <Field
                  label={t("editor.quantity")}
                  value={quantity}
                  onChangeText={setQuantity}
                  keyboardType="decimal-pad"
                  editable={canEdit}
                />
              </View>
              <IconButton
                glyph="+"
                label={t("item.increase", { name: item.name })}
                disabled={!canEdit || parsedQty === undefined}
                onPress={() =>
                  setQuantity(adjustQuantity(parsedQty ?? null, 1) ?? "")
                }
              />
            </View>
            {qtyError ? (
              <AppText color={theme.colors.danger} size={14}>
                {qtyError}
              </AppText>
            ) : null}
          </Section>

          <Section label={t("editor.unit")}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
                <Chip
                  label={t("editor.noUnit")}
                  selected={unit === null}
                  onPress={() => canEdit && setUnit(null)}
                />
                {catalogUnitOptions.map((u) => (
                  <Chip
                    key={u.key}
                    label={u.singular[locale]}
                    selected={unit === u.key}
                    onPress={() => canEdit && setUnit(u.key)}
                  />
                ))}
              </View>
            </ScrollView>
          </Section>

          <Section label={t("editor.category")}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
                <Chip
                  label={t("editor.categoryDefault")}
                  selected={categoryId === null}
                  onPress={() => canEdit && setCategoryId(null)}
                />
                {categories
                  .filter((c) => !c.hidden)
                  .map((c) => (
                    <Chip
                      key={c.id}
                      label={c.name}
                      selected={categoryId === c.id}
                      left={<CatalogIcon iconKey={c.iconKey} size={22} />}
                      onPress={() => canEdit && setCategoryId(c.id)}
                    />
                  ))}
              </View>
            </ScrollView>
          </Section>

          <Field
            label={t("editor.note")}
            value={note}
            onChangeText={setNote}
            editable={canEdit}
            maxLength={500}
            multiline
          />

          <Section label={t("editor.icon")}>
            <FlatList
              horizontal
              data={[null, ...itemIconKeys]}
              keyExtractor={(k) => k ?? "default"}
              showsHorizontalScrollIndicator={false}
              initialNumToRender={12}
              contentContainerStyle={{ gap: theme.spacing.sm }}
              renderItem={({ item: key }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={key ?? t("editor.iconDefault")}
                  accessibilityState={{ selected: iconKey === key }}
                  onPress={() => canEdit && setIconKey(key)}
                  style={{
                    minWidth: theme.touchTarget + 8,
                    minHeight: theme.touchTarget + 8,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: theme.radius.md,
                    borderWidth: 2,
                    borderColor:
                      iconKey === key
                        ? theme.colors.primary
                        : theme.colors.border,
                  }}
                >
                  {key ? (
                    <CatalogIcon iconKey={key} size={36} />
                  ) : (
                    <AppText size={12}>{t("editor.iconDefault")}</AppText>
                  )}
                </Pressable>
              )}
            />
          </Section>

          <Button
            label={t("editor.favorite")}
            variant="secondary"
            onPress={() => onFavorite(item)}
          />
        </>
      ) : null}
    </Sheet>
  );
}
