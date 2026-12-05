import type { CreatedInvitation, Invitation } from "@opentrolley/api-client";
import { Button, Dialog, TextField } from "@opentrolley/ui";
import { useState, type FormEvent } from "react";

import { api, unwrap } from "../api.js";
import {
  CopyField,
  Loaded,
  QrCode,
  SelectField,
  StatusBadge,
  useAction,
  useLoad,
} from "../common.js";
import { useI18n } from "../i18n.js";
import { useSession } from "../session.js";
import { grantableRoles, type MemberRole } from "./MembersPage.js";

export function InvitesPage() {
  const { t, formatDate } = useI18n();
  const { role: actorRole } = useSession();
  const act = useAction();
  const { state, reload } = useLoad(() =>
    unwrap(api.GET("/api/v1/invitations")).then((r) => r.invitations),
  );
  const roles = grantableRoles(actorRole);
  const [role, setRole] = useState<MemberRole>(roles[roles.length - 1]!);
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState("1");
  const [hours, setHours] = useState("168");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedInvitation | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    let result: CreatedInvitation | undefined;
    const ok = await act(async () => {
      result = await unwrap(
        api.POST("/api/v1/invitations", {
          body: {
            role,
            maxUses: Number(maxUses),
            expiresInHours: Number(hours),
            ...(label.trim() ? { label: label.trim() } : {}),
          },
        }),
      );
    });
    setBusy(false);
    if (ok && result) {
      setCreated(result);
      setLabel("");
      await reload();
    }
  }

  const statusTone = (s: Invitation["status"]) =>
    s === "active" ? "ok" : "muted";

  return (
    <>
      <h1>{t("invites.title")}</h1>
      <p className="lead">{t("invites.lead")}</p>
      <form className="card form-grid" onSubmit={submit}>
        <SelectField
          label={t("invites.role")}
          value={role}
          onChange={(e) => setRole(e.target.value as MemberRole)}
        >
          {roles.map((r) => (
            <option key={r} value={r}>
              {t(`role.${r}`)}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t("invites.label")}
          value={label}
          maxLength={100}
          onChange={(e) => setLabel(e.target.value)}
        />
        <TextField
          label={t("invites.maxUses")}
          type="number"
          min={1}
          max={1000}
          value={maxUses}
          onChange={(e) => setMaxUses(e.target.value)}
          required
        />
        <TextField
          label={t("invites.expires")}
          type="number"
          min={1}
          max={2160}
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          required
        />
        <div>
          <Button type="submit" loading={busy}>
            {t("invites.create")}
          </Button>
        </div>
      </form>

      <h2>{t("invites.list")}</h2>
      <Loaded state={state} reload={() => void reload()}>
        {(invitations) =>
          invitations.length === 0 ? (
            <p className="muted">{t("invites.empty")}</p>
          ) : (
            <ul className="card-list">
              {invitations.map((inv) => (
                <li key={inv.id} className="card">
                  <div>
                    <strong>{inv.label ?? t(`role.${inv.role}`)}</strong>{" "}
                    <StatusBadge tone={statusTone(inv.status)}>
                      {t(`invites.status.${inv.status}`)}
                    </StatusBadge>
                    <div className="muted">
                      {t(`role.${inv.role}`)} ·{" "}
                      {t("invites.uses", {
                        used: inv.useCount,
                        max: inv.maxUses,
                      })}{" "}
                      ·{" "}
                      {t("invites.expiresAt", {
                        date: formatDate(inv.expiresAt),
                      })}
                    </div>
                  </div>
                  {inv.status === "active" ? (
                    <Button
                      variant="danger"
                      onClick={async () => {
                        const ok = await act(
                          () =>
                            unwrap(
                              api.DELETE("/api/v1/invitations/{id}", {
                                params: { path: { id: inv.id } },
                              }),
                            ),
                          t("invites.revoked"),
                        );
                        if (ok) await reload();
                      }}
                    >
                      {t("app.revoke")}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>

      <Dialog
        open={created !== null}
        onClose={() => setCreated(null)}
        title={t("invites.created")}
        closeLabel={t("app.close")}
        footer={
          <Button onClick={() => setCreated(null)}>{t("app.close")}</Button>
        }
      >
        {created ? (
          <>
            <p>{t("invites.createdText")}</p>
            <CopyField label={t("invites.link")} value={created.url} />
            <QrCode value={created.qrPayload} label={t("invites.qr")} />
          </>
        ) : null}
      </Dialog>
    </>
  );
}
