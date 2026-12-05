import {
  AppShell,
  Button,
  EmptyState,
  Icon,
  Skeleton,
  Spinner,
  useTheme,
  type IconName,
  type NavItem,
  type ThemePreference,
} from "@opentrolley/ui";
import { useState } from "react";
import {
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router";

interface Section {
  id: string;
  label: string;
  icon: IconName;
  description: string;
}

// Admin UI is English-only for now; strings are centralized here to ease later localization.
const SECTIONS: Section[] = [
  {
    id: "members",
    label: "Members",
    icon: "users",
    description:
      "Household members, roles and account recovery will be managed here.",
  },
  {
    id: "invites",
    label: "Invites",
    icon: "mail",
    description: "Create, share and revoke invitation links here.",
  },
  {
    id: "categories",
    label: "Categories",
    icon: "tag",
    description:
      "Default shopping categories and their order will be configured here.",
  },
  {
    id: "settings",
    label: "Settings",
    icon: "settings",
    description:
      "Authentication, push, retention and backup settings will live here.",
  },
  {
    id: "status",
    label: "Status",
    icon: "pulse",
    description: "Operational health of the server.",
  },
];

const THEME_NEXT: Record<ThemePreference, ThemePreference> = {
  system: "light",
  light: "dark",
  dark: "system",
};

function ThemeToggle() {
  const { preference, setPreference } = useTheme();
  return (
    <Button
      variant="secondary"
      onClick={() => setPreference(THEME_NEXT[preference])}
      aria-label={`Theme: ${preference}. Activate to change.`}
    >
      Theme: {preference}
    </Button>
  );
}

function AdminLayout() {
  const { pathname } = useLocation();
  const navItems: NavItem[] = SECTIONS.map((s) => ({
    id: s.id,
    label: s.label,
    href: `/${s.id}`,
    icon: <Icon name={s.icon} />,
    current: pathname.startsWith(`/${s.id}`),
  }));
  return (
    <AppShell
      brand={
        <>
          <Icon name="cart" /> OpenTrolley admin
        </>
      }
      navLabel="Admin navigation"
      navItems={navItems}
      actions={<ThemeToggle />}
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

function SectionPage({ section }: { section: Section }) {
  const [loading, setLoading] = useState(false);

  if (section.id === "status") {
    return (
      <>
        <h1>{section.label}</h1>
        <p className="lead">{section.description}</p>
        <div className="row">
          <Button
            variant="secondary"
            loading={loading}
            onClick={() => setLoading((v) => !v)}
          >
            Toggle loading demo
          </Button>
        </div>
        {loading ? (
          <div aria-busy="true">
            <Spinner label="Checking server status" />
            <Skeleton height="4rem" />
          </div>
        ) : (
          <ul className="status-grid">
            <li>
              <strong>API</strong>
              <p>
                <span className="badge">Placeholder</span> Not connected yet
              </p>
            </li>
            <li>
              <strong>Database</strong>
              <p>
                <span className="badge">Placeholder</span> Not connected yet
              </p>
            </li>
          </ul>
        )}
      </>
    );
  }

  return (
    <>
      <h1>{section.label}</h1>
      <EmptyState
        icon={<Icon name={section.icon} size={40} />}
        title={`${section.label} are coming soon`}
        description={section.description}
      />
    </>
  );
}

export function AdminApp() {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index element={<Navigate to="/members" replace />} />
        {SECTIONS.map((s) => (
          <Route key={s.id} path={s.id} element={<SectionPage section={s} />} />
        ))}
        <Route path="*" element={<Navigate to="/members" replace />} />
      </Route>
    </Routes>
  );
}
