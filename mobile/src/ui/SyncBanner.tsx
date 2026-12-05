import { useRouter } from "expo-router";
import { Alert, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { pluralKey, type MessageKey } from "../core/i18n";
import type { RejectedInfo } from "../core/sync/engine";
import { useSyncSession } from "../data/DataProvider";
import { useSyncStatus } from "../data/syncHooks";
import { useApp } from "../state/AppProvider";
import { AppText, Button, Notice } from "./components";

const REASONS = new Set([
  "retries_exhausted",
  "insufficient_role",
  "entity_not_found",
  "list_not_found",
  "list_deleted",
  "validation_error",
  "limit_reached",
  "invalid_reference",
  "equivalent_item_unit_mismatch",
]);

export function rejectedLabelKeys(r: RejectedInfo): {
  what: MessageKey;
  reason: MessageKey;
} {
  const what = `sync.what.${r.entity}.${r.op}` as MessageKey;
  return {
    what,
    reason: (r.code && REASONS.has(r.code)
      ? `sync.reason.${r.code}`
      : "sync.reason.other") as MessageKey,
  };
}

/**
 * Pending / offline / rejected / resync / blocked states of the replica (SYNC-10). Shown above
 * every data screen; each state names what happened and offers the next step.
 */
export function SyncBanner({ topInset }: { topInset?: boolean }) {
  const { t, theme, locale, activeProfile } = useApp();
  const router = useRouter();
  const { session } = useSyncSession();
  const s = useSyncStatus();
  const insets = useSafeAreaInsets();
  const visible =
    s.blocked !== null ||
    s.rejected.length > 0 ||
    s.resyncedAt !== null ||
    !s.online ||
    (s.syncing && s.pending > 0);
  if (!session || !visible) return null;
  const engine = session.engine;
  const unsynced = s.pending + s.rejected.length;

  return (
    <View
      style={{
        gap: theme.spacing.sm,
        paddingHorizontal: theme.spacing.md,
        paddingTop: theme.spacing.sm + (topInset ? insets.top : 0),
      }}
    >
      {s.blocked === "signed_out" ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Notice kind="error">
            {t("sync.signedOut")}
            {unsynced > 0
              ? ` ${t(pluralKey(locale, "sync.signedOutPending", unsynced), { count: unsynced })}`
              : ""}
          </Notice>
          {activeProfile ? (
            <Button
              label={t("settings.signIn")}
              onPress={() =>
                router.push({
                  pathname: "/login",
                  params: { profileId: activeProfile.id },
                })
              }
            />
          ) : null}
        </View>
      ) : null}

      {s.blocked === "user_mismatch" ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Notice kind="error">{t("sync.userMismatch")}</Notice>
          <Button
            label={t("sync.discardAndContinue")}
            variant="secondary"
            onPress={() =>
              Alert.alert(t("sync.discardTitle"), t("sync.discardBody"), [
                { text: t("sync.keepUnsent"), style: "cancel" },
                {
                  text: t("sync.discardAndContinue"),
                  style: "destructive",
                  onPress: () => void session.adoptCurrentUser(),
                },
              ])
            }
          />
        </View>
      ) : null}

      {s.blocked === "access_revoked" ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Notice kind="error">{t("sync.revoked")}</Notice>
          <Button
            label={t("sync.retry")}
            variant="secondary"
            onPress={() => void engine.unblock()}
          />
        </View>
      ) : null}

      {s.rejected.length > 0 ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Notice kind="warning">
            {t(pluralKey(locale, "sync.rejected", s.rejected.length), {
              count: s.rejected.length,
            })}
          </Notice>
          {s.rejected.map((r) => {
            const k = rejectedLabelKeys(r);
            return (
              <View
                key={r.mutationId}
                style={{ gap: theme.spacing.xs }}
                accessibilityRole="alert"
              >
                <AppText size={14}>
                  {t("sync.rejectedRow", {
                    what: t(k.what),
                    reason: t(k.reason),
                  })}
                </AppText>
                <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      label={t("sync.retry")}
                      variant="secondary"
                      onPress={() => void engine.retryRejected(r.mutationId)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button
                      label={t("sync.dismiss")}
                      variant="secondary"
                      onPress={() => void engine.dismissRejected(r.mutationId)}
                    />
                  </View>
                </View>
              </View>
            );
          })}
          {s.rejected.length > 1 ? (
            <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Button
                  label={t("sync.retryAll")}
                  variant="secondary"
                  onPress={() => void engine.retryRejected()}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label={t("sync.dismissAll")}
                  variant="secondary"
                  onPress={() => void engine.dismissRejected()}
                />
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      {s.resyncedAt !== null ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Notice kind="warning">{t("sync.resynced")}</Notice>
          <Button
            label={t("sync.dismiss")}
            variant="secondary"
            onPress={() => engine.dismissResync()}
          />
        </View>
      ) : null}

      {!s.blocked && !s.online ? (
        <AppText muted size={14}>
          {s.pending > 0
            ? t(pluralKey(locale, "sync.offlinePending", s.pending), {
                count: s.pending,
              })
            : t("sync.offline")}
        </AppText>
      ) : null}
      {!s.blocked && s.online && s.syncing && s.pending > 0 ? (
        <AppText muted size={14}>
          {t(pluralKey(locale, "sync.syncing", s.pending), {
            count: s.pending,
          })}
        </AppText>
      ) : null}
    </View>
  );
}
