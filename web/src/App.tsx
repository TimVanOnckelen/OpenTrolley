import { AppShell, Icon, ToastProvider, type NavItem } from "@opentrolley/ui";
import {
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router";

import { ActivityPage } from "./activity/ActivityPage.js";
import { AuthProvider, RequireSession } from "./auth/AuthProvider.js";
import { useI18n } from "./i18n/index.js";
import { InvitePage, LoginPage, RecoverPage, SetupPage } from "./auth-pages.js";
import { ListDetailPage } from "./list/ListDetailPage.js";
import { ListsPage } from "./lists/ListsPage.js";
import { NotFoundPage, SettingsPage } from "./pages.js";
import { ShoppingModePage } from "./shop/ShoppingModePage.js";
import { SyncStatusBar } from "./sync/SyncStatus.js";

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
      id: "activity",
      label: t("nav.activity"),
      href: "/activity",
      icon: <Icon name="pulse" />,
      current: pathname.startsWith("/activity"),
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
      <SyncStatusBar />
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
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Navigate to="/lists" replace />} />
          <Route path="/setup" element={<SetupPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/invite/:token" element={<InvitePage />} />
          <Route path="/recover/:token" element={<RecoverPage />} />
          <Route element={<RequireSession />}>
            <Route path="/lists/:id/shop" element={<ShoppingModePage />} />
            <Route element={<ShellLayout />}>
              <Route path="/lists" element={<ListsPage />} />
              <Route path="/lists/:id" element={<ListDetailPage />} />
              <Route path="/lists/:id/activity" element={<ActivityPage />} />
              <Route path="/activity" element={<ActivityPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </ToastProvider>
  );
}
