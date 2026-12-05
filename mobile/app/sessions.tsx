import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert } from "react-native";

import type { SessionInfo } from "../src/core/auth";
import { useApp } from "../src/state/AppProvider";
import {
  AppText,
  Button,
  Card,
  Notice,
  Screen,
  StateView,
} from "../src/ui/components";
import { describeError } from "../src/ui/errors";

export default function SessionsScreen() {
  const app = useApp();
  const { t } = app;
  const router = useRouter();
  const { profileId } = useLocalSearchParams<{ profileId?: string }>();
  const id = profileId ?? app.activeProfile?.id;
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setError(null);
    setSessions(null);
    try {
      setSessions(await app.api(id).listSessions());
    } catch (e) {
      setError(describeError(t, e));
    }
  }, [id, t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!id)
    return <StateView kind="error" title={t("error.profile.not_found")} />;
  if (error) {
    return (
      <StateView
        kind="error"
        title={error}
        actionLabel={t("common.retry")}
        onAction={() => void load()}
      />
    );
  }
  if (!sessions)
    return <StateView kind="loading" title={t("common.loading")} />;

  const revoke = async (s: SessionInfo) => {
    try {
      await app.api(id).revokeSession(s.id);
      if (s.current) {
        await app.markSignedOut(id);
        router.replace("/");
        return;
      }
      await load();
    } catch (e) {
      setError(describeError(t, e));
    }
  };

  const confirmRevoke = (s: SessionInfo) => {
    const name = s.deviceName ?? t("sessions.unknownDevice");
    Alert.alert(t("sessions.revoke"), t("sessions.revokeConfirm", { name }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("sessions.revoke"),
        style: "destructive",
        onPress: () => void revoke(s),
      },
    ]);
  };

  return (
    <Screen>
      {sessions.length === 0 ? (
        <Notice kind="warning">{t("sessions.empty")}</Notice>
      ) : null}
      {sessions.map((s) => (
        <Card key={s.id}>
          <AppText bold>
            {s.deviceName ?? t("sessions.unknownDevice")}
            {s.current ? `  (${t("sessions.current")})` : ""}
          </AppText>
          <AppText muted size={14}>
            {t("sessions.lastUsed", {
              date: new Date(s.lastUsedAt ?? s.createdAt).toLocaleString(),
            })}
          </AppText>
          <Button
            label={t("sessions.revoke")}
            variant="danger"
            onPress={() => confirmRevoke(s)}
          />
        </Card>
      ))}
    </Screen>
  );
}
