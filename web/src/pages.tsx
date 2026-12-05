import {
  Button,
  EmptyState,
  Icon,
  TextField,
  useTheme,
  useToast,
  type ThemePreference,
} from "@opentrolley/ui";
import type { FormEvent } from "react";
import { Link } from "react-router";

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
