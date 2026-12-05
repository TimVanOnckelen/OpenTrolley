import type { JobRun } from "@opentrolley/api-client";
import { Button } from "@opentrolley/ui";

import { api, unwrap } from "../api.js";
import { Loaded, StatusBadge, useAction, useLoad } from "../common.js";
import { useI18n, type MessageKey } from "../i18n.js";

const COUNT_KEYS = [
  "members",
  "lists",
  "activeItems",
  "completedItems",
  "tombstones",
  "activityEvents",
  "recents",
] as const;

export function StatusPage() {
  const { t, formatDate } = useI18n();
  const act = useAction();
  const { state, reload } = useLoad(() =>
    unwrap(api.GET("/api/v1/admin/status")),
  );

  const runTone = (s: JobRun["status"]) =>
    s === "success" ? "ok" : s === "failed" ? "warn" : "muted";
  const flag = (on: boolean) => (
    <StatusBadge tone={on ? "ok" : "muted"}>
      {on ? t("status.configured") : t("status.notConfigured")}
    </StatusBadge>
  );

  return (
    <>
      <h1>{t("status.title")}</h1>
      <p className="lead">{t("status.lead")}</p>
      <Loaded state={state} reload={() => void reload()}>
        {(s) => (
          <>
            <ul className="status-grid">
              <li>
                <strong>{t("status.version")}</strong>
                <p>{s.version}</p>
              </li>
              <li>
                <strong>{t("status.database")}</strong>
                <p>
                  <StatusBadge tone={s.database.ok ? "ok" : "warn"}>
                    {s.database.ok ? t("status.dbOk") : t("status.dbDown")}
                  </StatusBadge>
                </p>
              </li>
              <li>
                <strong>{t("status.migrations")}</strong>
                <p>
                  {t("status.migrationsValue", {
                    applied: s.migrations.applied,
                    pending: s.migrations.pending,
                  })}
                </p>
              </li>
              <li>
                <strong>{t("status.oidc")}</strong>
                <p>{flag(s.oidc.configured)}</p>
              </li>
              <li>
                <strong>{t("status.webPush")}</strong>
                <p>{flag(s.push.webPushConfigured)}</p>
              </li>
              <li>
                <strong>{t("status.expoPush")}</strong>
                <p>{flag(s.push.expoConfigured)}</p>
              </li>
              <li>
                <strong>{t("status.purged")}</strong>
                <p>{s.sync.purgedThroughSeq}</p>
              </li>
            </ul>

            <h2>{t("status.counts")}</h2>
            <ul className="status-grid">
              {COUNT_KEYS.map((k) => (
                <li key={k}>
                  <strong>{t(`status.count.${k}` as MessageKey)}</strong>
                  <p>{s.counts[k]}</p>
                </li>
              ))}
            </ul>

            <h2>{t("status.jobs")}</h2>
            <ul className="card-list">
              {s.jobs.map((job) => (
                <li key={job.name} className="card">
                  <div>
                    <strong>{t(`status.job.${job.name}` as MessageKey)}</strong>
                    <div className="muted">
                      {t("status.schedule", { cron: job.schedule })} ·{" "}
                      {t("status.lastRun", {
                        when: job.lastRun
                          ? formatDate(job.lastRun.startedAt)
                          : t("status.never"),
                      })}
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      let status = "";
                      const ok = await act(async () => {
                        status = (
                          await unwrap(
                            api.POST("/api/v1/admin/jobs/{name}/run", {
                              params: {
                                path: {
                                  name: job.name as "retention-cleanup",
                                },
                              },
                            }),
                          )
                        ).run.status;
                      });
                      if (ok) {
                        await act(
                          async () => undefined,
                          t("status.runDone", {
                            status: t(`status.run.${status}` as MessageKey),
                          }),
                        );
                        await reload();
                      }
                    }}
                  >
                    {t("status.runNow")}
                  </Button>
                </li>
              ))}
            </ul>

            <h2>{t("status.runs")}</h2>
            {s.jobRuns.length === 0 ? (
              <p className="muted">{t("status.runsEmpty")}</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <caption className="ot-visually-hidden">
                    {t("status.runs")}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("status.run.job")}</th>
                      <th scope="col">{t("status.run.trigger")}</th>
                      <th scope="col">{t("status.run.status")}</th>
                      <th scope="col">{t("status.run.started")}</th>
                      <th scope="col">{t("status.run.finished")}</th>
                      <th scope="col">{t("status.run.counts")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.jobRuns.map((r) => (
                      <tr key={r.id}>
                        <th scope="row">
                          {t(`status.job.${r.name}` as MessageKey)}
                        </th>
                        <td>
                          {t(`status.trigger.${r.trigger}` as MessageKey)}
                        </td>
                        <td>
                          <StatusBadge tone={runTone(r.status)}>
                            {t(`status.run.${r.status}` as MessageKey)}
                          </StatusBadge>
                        </td>
                        <td>{formatDate(r.startedAt)}</td>
                        <td>{r.finishedAt ? formatDate(r.finishedAt) : "—"}</td>
                        <td>
                          {Object.entries(r.counts)
                            .filter(([, n]) => n > 0)
                            .map(([k, n]) => `${k}: ${n}`)
                            .join(", ") || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}
