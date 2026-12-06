import {
  Button,
  Dialog,
  EmptyState,
  Icon,
  useTheme,
  useToast,
  type ThemePreference,
} from "@opentrolley/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";

import { api, resetApiClient, unwrap } from "./api/client.js";
import { useSession } from "./auth/AuthProvider.js";
import { LOCALES, useI18n, type Locale } from "./i18n/index.js";
import { NotificationSettings } from "./push/NotificationSettings.js";
import { disablePush } from "./push/pushClient.js";
import { wipeEverything } from "./sync/session.js";
import { useReplicaView, useSync } from "./sync/SyncProvider.js";

/**
 * Sign out (SYNC-15): warns about unsynchronized changes and deletes the local
 * replica, outbox and cached session only after the user confirms.
 */
export function SignOut() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const session = useSession();
  const { replica, engine } = useSync();
  const view = useReplicaView();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const unsynced = view.pendingCount + view.rejected.length;

  async function confirm() {
    const userId = session.user?.id;
    if (!userId) return;
    setBusy(true);
    // Drop the push subscription while the session can still authorize the DELETE.
    await disablePush(userId).catch(() => undefined);
    try {
      await unwrap(api().POST("/api/v1/auth/logout"));
    } catch {
      toast.show({ message: t("signout.error"), tone: "danger" });
      setBusy(false);
      return;
    }
    engine.stop();
    replica.close();
    await wipeEverything(userId);
    resetApiClient();
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "session" });
    setBusy(false);
    setOpen(false);
    await session.refresh();
  }

  return (
    <>
      <fieldset className="fieldset">
        <legend>{t("settings.account")}</legend>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {t("signout.button")}
        </Button>
      </fieldset>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t("signout.title")}
        closeLabel={t("common.close")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              onClick={() => void confirm()}
              loading={busy}
              loadingLabel={t("common.loading")}
            >
              {t("signout.confirm")}
            </Button>
          </>
        }
      >
        <p role={unsynced > 0 ? "alert" : undefined}>
          {unsynced > 0
            ? t("signout.unsynced", { count: unsynced })
            : t("signout.clean")}
        </p>
      </Dialog>
    </>
  );
}

export function SettingsPage() {
  const { t, locale, setLocale } = useI18n();
  const { preference, setPreference } = useTheme();
  const themes: ThemePreference[] = ["system", "light", "dark"];

  return (
    <>
      <h1>{t("settings.title")}</h1>
      <fieldset className="fieldset">
        <legend>{t("settings.theme")}</legend>
        {themes.map((value) => (
          <label key={value} className="radio">
            <input
              type="radio"
              name="theme"
              value={value}
              checked={preference === value}
              onChange={() => setPreference(value)}
            />
            {t(`settings.theme.${value}`)}
          </label>
        ))}
      </fieldset>
      <div className="field-row">
        <label htmlFor="language" className="ot-field__label">
          {t("settings.language")}
        </label>
        <select
          id="language"
          className="ot-input"
          value={locale}
          onChange={(e) => setLocale(e.target.value as Locale)}
        >
          {LOCALES.map((l) => (
            <option key={l} value={l}>
              {t(`settings.language.${l}`)}
            </option>
          ))}
        </select>
      </div>
      <NotificationSettings />
      <SignOut />
    </>
  );
}

export function NotFoundPage() {
  const { t } = useI18n();
  return (
    <EmptyState
      icon={<Icon name="alert" size={40} />}
      title={t("notfound.title")}
      action={
        <Link to="/lists" className="ot-button ot-button--secondary">
          {t("common.back")}
        </Link>
      }
    />
  );
}
