import {
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorState,
  Icon,
  Skeleton,
  Spinner,
  TextField,
  useTheme,
  useToast,
  type ThemePreference,
} from "@opentrolley/ui";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";

import { LOCALES, useI18n, type Locale } from "./i18n/index.js";

export function SetupPage() {
  const { t } = useI18n();
  const toast = useToast();
  return (
    <AuthCard title={t("setup.title")} intro={t("setup.intro")}>
      <form
        className="stack"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          toast.show({ message: t("setup.submit"), tone: "info" });
        }}
      >
        <TextField
          label={t("setup.name")}
          name="name"
          autoComplete="name"
          required
        />
        <TextField label={t("setup.household")} name="household" required />
        <TextField
          label={t("login.email")}
          name="email"
          type="email"
          autoComplete="email"
          required
        />
        <TextField
          label={t("login.password")}
          name="password"
          type="password"
          autoComplete="new-password"
          required
        />
        <Button type="submit">{t("setup.submit")}</Button>
      </form>
    </AuthCard>
  );
}

export function LoginPage() {
  const { t } = useI18n();
  return (
    <AuthCard title={t("login.title")} intro={t("login.intro")}>
      <form className="stack" onSubmit={(e: FormEvent) => e.preventDefault()}>
        <TextField
          label={t("login.email")}
          name="email"
          type="email"
          autoComplete="email"
          required
        />
        <TextField
          label={t("login.password")}
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        <Button type="submit">{t("login.submit")}</Button>
      </form>
    </AuthCard>
  );
}

function AuthCard({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <main className="auth">
      <div className="auth__card">
        <p className="auth__brand">
          <Icon name="cart" /> {t("app.name")}
        </p>
        <h1>{title}</h1>
        <p>{intro}</p>
        {children}
      </div>
    </main>
  );
}

type DemoState = "ready" | "loading" | "empty" | "error";
const DEMO_STATES: DemoState[] = ["ready", "loading", "empty", "error"];

export function ListsPage() {
  const { t } = useI18n();
  const [state, setState] = useState<DemoState>("ready");

  return (
    <>
      <h1>{t("lists.title")}</h1>
      <div role="group" aria-label={t("lists.demoState")} className="segmented">
        {DEMO_STATES.map((s) => (
          <Button
            key={s}
            variant={state === s ? "primary" : "secondary"}
            aria-pressed={state === s}
            onClick={() => setState(s)}
          >
            {t(`lists.state.${s}`)}
          </Button>
        ))}
      </div>
      <div
        className="section"
        aria-live="polite"
        aria-busy={state === "loading"}
      >
        {state === "loading" ? (
          <div className="stack">
            <Spinner label={t("lists.loadingLists")} />
            <Skeleton height="4rem" />
            <Skeleton height="4rem" />
            <Skeleton height="4rem" />
          </div>
        ) : null}
        {state === "empty" ? (
          <EmptyState
            icon={<Icon name="list" size={40} />}
            title={t("lists.emptyTitle")}
            description={t("lists.emptyText")}
            action={
              <Button startIcon={<Icon name="plus" size={20} />}>
                {t("lists.create")}
              </Button>
            }
          />
        ) : null}
        {state === "error" ? (
          <ErrorState
            icon={<Icon name="alert" size={40} />}
            title={t("lists.errorTitle")}
            description={t("lists.errorText")}
            action={
              <Button variant="secondary" onClick={() => setState("loading")}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : null}
        {state === "ready" ? (
          <ul className="cards">
            {[
              { id: "weekly", name: "Weekly groceries", count: 12 },
              { id: "bbq", name: "Barbecue", count: 1 },
            ].map((l) => (
              <li key={l.id}>
                <Link className="card" to={`/lists/${l.id}`}>
                  <strong>{l.name}</strong>
                  <span>{t("lists.itemCount", { count: l.count })}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </>
  );
}

export function ListDetailPage() {
  const { id = "" } = useParams();
  const { t } = useI18n();
  const toast = useToast();
  const [renameOpen, setRenameOpen] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const items = ["Apples", "Oat milk", "Pasta"];

  return (
    <>
      <p>
        <Link to="/lists">{t("common.back")}</Link>
      </p>
      <h1>{t("list.title", { id })}</h1>
      <div className="row">
        <Button variant="secondary" onClick={() => setRenameOpen(true)}>
          {t("list.rename")}
        </Button>
        <Button
          startIcon={<Icon name="plus" size={20} />}
          onClick={() =>
            toast.show({ message: t("list.addedToast"), tone: "success" })
          }
        >
          {t("list.add")}
        </Button>
      </div>
      <h2 className="section">{t("list.items")}</h2>
      <ul className="plain">
        {items.map((item) => (
          <li key={item}>
            <Checkbox
              label={item}
              checked={checked[item] ?? false}
              onChange={(e) =>
                setChecked((c) => ({ ...c, [item]: e.target.checked }))
              }
            />
          </li>
        ))}
      </ul>
      <Dialog
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title={t("list.rename")}
        closeLabel={t("common.close")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRenameOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={() => setRenameOpen(false)}>
              {t("common.save")}
            </Button>
          </>
        }
      >
        <TextField label={t("list.renameName")} defaultValue={id} />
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
