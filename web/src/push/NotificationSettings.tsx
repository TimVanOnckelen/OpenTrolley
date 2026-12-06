import type { components } from "@opentrolley/api-client";

import { Button, Checkbox, Spinner, useToast } from "@opentrolley/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { api, unwrap } from "../api/client.js";
import { useSession } from "../auth/AuthProvider.js";
import { useI18n, type MessageKey } from "../i18n/index.js";
import {
  disablePush,
  enablePush,
  getPushStatus,
  type PushStatus,
} from "./pushClient.js";

const KEY = ["notification-preferences"] as const;

type Update = components["schemas"]["NotificationPreferencesUpdate"];

export function NotificationSettings() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useSession();
  const prefs = useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(api().GET("/api/v1/notifications/preferences")),
  });
  const save = useMutation({
    mutationFn: (body: Update) =>
      unwrap(api().PUT("/api/v1/notifications/preferences", { body })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
    onError: () =>
      toast.show({ message: t("notif.saveError"), tone: "danger" }),
  });

  const [status, setStatus] = useState<PushStatus | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const refreshStatus = useCallback(() => {
    void getPushStatus().then(setStatus);
  }, []);
  useEffect(refreshStatus, [refreshStatus]);

  async function toggleDevice() {
    if (!user) return;
    setBusy(true);
    setNotice(null);
    try {
      if (status === "subscribed") {
        await disablePush(user.id);
        toast.show({ message: t("notif.push.disabledToast") });
      } else {
        const result = await enablePush(user.id);
        if (result === "subscribed")
          toast.show({ message: t("notif.push.enabledToast") });
        else if (result === "denied") setNotice("notif.push.denied");
        else if (result === "needs-install")
          setNotice("notif.push.needsInstall");
        else if (result === "unsupported") setNotice("notif.push.unsupported");
        else setNotice("notif.push.notConfigured");
      }
    } catch {
      setNotice("notif.push.error");
    } finally {
      setBusy(false);
      refreshStatus();
    }
  }

  if (prefs.isPending) return <Spinner label={t("common.loading")} />;
  if (prefs.isError) return <p role="alert">{t("notif.loadError")}</p>;
  const p = prefs.data;
  const statusKey: MessageKey | null =
    status === "denied"
      ? "notif.push.denied"
      : status === "unsupported"
        ? "notif.push.unsupported"
        : status === "needs-install"
          ? "notif.push.needsInstall"
          : status === "subscribed"
            ? "notif.push.subscribed"
            : status === "unsubscribed"
              ? "notif.push.unsubscribed"
              : null;
  const canToggle =
    status === "subscribed" || status === "unsubscribed" || status === "denied";

  return (
    <fieldset className="fieldset stack" aria-busy={save.isPending}>
      <legend>{t("notif.title")}</legend>
      {!p.serverEnabled ? (
        <p role="status">{t("notif.serverDisabled")}</p>
      ) : null}
      <Checkbox
        label={t("notif.enabled")}
        checked={p.enabled}
        onChange={(e) => save.mutate({ enabled: e.target.checked })}
      />
      <fieldset className="fieldset" disabled={!p.enabled}>
        <legend>{t("notif.events")}</legend>
        {p.eventTypes.map((type) => (
          <Checkbox
            key={type}
            label={t(`notif.event.${type}` as MessageKey)}
            checked={p.events[type] ?? true}
            onChange={(e) =>
              save.mutate({ events: { [type]: e.target.checked } })
            }
          />
        ))}
        <Checkbox
          label={t("notif.includeNames")}
          checked={p.includeNames}
          onChange={(e) => save.mutate({ includeNames: e.target.checked })}
        />
        <p className="ot-field__hint">{t("notif.includeNamesHint")}</p>
      </fieldset>
      <h3>{t("notif.device")}</h3>
      {statusKey ? <p role="status">{t(notice ?? statusKey)}</p> : null}
      {canToggle ? (
        <Button
          variant="secondary"
          onClick={() => void toggleDevice()}
          loading={busy}
          loadingLabel={t("common.loading")}
        >
          {status === "subscribed"
            ? t("notif.push.disable")
            : t("notif.push.enable")}
        </Button>
      ) : null}
    </fieldset>
  );
}
