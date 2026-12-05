import {
  AppShell,
  Button,
  Icon,
  useTheme,
  type IconName,
  type NavItem,
  type ThemePreference,
} from "@opentrolley/ui";
import {
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router";

import { useI18n, type Locale, type MessageKey } from "./i18n.js";
import { CategoriesPage } from "./pages/CategoriesPage.js";
import { InvitesPage } from "./pages/InvitesPage.js";
import { MembersPage } from "./pages/MembersPage.js";
import { RecoveryPage } from "./pages/RecoveryPage.js";
import { SettingsPage } from "./pages/SettingsPage.js";
import { StatusPage } from "./pages/StatusPage.js";
import { SessionGate } from "./session.js";

const SECTIONS: { id: string; label: MessageKey; icon: IconName }[] = [
  { id: "members", label: "nav.members", icon: "users" },
  { id: "invites", label: "nav.invites", icon: "mail" },
  { id: "recovery", label: "nav.recovery", icon: "check" },
  { id: "categories", label: "nav.categories", icon: "tag" },
  { id: "settings", label: "nav.settings", icon: "settings" },
  { id: "status", label: "nav.status", icon: "pulse" },
];

const THEME_NEXT: Record<ThemePreference, ThemePreference> = {
  system: "light",
  light: "dark",
  dark: "system",
};

function ThemeToggle() {
  const { t } = useI18n();
  const { preference, setPreference } = useTheme();
  return (
    <Button
      variant="secondary"
      onClick={() => setPreference(THEME_NEXT[preference])}
      aria-label={t("app.themeHint", { mode: preference })}
    >
      {t("app.theme", { mode: preference })}
    </Button>
  );
}

function LocaleToggle() {
  const { t, locale, setLocale } = useI18n();
  const next: Locale = locale === "en" ? "nl" : "en";
  return (
    <Button
      variant="ghost"
      lang={next}
      aria-label={`${t("app.language")}: ${next.toUpperCase()}`}
      onClick={() => setLocale(next)}
    >
      {next.toUpperCase()}
    </Button>
  );
}

function AdminLayout() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const navItems: NavItem[] = SECTIONS.map((s) => ({
    id: s.id,
    label: t(s.label),
    href: `/${s.id}`,
    icon: <Icon name={s.icon} />,
    current: pathname.startsWith(`/${s.id}`),
  }));
  return (
    <AppShell
      brand={
        <>
          <Icon name="cart" /> {t("app.title")}
        </>
      }
      navLabel={t("app.nav")}
      skipLabel={t("app.skip")}
      navItems={navItems}
      actions={
        <>
          <LocaleToggle />
          <ThemeToggle />
        </>
      }
      renderLink={({ item, className, children, ...rest }) => (
        <Link to={item.href} className={className} {...rest}>
          {children}
        </Link>
      )}
    >
      <Outlet />
    </AppShell>
  );
}

export function AdminApp({
  redirect,
}: {
  /** Test seam: replaces the redirect to the main app's /login. */
  redirect?: (path: string) => void;
}) {
  return (
    <SessionGate {...(redirect ? { redirect } : {})}>
      <Routes>
        <Route element={<AdminLayout />}>
          <Route index element={<Navigate to="/members" replace />} />
          <Route path="members" element={<MembersPage />} />
          <Route path="invites" element={<InvitesPage />} />
          <Route path="recovery" element={<RecoveryPage />} />
          <Route path="categories" element={<CategoriesPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="status" element={<StatusPage />} />
          <Route path="*" element={<Navigate to="/members" replace />} />
        </Route>
      </Routes>
    </SessionGate>
  );
}
