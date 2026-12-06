import type { components } from "@opentrolley/api-client";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, Switch, View } from "react-native";

import type { MessageKey } from "../src/core/i18n";
import type { PushStatus } from "../src/core/push";
import { useApp } from "../src/state/AppProvider";
import {
  AppText,
  Button,
  Card,
  Notice,
  Screen,
  StateView,
} from "../src/ui/components";

type Prefs = components["schemas"]["NotificationPreferences"];
type EventType = components["schemas"]["NotificationEventType"];

const EVENT_ORDER: EventType[] = [
  "item_added",
  "item_changed",
  "item_checked",
  "list_cleared",
  "list_removed",
  "member_changes",
];

function ToggleRow({
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  const { theme } = useApp();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.md,
      }}
    >
      <View style={{ flex: 1 }}>
        <AppText>{label}</AppText>
        {hint ? (
          <AppText muted size={13}>
            {hint}
          </AppText>
        ) : null}
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        accessibilityLabel={label}
      />
    </View>
  );
}

function pushMessage(
  t: (k: MessageKey) => string,
  s: PushStatus,
): { kind: "warning" | "error"; text: string } | null {
  switch (s.kind) {
    case "unavailable":
      return {
        kind: "warning",
        text: t(
          s.reason === "no_project_id"
            ? "notif.push.noProject"
            : s.reason === "unsupported_device"
              ? "notif.push.simulator"
              : "notif.push.unsupported",
        ),
      };
    case "permission_denied":
      return { kind: "warning", text: t("notif.push.denied") };
    case "error":
      return {
        kind: "error",
        text: t(
          s.code === "token"
            ? "notif.push.errorToken"
            : s.code === "server_disabled"
              ? "notif.push.serverDisabled"
              : "notif.push.errorRegister",
        ),
      };
    default:
      return null;
  }
}

export default function NotificationsScreen() {
  const app = useApp();
  const { t } = app;
  const { profileId } = useLocalSearchParams<{ profileId?: string }>();
  const profile =
    app.profiles.find((p) => p.id === profileId) ?? app.activeProfile;
  const id = profile?.id;
  const signedIn = id ? app.signedIn[id] === true : false;

  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [prefsError, setPrefsError] = useState(false);

  const loadPrefs = useCallback(async () => {
    if (!id) return;
    setPrefsError(false);
    try {
      const res = await app
        .api(id)
        .client.GET("/api/v1/notifications/preferences");
      if (!res.response.ok || !res.data) throw new Error("prefs");
      setPrefs(res.data);
    } catch {
      setPrefsError(true);
    }
  }, [id]);

  useEffect(() => {
    // Never show another profile's state while this one loads.
    setStatus(null);
    setPrefs(null);
    setNote(null);
    if (!id || !signedIn) return;
    let cancelled = false;
    void app
      .push(id)
      .status()
      .then((s) => {
        if (!cancelled) setStatus(s);
      })
      .catch(() => undefined);
    void loadPrefs();
    return () => {
      cancelled = true;
    };
  }, [id, signedIn, loadPrefs]);

  if (!profile || !id)
    return <StateView kind="error" title={t("error.profile.not_found")} />;
  if (!signedIn) return <StateView kind="error" title={t("notif.signedOut")} />;

  const save = async (
    patch: Partial<Pick<Prefs, "enabled" | "includeNames">> & {
      events?: Partial<Record<EventType, boolean>>;
    },
  ) => {
    if (!prefs) return;
    const before = prefs;
    // Optimistic; reverted when the server rejects it.
    setPrefs({
      ...prefs,
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
      ...(patch.includeNames !== undefined
        ? { includeNames: patch.includeNames }
        : {}),
      events: { ...prefs.events, ...patch.events },
    });
    try {
      const res = await app
        .api(id)
        .client.PUT("/api/v1/notifications/preferences", { body: patch });
      if (!res.response.ok || !res.data) throw new Error("save");
      setPrefs(res.data);
      setPrefsError(false);
    } catch {
      setPrefs(before);
      setPrefsError(true);
    }
  };

  const run = async (fn: () => Promise<PushStatus>) => {
    setBusy(true);
    setNote(null);
    try {
      setStatus(await fn());
    } finally {
      setBusy(false);
    }
  };

  const message = status ? pushMessage(t, status) : null;
  const enabled = status?.kind === "enabled";

  return (
    <Screen>
      <AppText muted>{t("notif.server", { name: profile.name })}</AppText>
      <Card>
        <AppText bold>{t("notif.push.title")}</AppText>
        <AppText muted size={14}>
          {t("notif.push.explain")}
        </AppText>
        {message ? <Notice kind={message.kind}>{message.text}</Notice> : null}
        {note ? <Notice kind="warning">{note}</Notice> : null}
        {status ? (
          <AppText size={14}>
            {t(enabled ? "notif.push.enabled" : "notif.push.off")}
          </AppText>
        ) : null}
        {status?.kind === "permission_denied" ? (
          <Button
            label={t("notif.push.openSettings")}
            variant="secondary"
            onPress={() => void Linking.openSettings()}
          />
        ) : null}
        {status && status.kind !== "unavailable" ? (
          enabled ? (
            <Button
              label={t("notif.push.disable")}
              variant="secondary"
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  const r = await app.push(id).disable();
                  if (!r.serverNotified)
                    setNote(t("notif.push.unregisterFailed"));
                  return app.push(id).status();
                })
              }
            />
          ) : (
            <Button
              label={t("notif.push.enable")}
              disabled={busy}
              onPress={() => void run(() => app.push(id).enable())}
            />
          )
        ) : null}
      </Card>

      <Card>
        <AppText bold>{t("notif.prefs.title")}</AppText>
        {prefsError ? (
          <Notice kind="error">{t("notif.prefs.error")}</Notice>
        ) : null}
        {prefs && !prefs.serverEnabled ? (
          <Notice kind="warning">{t("notif.prefs.serverOff")}</Notice>
        ) : null}
        {prefs ? (
          <>
            <ToggleRow
              label={t("notif.prefs.enabled")}
              value={prefs.enabled}
              onChange={(v) => void save({ enabled: v })}
            />
            {EVENT_ORDER.filter((e) => prefs.eventTypes.includes(e)).map(
              (e) => (
                <ToggleRow
                  key={e}
                  label={t(`notif.event.${e}`)}
                  value={prefs.events[e] !== false}
                  disabled={!prefs.enabled}
                  onChange={(v) => void save({ events: { [e]: v } })}
                />
              ),
            )}
            <ToggleRow
              label={t("notif.prefs.includeNames")}
              hint={t("notif.prefs.includeNamesHint")}
              value={prefs.includeNames}
              disabled={!prefs.enabled}
              onChange={(v) => void save({ includeNames: v })}
            />
          </>
        ) : prefsError ? (
          <Button
            label={t("common.retry")}
            variant="secondary"
            onPress={() => void loadPrefs()}
          />
        ) : (
          <AppText muted>{t("common.loading")}</AppText>
        )}
      </Card>
    </Screen>
  );
}
