import {
  EmptyState,
  Icon,
  useTheme,
  type ThemePreference,
} from "@opentrolley/ui";
import { Link } from "react-router";

import { LOCALES, useI18n, type Locale } from "./i18n/index.js";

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
