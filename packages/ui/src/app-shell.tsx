import type { ReactNode } from "react";

import { cx } from "./cx.js";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  icon?: ReactNode;
  current?: boolean;
}

export interface NavLinkRenderProps {
  item: NavItem;
  className: string;
  children: ReactNode;
  "aria-current"?: "page";
}

export interface AppShellProps {
  /** Product name shown in the header/sidebar. */
  brand: ReactNode;
  navItems: NavItem[];
  navLabel?: string;
  skipLabel?: string;
  /** Extra header content (theme switch, user menu...). */
  actions?: ReactNode;
  /** Plug in a router link; defaults to a plain anchor. */
  renderLink?: (props: NavLinkRenderProps) => ReactNode;
  children: ReactNode;
}

const MAIN_ID = "ot-main";

/**
 * Responsive application shell. One `<nav>` landmark that CSS lays out as a fixed bottom bar
 * on narrow screens (thumb reach) and as a side rail from the `md` breakpoint (768px).
 */
export function AppShell({
  brand,
  navItems,
  navLabel = "Main",
  skipLabel = "Skip to content",
  actions,
  renderLink,
  children,
}: AppShellProps) {
  return (
    <div className="ot-shell">
      <a className="ot-skip-link" href={`#${MAIN_ID}`}>
        {skipLabel}
      </a>
      <header className="ot-shell__header">
        <div className="ot-shell__brand">{brand}</div>
        <div className="ot-shell__actions">{actions}</div>
      </header>
      <nav className="ot-shell__nav" aria-label={navLabel}>
        <ul className="ot-nav-list">
          {navItems.map((item) => {
            const className = cx(
              "ot-nav-link",
              item.current && "ot-nav-link--current",
            );
            const content = (
              <>
                {item.icon ? (
                  <span className="ot-nav-link__icon" aria-hidden="true">
                    {item.icon}
                  </span>
                ) : null}
                <span className="ot-nav-link__label">{item.label}</span>
              </>
            );
            const ariaCurrent = item.current ? ("page" as const) : undefined;
            return (
              <li key={item.id}>
                {renderLink ? (
                  renderLink({
                    item,
                    className,
                    children: content,
                    "aria-current": ariaCurrent,
                  })
                ) : (
                  <a
                    href={item.href}
                    className={className}
                    aria-current={ariaCurrent}
                  >
                    {content}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
      <main id={MAIN_ID} className="ot-shell__main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
