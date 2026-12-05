import type { AdminSetting, AdminSettings } from "@opentrolley/api-client";
import { Button, TextField } from "@opentrolley/ui";
import { useState, type FormEvent } from "react";

import { api, unwrap } from "../api.js";
import {
  ConfirmDialog,
  Loaded,
  StatusBadge,
  useAction,
  useLoad,
} from "../common.js";
import { useI18n, type MessageKey } from "../i18n.js";

const LABELS: Record<string, MessageKey> = {
  "retention.completedItemsDays": "settings.completedItemsDays",
  "retention.activityDays": "settings.activityDays",
  "retention.tombstoneDays": "settings.tombstoneDays",
  "oidc.issuer": "settings.oidcIssuer",
  "oidc.clientId": "settings.oidcClientId",
  "oidc.clientSecret": "settings.oidcClientSecret",
  "oidc.buttonLabel": "settings.oidcButtonLabel",
  "push.vapidPublicKey": "settings.vapidPublicKey",
  "push.vapidPrivateKey": "settings.vapidPrivateKey",
  "push.vapidSubject": "settings.vapidSubject",
  "push.expoAccessToken": "settings.expoAccessToken",
};

function SettingsForm({
  data,
  onSaved,
}: {
  data: AdminSettings;
  onSaved: () => Promise<void>;
}) {
  const { t } = useI18n();
  const act = useAction();
  const [name, setName] = useState(data.household.name);
  // Edited values by key; absent = untouched. null = clear/reset.
  const [edits, setEdits] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);

  const byKey = (key: string) => data.settings.find((s) => s.key === key)!;
  const min = byKey("retention.tombstoneDays").min ?? 30;

  function renderSetting(s: AdminSetting) {
    const label = t(LABELS[s.key] ?? "app.none", { min });
    const lockedHint = s.locked
      ? t("settings.locked", { env: s.env })
      : undefined;
    if (s.secret) {
      const status = s.isSet
        ? t("settings.secretSet")
        : t("settings.secretUnset");
      return (
        <div key={s.key} className="setting-row">
          <TextField
            label={label}
            type="password"
            autoComplete="new-password"
            disabled={s.locked}
            placeholder={s.isSet ? "••••••••" : ""}
            hint={[
              status,
              lockedHint,
              s.isSet && !s.locked ? t("settings.secretReplace") : undefined,
            ]
              .filter(Boolean)
              .join(" · ")}
            value={edits[s.key] ?? ""}
            onChange={(e) =>
              setEdits({ ...edits, [s.key]: e.target.value || null })
            }
          />
          {s.locked ? (
            <StatusBadge tone="warn">{t("settings.lockedBadge")}</StatusBadge>
          ) : null}
          {!s.locked && s.isSet ? (
            <Button
              variant="ghost"
              type="button"
              onClick={() => setEdits({ ...edits, [s.key]: "" })}
              aria-label={`${t("settings.secretClear")}: ${label}`}
            >
              {t("settings.secretClear")}
            </Button>
          ) : null}
        </div>
      );
    }
    const current = edits[s.key] ?? (s.value === null ? "" : String(s.value));
    return (
      <div key={s.key} className="setting-row">
        <TextField
          label={label}
          type={s.type === "int" ? "number" : "text"}
          {...(s.min !== null ? { min: s.min } : {})}
          {...(s.max !== null ? { max: s.max } : {})}
          disabled={s.locked}
          hint={
            lockedHint ??
            (s.value === null ? t("settings.notConfigured") : undefined)
          }
          value={current}
          onChange={(e) => setEdits({ ...edits, [s.key]: e.target.value })}
        />
        {s.locked ? (
          <StatusBadge tone="warn">{t("settings.lockedBadge")}</StatusBadge>
        ) : null}
      </div>
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const settings: Record<string, string | number | null> = {};
    for (const [key, raw] of Object.entries(edits)) {
      const def = byKey(key);
      if (def.locked) continue;
      if (raw === null || raw === "") {
        // Empty: reset ints to default, clear secrets/strings.
        if (def.secret || def.type === "string") settings[key] = null;
        else if (raw === "") settings[key] = null;
        continue;
      }
      settings[key] = def.type === "int" ? Number(raw) : raw;
    }
    setBusy(true);
    const ok = await act(
      () =>
        unwrap(
          api.PUT("/api/v1/admin/settings", {
            body: {
              householdName: name.trim(),
              settings,
            },
          }),
        ),
      t("settings.saved"),
    );
    setBusy(false);
    if (ok) {
      setEdits({});
      await onSaved();
    }
  }

  const group = (g: string) => data.settings.filter((s) => s.group === g);

  return (
    <form onSubmit={submit}>
      <section className="card">
        <h2>{t("settings.household")}</h2>
        <TextField
          label={t("settings.householdName")}
          value={name}
          maxLength={100}
          required
          onChange={(e) => setName(e.target.value)}
        />
      </section>
      <section className="card">
        <h2>{t("settings.retention")}</h2>
        <p className="muted">{t("settings.retentionLead")}</p>
        {group("retention").map(renderSetting)}
      </section>
      <section className="card">
        <h2>{t("settings.oidc")}</h2>
        <p className="muted">{t("settings.oidcLead")}</p>
        {group("oidc").map(renderSetting)}
      </section>
      <section className="card">
        <h2>{t("settings.push")}</h2>
        <p className="muted">{t("settings.pushLead")}</p>
        {group("push").map(renderSetting)}
      </section>
      <div className="row">
        <Button type="submit" loading={busy}>
          {t("app.save")}
        </Button>
      </div>
    </form>
  );
}

export function SettingsPage() {
  const { t } = useI18n();
  const act = useAction();
  const { state, reload } = useLoad(() =>
    unwrap(api.GET("/api/v1/admin/settings")),
  );
  const [confirmRecents, setConfirmRecents] = useState(false);

  return (
    <>
      <h1>{t("settings.title")}</h1>
      <p className="lead">{t("settings.lead")}</p>
      <Loaded state={state} reload={() => void reload()}>
        {(data) => <SettingsForm data={data} onSaved={reload} />}
      </Loaded>
      <section className="card">
        <h2>{t("settings.maintenance")}</h2>
        <p className="muted">{t("settings.clearRecentsText")}</p>
        <Button variant="danger" onClick={() => setConfirmRecents(true)}>
          {t("settings.clearRecents")}
        </Button>
      </section>
      <ConfirmDialog
        open={confirmRecents}
        title={t("settings.confirmRecents")}
        text={t("settings.confirmRecentsText")}
        confirmLabel={t("settings.clearRecents")}
        onClose={() => setConfirmRecents(false)}
        onConfirm={async () => {
          let cleared = 0;
          const ok = await act(async () => {
            cleared = (await unwrap(api.DELETE("/api/v1/recents"))).cleared;
          });
          setConfirmRecents(false);
          if (ok) {
            await act(
              async () => undefined,
              t("settings.recentsCleared", { count: cleared }),
            );
          }
        }}
      />
    </>
  );
}
