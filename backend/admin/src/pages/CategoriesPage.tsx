import type { Category } from "@opentrolley/api-client";
import { Button, Dialog, TextField } from "@opentrolley/ui";
import { useState, type FormEvent } from "react";

import { api, unwrap } from "../api.js";
import {
  ConfirmDialog,
  Loaded,
  StatusBadge,
  useAction,
  useLoad,
} from "../common.js";
import { useI18n } from "../i18n.js";

function sortCategories(list: Category[]): Category[] {
  return [...list].sort((a, b) =>
    a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : 1,
  );
}

export function CategoriesPage() {
  const { t, locale } = useI18n();
  const act = useAction();
  const { state, reload } = useLoad(() =>
    unwrap(
      api.GET("/api/v1/categories", { params: { query: { locale } } }),
    ).then((r) => sortCategories(r.categories)),
  );
  const [newLabel, setNewLabel] = useState("");
  const [newIcon, setNewIcon] = useState("");
  const [editing, setEditing] = useState<Category | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editIcon, setEditIcon] = useState("");
  const [deleting, setDeleting] = useState<Category | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    const ok = await act(
      () =>
        unwrap(
          api.POST("/api/v1/categories", {
            body: {
              label: newLabel.trim(),
              ...(newIcon.trim() ? { iconKey: newIcon.trim() } : {}),
            },
          }),
        ),
      t("categories.added"),
    );
    if (ok) {
      setNewLabel("");
      setNewIcon("");
      await reload();
    }
  }

  async function move(list: Category[], index: number, delta: -1 | 1) {
    const target = list[index + delta];
    if (!target) return;
    const ok = await act(() =>
      unwrap(
        api.POST("/api/v1/categories/{id}/move", {
          params: { path: { id: list[index]!.id } },
          body: delta < 0 ? { beforeId: target.id } : { afterId: target.id },
        }),
      ),
    );
    if (ok) await reload();
  }

  return (
    <>
      <h1>{t("categories.title")}</h1>
      <p className="lead">{t("categories.lead")}</p>
      <Loaded state={state} reload={() => void reload()}>
        {(list) => (
          <>
            {list.length === 0 ? (
              <p className="muted">{t("categories.empty")}</p>
            ) : (
              <ol className="card-list">
                {list.map((c, i) => (
                  <li key={c.id} className="card">
                    <div>
                      <strong>{c.name}</strong>{" "}
                      <StatusBadge tone="muted">
                        {c.catalogKey
                          ? t("categories.builtIn")
                          : t("categories.custom")}
                      </StatusBadge>{" "}
                      {c.hidden ? (
                        <StatusBadge tone="warn">
                          {t("categories.hidden")}
                        </StatusBadge>
                      ) : null}
                      <div className="muted">
                        {t("categories.icon")}: {c.iconKey}
                      </div>
                    </div>
                    <div className="actions">
                      <Button
                        variant="ghost"
                        disabled={i === 0}
                        aria-label={t("categories.moveUp", { name: c.name })}
                        onClick={() => void move(list, i, -1)}
                      >
                        ↑
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={i === list.length - 1}
                        aria-label={t("categories.moveDown", { name: c.name })}
                        onClick={() => void move(list, i, 1)}
                      >
                        ↓
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setEditing(c);
                          setEditLabel(c.label ?? "");
                          setEditIcon(c.iconKey);
                        }}
                      >
                        {t("categories.rename")}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={async () => {
                          const ok = await act(
                            () =>
                              unwrap(
                                api.PATCH("/api/v1/categories/{id}", {
                                  params: { path: { id: c.id } },
                                  body: { hidden: !c.hidden },
                                }),
                              ),
                            t("categories.updated"),
                          );
                          if (ok) await reload();
                        }}
                      >
                        {c.hidden ? t("categories.show") : t("categories.hide")}
                      </Button>
                      {!c.catalogKey ? (
                        <Button variant="danger" onClick={() => setDeleting(c)}>
                          {t("app.delete")}
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </Loaded>

      <h2>{t("categories.newTitle")}</h2>
      <form className="card form-grid" onSubmit={add}>
        <TextField
          label={t("categories.newLabel")}
          value={newLabel}
          maxLength={60}
          required
          onChange={(e) => setNewLabel(e.target.value)}
        />
        <TextField
          label={t("categories.newIcon")}
          value={newIcon}
          pattern="[a-z0-9][a-z0-9\-]{0,63}"
          onChange={(e) => setNewIcon(e.target.value)}
        />
        <div>
          <Button type="submit">{t("categories.add")}</Button>
        </div>
      </form>

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={t("categories.editTitle", { name: editing?.name ?? "" })}
        closeLabel={t("app.close")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              {t("app.cancel")}
            </Button>
            <Button
              onClick={async () => {
                const c = editing!;
                const ok = await act(
                  () =>
                    unwrap(
                      api.PATCH("/api/v1/categories/{id}", {
                        params: { path: { id: c.id } },
                        body: {
                          label:
                            editLabel.trim() === "" ? null : editLabel.trim(),
                          iconKey: editIcon.trim() || c.iconKey,
                        },
                      }),
                    ),
                  t("categories.updated"),
                );
                if (ok) {
                  setEditing(null);
                  await reload();
                }
              }}
            >
              {t("app.save")}
            </Button>
          </>
        }
      >
        <TextField
          label={t("categories.name")}
          hint={editing?.catalogKey ? t("categories.resetName") : undefined}
          value={editLabel}
          maxLength={60}
          onChange={(e) => setEditLabel(e.target.value)}
        />
        <TextField
          label={t("categories.icon")}
          value={editIcon}
          onChange={(e) => setEditIcon(e.target.value)}
        />
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        title={t("categories.confirmDelete", { name: deleting?.name ?? "" })}
        text={t("categories.confirmDeleteText")}
        confirmLabel={t("app.delete")}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          const c = deleting!;
          let count = 0;
          const ok = await act(async () => {
            const r = await unwrap(
              api.DELETE("/api/v1/categories/{id}", {
                params: { path: { id: c.id } },
              }),
            );
            count = r.reassignedItems;
          });
          setDeleting(null);
          if (ok) {
            await act(
              async () => undefined,
              t("categories.deleted", { count }),
            );
            await reload();
          }
        }}
      />
    </>
  );
}
