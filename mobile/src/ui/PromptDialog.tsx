import { useEffect, useState } from "react";

import { useApp } from "../state/AppProvider";
import { Button, Field } from "./components";
import { Sheet } from "./controls";

/** Single text-field dialog (create / rename list). */
export function PromptDialog({
  visible,
  title,
  label,
  initial = "",
  submitLabel,
  onSubmit,
  onCancel,
}: {
  visible: boolean;
  title: string;
  label: string;
  initial?: string;
  submitLabel: string;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}) {
  const { t } = useApp();
  const [value, setValue] = useState(initial);
  useEffect(() => {
    if (visible) setValue(initial);
  }, [visible, initial]);
  const trimmed = value.trim();
  const submit = () => {
    if (trimmed) onSubmit(trimmed);
  };
  return (
    <Sheet
      visible={visible}
      variant="dialog"
      title={title}
      onClose={onCancel}
      footer={
        <>
          <Button
            label={t("common.cancel")}
            variant="secondary"
            onPress={onCancel}
          />
          <Button label={submitLabel} disabled={!trimmed} onPress={submit} />
        </>
      }
    >
      <Field
        label={label}
        value={value}
        onChangeText={setValue}
        autoFocus
        maxLength={120}
        returnKeyType="done"
        onSubmitEditing={submit}
      />
    </Sheet>
  );
}
