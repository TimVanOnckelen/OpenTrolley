import type { Member, Role } from "@opentrolley/api-client";
import { Button } from "@opentrolley/ui";
import { useState } from "react";

import { api, unwrap } from "../api.js";
import {
  ConfirmDialog,
  Loaded,
  StatusBadge,
  useAction,
  useLoad,
} from "../common.js";
import { useI18n } from "../i18n.js";
import { useSession } from "../session.js";

export type MemberRole = Exclude<Role, "owner">;

export function grantableRoles(actor: Role): MemberRole[] {
  if (actor === "owner") return ["admin", "editor", "viewer"];
  if (actor === "admin") return ["editor", "viewer"];
  return [];
}

/** Mirrors the server policy: owners are never managed; admins manage editors/viewers. */
export function canManage(actor: Role, target: Role): boolean {
  if (target === "owner") return false;
  if (actor === "owner") return true;
  return actor === "admin" && (target === "editor" || target === "viewer");
}

export function fetchMembers(): Promise<Member[]> {
  return unwrap(api.GET("/api/v1/members")).then((r) => r.members);
}

type Pending =
  | { kind: "remove"; member: Member }
  | { kind: "transfer"; member: Member }
  | null;

export function MembersPage() {
  const { t } = useI18n();
  const { user, role: actorRole } = useSession();
  const act = useAction();
  const { state, reload } = useLoad(fetchMembers);
  const [pending, setPending] = useState<Pending>(null);

  return (
    <>
      <h1>{t("members.title")}</h1>
      <p className="lead">{t("members.lead")}</p>
      <Loaded state={state} reload={() => void reload()}>
        {(members) => (
          <div
            className="table-wrap"
            role="region"
            aria-label={t("members.title")}
            tabIndex={0}
          >
            <table className="data-table">
              <caption className="ot-visually-hidden">
                {t("members.title")}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("members.name")}</th>
                  <th scope="col">{t("members.role")}</th>
                  <th scope="col">{t("members.status")}</th>
                  <th scope="col">{t("members.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const manageable =
                    m.userId !== user.id && canManage(actorRole, m.role);
                  const options = grantableRoles(actorRole);
                  return (
                    <tr key={m.userId}>
                      <th scope="row">
                        {m.displayName}
                        {m.userId === user.id ? ` ${t("members.you")}` : ""}
                        <div className="muted">{m.email}</div>
                      </th>
                      <td>
                        {manageable ? (
                          <select
                            className="ot-input"
                            aria-label={t("members.roleFor", {
                              name: m.displayName,
                            })}
                            value={m.role}
                            onChange={async (e) => {
                              const next = e.target.value as MemberRole;
                              const ok = await act(
                                async () =>
                                  unwrap(
                                    api.PATCH("/api/v1/members/{userId}", {
                                      params: { path: { userId: m.userId } },
                                      body: { role: next },
                                    }),
                                  ),
                                t("members.roleChanged", {
                                  name: m.displayName,
                                }),
                              );
                              if (ok) await reload();
                            }}
                          >
                            {options.map((r) => (
                              <option key={r} value={r}>
                                {t(`role.${r}`)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          t(`role.${m.role}`)
                        )}
                      </td>
                      <td>
                        <StatusBadge
                          tone={m.status === "active" ? "ok" : "warn"}
                        >
                          {m.status === "active"
                            ? t("members.active")
                            : t("members.disabled")}
                        </StatusBadge>
                      </td>
                      <td>
                        <div className="actions">
                          {manageable ? (
                            <>
                              <Button
                                variant="secondary"
                                onClick={async () => {
                                  const disabling = m.status === "active";
                                  const ok = await act(
                                    () =>
                                      unwrap(
                                        api.POST(
                                          disabling
                                            ? "/api/v1/members/{userId}/disable"
                                            : "/api/v1/members/{userId}/enable",
                                          {
                                            params: {
                                              path: { userId: m.userId },
                                            },
                                          },
                                        ),
                                      ),
                                    t(
                                      disabling
                                        ? "members.disabledDone"
                                        : "members.enabledDone",
                                      { name: m.displayName },
                                    ),
                                  );
                                  if (ok) await reload();
                                }}
                              >
                                {m.status === "active"
                                  ? t("members.disable")
                                  : t("members.enable")}
                              </Button>
                              <Button
                                variant="danger"
                                onClick={() =>
                                  setPending({ kind: "remove", member: m })
                                }
                              >
                                {t("members.remove")}
                              </Button>
                            </>
                          ) : null}
                          {actorRole === "owner" && m.role !== "owner" ? (
                            <Button
                              variant="ghost"
                              onClick={() =>
                                setPending({ kind: "transfer", member: m })
                              }
                            >
                              {t("members.transfer")}
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {members.length === 0 ? (
              <p className="muted">{t("members.empty")}</p>
            ) : null}
          </div>
        )}
      </Loaded>
      <ConfirmDialog
        open={pending?.kind === "remove"}
        title={t("members.confirmRemove", {
          name: pending?.member.displayName ?? "",
        })}
        text={t("members.confirmRemoveText", {
          name: pending?.member.displayName ?? "",
        })}
        confirmLabel={t("members.remove")}
        onClose={() => setPending(null)}
        onConfirm={async () => {
          const member = pending!.member;
          const ok = await act(
            () =>
              unwrap(
                api.DELETE("/api/v1/members/{userId}", {
                  params: { path: { userId: member.userId } },
                }),
              ),
            t("members.removedDone", { name: member.displayName }),
          );
          setPending(null);
          if (ok) await reload();
        }}
      />
      <ConfirmDialog
        open={pending?.kind === "transfer"}
        title={t("members.confirmTransfer", {
          name: pending?.member.displayName ?? "",
        })}
        text={t("members.confirmTransferText", {
          name: pending?.member.displayName ?? "",
        })}
        confirmLabel={t("members.transfer")}
        onClose={() => setPending(null)}
        onConfirm={async () => {
          const member = pending!.member;
          const ok = await act(
            () =>
              unwrap(
                api.POST("/api/v1/members/transfer-ownership", {
                  body: { userId: member.userId, demoteTo: "admin" },
                }),
              ),
            t("members.transferred", { name: member.displayName }),
          );
          setPending(null);
          // The caller was demoted: reload the whole app state.
          if (ok) window.location.reload();
        }}
      />
    </>
  );
}
