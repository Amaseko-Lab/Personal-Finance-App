/**
 * AppShell — the structural frame of the application.
 *
 * Layout (Direction A):
 *   ≥1024px: persistent slim left rail + content column. The rail carries
 *   nav; the content column is telemetry rail (signature) → page header →
 *   page content. Flat regions separated by hairlines — no card grid.
 *   <1024px: compact top header + bottom tab bar (≤5 items, icon + label).
 *
 * Keyboard/a11y: skip link, `<nav>` landmarks with labels, current location
 * marked with aria-current="page" AND a positional indicator (left hairline +
 * tint — never color alone).
 *
 * `aria-current` contract (Stage 16): `NavLink` applies `aria-current="page"`
 * only to the link whose route matches the current pathname — never to
 * inactive links, and query strings never change the match. The class-based
 * visual state is derived from the same `isActive`, so they always agree.
 *
 * Focus contract: when the pathname changes after the first render, focus
 * moves to `main#main-content` (UX_RULES §1). Query-string-only changes
 * (filters, `?month=`) and the initial load never move focus.
 */

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import { PRIMARY_NAV, SECONDARY_NAV } from './nav';
import { TelemetryRail, placeholderReadings, type TelemetryReading } from './TelemetryRail';
import { useOverviewOptional } from '../overview/OverviewProvider';
import { PwaStatus } from '../pwa/PwaStatus';
import './AppShell.css';

export interface AppShellProps {
  readonly children: ReactNode;
  /** Hide the telemetry rail (e.g. on the design-system preview). */
  readonly hideTelemetry?: boolean;
}

function NavList({ mobile = false }: { readonly mobile?: boolean }): ReactElement {
  return (
    <ul className={mobile ? 'meridian-nav__list meridian-nav__list--mobile' : 'meridian-nav__list'}>
      {PRIMARY_NAV.map(({ id, label, path, Icon }) => (
        <li key={id}>
          <NavLink
            to={path}
            end={path === '/'}
            className={({ isActive }) =>
              `meridian-nav__link${isActive ? ' meridian-nav__link--active' : ''}`
            }
          >
            <Icon size={15} aria-hidden={true} />
            <span className="meridian-nav__label">{label}</span>
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

/**
 * The telemetry rail, wired to the ONE Overview model shared by the whole app.
 *
 * It never issues a second query: it reads the {@link OverviewProvider} context
 * via `useOverviewOptional`, so the rail and the Overview page always agree. It
 * degrades to clearly-labelled placeholders while the Store is still booting.
 */
function ShellTelemetry(): ReactElement {
  const overview = useOverviewOptional();

  if (overview === null || overview.model === null) {
    const note = overview !== null ? 'loading the live overview…' : 'overview unavailable';
    return <TelemetryRail readings={placeholderReadings()} note={note} />;
  }

  const model = overview.model;
  const readings: TelemetryReading[] = [
    { id: 'net-worth', label: 'Net worth', value: model.netWorth, tone: model.netWorth.isNegative() ? 'negative' : 'positive' },
    { id: 'budget-remaining', label: 'Budget remaining', value: model.budgetPulse.remaining, tone: model.budgetPulse.remaining.isNegative() ? 'negative' : 'neutral' },
    { id: 'month-flow', label: 'Month cash flow', value: model.monthFlow.ordinaryNet, tone: model.monthFlow.ordinaryNet.isNegative() ? 'negative' : model.monthFlow.ordinaryNet.isPositive() ? 'positive' : 'neutral' },
  ];
  return <TelemetryRail readings={readings} note={`as of ${model.asOfDate} · ${overview.selected}`} />;
}

export function AppShell({ children, hideTelemetry = false }: AppShellProps): ReactElement {
  // Local UI state only (navigation density) — no global state store yet.
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();
  const renderedPath = useRef(location.pathname);
  const headerRef = useRef<HTMLElement>(null);
  const tabbarRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (renderedPath.current === location.pathname) return;
    renderedPath.current = location.pathname;
    document.getElementById('main-content')?.focus();
  }, [location.pathname]);

  // Focus is never obscured by the compact header / tab bar (WCAG 2.4.11).
  // `scroll-padding` (AppShell.css) keeps focused controls clear in Chromium
  // and Firefox, but WebKit's focus-initiated scroll ignores it. After the
  // engine's own scroll, a control that fits the free area yet is still
  // covered is re-aligned with scrollIntoView, which every engine honours
  // with the same padding. A no-op on desktop (no fixed chrome).
  useEffect(() => {
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest('.meridian-tabbar, .meridian-mobile-header, .meridian-skip-link, dialog') !== null) return;
      requestAnimationFrame(() => {
        if (document.activeElement !== target) return;
        const bar = tabbarRef.current?.getBoundingClientRect();
        const header = headerRef.current?.getBoundingClientRect();
        if (bar === undefined || header === undefined || bar.height === 0) return;
        const rect = target.getBoundingClientRect();
        if (rect.height > bar.top - header.bottom) return; // e.g. the main region itself
        if (rect.bottom > bar.top || rect.top < header.bottom) target.scrollIntoView({ block: 'nearest' });
      });
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);

  return (
    <div className="meridian-shell" data-collapsed={collapsed || undefined}>
      <a href="#main-content" className="meridian-skip-link">
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="meridian-sidebar" aria-label="Primary">
        <div className="meridian-sidebar__brand">
          <span className="meridian-sidebar__mark" aria-hidden="true" />
          <span className="meridian-sidebar__name">Meridian</span>
          <button
            type="button"
            className="meridian-sidebar__collapse"
            aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? '»' : '«'}
          </button>
        </div>
        <nav aria-label="Primary navigation">
          <NavList />
        </nav>
        <div className="meridian-sidebar__footer">
          <nav aria-label="Secondary navigation">
            <ul className="meridian-nav__list">
              {SECONDARY_NAV.map(({ id, label, path, Icon }) => (
                <li key={id}>
                  <NavLink
                    to={path}
                    className={({ isActive }) =>
                      `meridian-nav__link meridian-nav__link--secondary${
                        isActive ? ' meridian-nav__link--active' : ''
                      }`
                    }
                  >
                    <Icon size={15} aria-hidden={true} />
                    <span className="meridian-nav__label">{label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </aside>

      {/* Content column */}
      <div className="meridian-main">
        {/* Mobile compact header */}
        <header ref={headerRef} className="meridian-mobile-header">
          <span className="meridian-sidebar__mark" aria-hidden="true" />
          <span className="meridian-mobile-header__name">Meridian</span>
        </header>

        <PwaStatus />

        {!hideTelemetry && <ShellTelemetry />}

        {/* Future home of a quiet persistence/durability status entry (§37). */}

        <main id="main-content" className="meridian-content" tabIndex={-1} key={location.pathname}>
          {children}
        </main>

        {/* Mobile bottom tab bar (≤5 items, icon + label) */}
        <nav ref={tabbarRef} className="meridian-tabbar" aria-label="Primary navigation">
          <NavList mobile={true} />
        </nav>
      </div>
    </div>
  );
}

/** Page header: quiet title + optional context + optional actions slot. */
export function PageHeader({
  title,
  context,
  actions,
}: {
  readonly title: string;
  readonly context?: string;
  readonly actions?: ReactNode;
}): ReactElement {
  return (
    <div className="meridian-page-header">
      <div>
        <h1 className="meridian-page-header__title">{title}</h1>
        {context !== undefined && <p className="meridian-page-header__context">{context}</p>}
      </div>
      {actions !== undefined && <div className="meridian-page-header__actions">{actions}</div>}
    </div>
  );
}
