import { AppShell, Icon, ToastProvider, type NavItem } from "@opentrolley/ui";
import {
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router";

import { useI18n } from "./i18n/index.js";
import { InvitePage, LoginPage, RecoverPage, SetupPage } from "./auth-pages.js";
import {
  ListDetailPage,
  ListsPage,
  NotFoundPage,
  SettingsPage,
} from "./pages.js";

function ShellLayout() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const navItems: NavItem[] = [
    {
      id: "lists",
      label: t("nav.lists"),
      href: "/lists",
      icon: <Icon name="list" />,
      current: pathname.startsWith("/lists"),
    },
    {
      id: "settings",
      label: t("nav.settings"),
      href: "/settings",
      icon: <Icon name="settings" />,
      current: pathname.startsWith("/settings"),
    },
  ];
  return (
    <AppShell
      brand={
        <>
          <Icon name="cart" /> {t("app.name")}
        </>
      }
      navItems={navItems}
      navLabel={t("nav.main")}
      skipLabel={t("app.skipToContent")}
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

export function App() {
  const { t } = useI18n();
  return (
    <ToastProvider
      dismissLabel={t("common.dismiss")}
      regionLabel={t("common.notifications")}
    >
      <Routes>
        <Route path="/" element={<Navigate to="/lists" replace />} />
        <Route path="/setup" element={<SetupPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/invite/:token" element={<InvitePage />} />
        <Route path="/recover/:token" element={<RecoverPage />} />
        <Route element={<ShellLayout />}>
          <Route path="/lists" element={<ListsPage />} />
          <Route path="/lists/:id" element={<ListDetailPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </ToastProvider>
  );
}
