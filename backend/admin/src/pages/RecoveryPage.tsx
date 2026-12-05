import type { RecoveryLink } from "@opentrolley/api-client";
import { Button, Dialog, TextField } from "@opentrolley/ui";
import { useState, type FormEvent } from "react";

import { api, unwrap } from "../api.js";
import {
  CopyField,
  Loaded,
  SelectField,
  StatusBadge,
  useAction,
  useLoad,
} from "../common.js";
import { useI18n } from "../i18n.js";
import { useSession } from "../session.js";
import { canManage, fetchMembers } from "./MembersPage.js";

export function RecoveryPage() {
  const { t, formatDate } = useI18n();
  const { user, role: actorRole } = useSession();
  const act = useAction();
  const members = useLoad(fetchMembers);
  const links = useLoad(() =>
    unwrap(api.GET("/api/v1/recovery-links")).then((r) => r.recoveryLinks),
  );
  const [userId, setUserId] = useState("");
  const [hours, setHours] = useState("24");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ url: string; name: string } | null>(
    null,
  );

  async function submit(event: FormEvent, candidates: { userId: string }[]) {
    event.preventDefault();
    const target = userId || candidates[0]?.userId;
    if (!target) return;
    setBusy(true);
    let result: { url: string; recoveryLink: RecoveryLink } | undefined;
    const ok = await act(async () => {
      result = await unwrap(
        api.POST("/api/v1/members/{userId}/recovery-links", {
          params: { path: { userId: target } },
          body: { expiresInHours: Number(hours) },
        }),
      );
    });
    setBusy(false);
    if (ok && result) {
      setCreated({ url: result.url, name: result.recoveryLink.displayName });
      await links.reload();
    }
  }

  const tone = (s: RecoveryLink["status"]) => (s === "active" ? "ok" : "muted");

  return (
    <>
      <h1>{t("recovery.title")}</h1>
      <p className="lead">{t("recovery.lead")}</p>
      <Loaded state={members.state} reload={() => void members.reload()}>
        {(all) => {
          const candidates = all.filter(
            (m) =>
              m.userId !== user.id &&
              m.status === "active" &&
              canManage(actorRole, m.role),
          );
          return candidates.length === 0 ? (
            <p className="muted">{t("recovery.noMembers")}</p>
          ) : (
            <form
              className="card form-grid"
              onSubmit={(e) => void submit(e, candidates)}
            >
              <SelectField
                label={t("recovery.member")}
                value={userId || candidates[0]!.userId}
                onChange={(e) => setUserId(e.target.value)}
              >
                {candidates.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName} ({m.email})
                  </option>
                ))}
              </SelectField>
              <TextField
                label={t("recovery.expires")}
                type="number"
                min={1}
                max={168}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                required
              />
              <div>
                <Button type="submit" loading={busy}>
                  {t("recovery.create")}
                </Button>
              </div>
            </form>
          );
        }}
      </Loaded>

      <h2>{t("recovery.list")}</h2>
      <Loaded state={links.state} reload={() => void links.reload()}>
        {(items) =>
          items.length === 0 ? (
            <p className="muted">{t("recovery.empty")}</p>
          ) : (
            <ul className="card-list">
              {items.map((link) => (
                <li key={link.id} className="card">
                  <div>
                    <strong>{link.displayName}</strong>{" "}
                    <StatusBadge tone={tone(link.status)}>
                      {t(`recovery.status.${link.status}`)}
                    </StatusBadge>
                    <div className="muted">
                      {t("invites.expiresAt", {
                        date: formatDate(link.expiresAt),
                      })}
                    </div>
                  </div>
                  {link.status === "active" ? (
                    <Button
                      variant="danger"
                      onClick={async () => {
                        const ok = await act(
                          () =>
                            unwrap(
                              api.DELETE("/api/v1/recovery-links/{id}", {
                                params: { path: { id: link.id } },
                              }),
                            ),
                          t("recovery.revoked"),
                        );
                        if (ok) await links.reload();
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
        title={t("recovery.created")}
        closeLabel={t("app.close")}
        footer={
          <Button onClick={() => setCreated(null)}>{t("app.close")}</Button>
        }
      >
        {created ? (
          <>
            <p>{t("recovery.createdText", { name: created.name })}</p>
            <CopyField label={t("recovery.link")} value={created.url} />
          </>
        ) : null}
      </Dialog>
    </>
  );
}
