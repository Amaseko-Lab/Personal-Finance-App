/**
 * AppShell — the structural frame of the application.
 *
 * Layout (Direction A):
 *   ≥1024px: persistent slim left rail + content column. The rail carries
 *   nav; the content column is telemetry rail (signature) → page header →
 *   page content. Flat regions separated by hairlines — no card grid.
 *   <1024px: compact top header + bottom tab bar (≤5 items, icon + label).
 *   <768px (phone): the bar is `MOBILE_NAV` (Home, Activity, a raised Add,
 *   Ask, More); More opens a bottom sheet and replaces the header's More.
 *
 * Keyboard/a11y: skip link, `<nav>` landmarks with labels, current location
 * marked with aria-current="page" (set by NavLink on the active link only)
 * AND a positional indicator (left hairline + tint — never color alone).
 *
 * Focus contract (repository Stage 16): when the pathname changes after the
 * first render, focus moves to the error heading when present, otherwise to
 * `main#main-content`, so users start at the new page rather than a stale nav link.
 * Query-string-only changes (filters, `?month=`) and the initial load never
 * move focus. At compact widths a focused control is never left hidden under
 * the sticky header or the fixed tab bar (WCAG 2.4.11): `scroll-padding` in
 * AppShell.css covers engines that honour it on focus, and a `focusin`
 * correction covers those that do not.
 */

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Menu } from 'lucide-react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { MOBILE_MORE_NAV, MOBILE_NAV, PRIMARY_NAV, SECONDARY_NAV } from './nav';
import { useIsPhone } from './useIsPhone';
import { TelemetryRail, placeholderReadings, type TelemetryReading } from './TelemetryRail';
import { useOverviewOptional } from '../overview/OverviewProvider';
import { useStoreState } from '../store/StoreProvider';
import { PwaStatus } from '../pwa/PwaStatus';
import { SyncStatusBanner } from '../sync/SyncStatusBanner';
import { DateText } from '../format/DateText';
import { Drawer, ToastProvider } from '../../components/ui';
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
            <Icon size={mobile ? 18 : 22} aria-hidden={true} />
            <span className="meridian-nav__label">{label}</span>
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

/** Router state the Add button sends: Transactions opens add-by-typing on it. */
export const ADD_TRANSACTION_STATE = { addTransaction: true } as const;

/** The phone bottom bar (`MOBILE_NAV`): links, the raised Add and the More sheet. */
function PhoneTabs(): ReactElement {
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => { setMoreOpen(false); }, [location.pathname]);
  const moreActive = MOBILE_MORE_NAV.some((item) => location.pathname.startsWith(item.path));
  return (
    <>
    <ul className="meridian-nav__list meridian-nav__list--mobile">
      {MOBILE_NAV.map(({ id, label, path, Icon, action }) => (
        <li key={id}>
          {action === 'add' ? (
            <button type="button" className="meridian-nav__link meridian-nav__add"
              onClick={() => void navigate(path, { state: ADD_TRANSACTION_STATE })}>
              <span className="meridian-nav__add-icon"><Icon size={24} aria-hidden={true} /></span>
              <span className="meridian-nav__label">{label}</span>
            </button>
          ) : action === 'more' ? (
            <button type="button" aria-haspopup="dialog" aria-expanded={moreOpen}
              className={`meridian-nav__link${moreActive ? ' meridian-nav__link--active' : ''}`}
              onClick={() => setMoreOpen(true)}>
              <Icon size={18} aria-hidden={true} />
              <span className="meridian-nav__label">{label}</span>
            </button>
          ) : (
            <NavLink to={path} end={path === '/'}
              className={({ isActive }) => `meridian-nav__link${isActive ? ' meridian-nav__link--active' : ''}`}>
              <Icon size={18} aria-hidden={true} />
              <span className="meridian-nav__label">{label}</span>
            </NavLink>
          )}
        </li>
      ))}
    </ul>
      <Drawer open={moreOpen} onOpenChange={setMoreOpen} title="More">
        <nav aria-label="More destinations">
          <ul className="meridian-nav__list">
            {MOBILE_MORE_NAV.map(({ id, label, path, Icon }) => (
              <li key={id}>
                {/* Closing in the same render drops the sheet's focus trap before the route-change focus runs. */}
                <NavLink to={path} onClick={() => setMoreOpen(false)}
                  className={({ isActive }) => `meridian-nav__link${isActive ? ' meridian-nav__link--active' : ''}`}>
                  <Icon size={20} aria-hidden={true} />
                  <span className="meridian-nav__label">{label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </Drawer>
    </>
  );
}

/** The Meridian mark: the brand-pack meridian glyph on an accent tile. */
function BrandMark(): ReactElement {
  return (
    <svg className="meridian-sidebar__mark" width="36" height="36" viewBox="0 0 1024 1024" aria-hidden="true">
      <rect width="1024" height="1024" rx="225" fill="var(--c-accent)" />
      <g fill="var(--c-on-accent)">
        <path d="M 445 126 C 282 155 170 313 170 512 C 170 711 282 869 445 898 C 347 782 302 649 302 512 C 302 375 347 242 445 126 Z" />
        <path d="M 579 126 C 742 155 854 313 854 512 C 854 711 742 869 579 898 C 677 782 722 649 722 512 C 722 375 677 242 579 126 Z" />
        <path d="M 512 123 C 460 123 403 309 403 512 C 403 715 460 901 512 901 C 564 901 621 715 621 512 C 621 309 564 123 512 123 Z" />
      </g>
    </svg>
  );
}

/**
 * Mobile "More" menu (roadmap Stage 19): the bottom bar holds the five
 * primary sections, so the secondary destinations (Reports, Investments,
 * Assistant, Settings) live behind a disclosure in the compact header. It
 * closes on navigation and on Escape, returning focus to the button.
 */
function MobileMore(): ReactElement {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => { setOpen(false); }, [location.pathname]);
  const secondaryActive = SECONDARY_NAV.some((item) => location.pathname.startsWith(item.path));
  return (
    <div
      className="meridian-more"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className={`meridian-more__button${secondaryActive ? ' meridian-more__button--active' : ''}`}
        aria-expanded={open}
        aria-controls="meridian-more-menu"
        onClick={() => setOpen((value) => !value)}
      >
        <Menu size={16} aria-hidden={true} />
        More
      </button>
      {open && (
        <nav id="meridian-more-menu" className="meridian-more__menu" aria-label="More destinations">
          <ul className="meridian-nav__list">
            {SECONDARY_NAV.map(({ id, label, path, Icon }) => (
              <li key={id}>
                <NavLink
                  to={path}
                  className={({ isActive }) => `meridian-nav__link${isActive ? ' meridian-nav__link--active' : ''}`}
                >
                  <Icon size={15} aria-hidden={true} />
                  <span className="meridian-nav__label">{label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

/**
 * The telemetry rail, wired to the ONE Overview model shared by the whole app.
 *
 * It never issues a second query: it reads the {@link OverviewProvider} context
 * via `useOverviewOptional`, so the rail and the Overview page always agree.
 * Without a model it shows em dashes — while the Store is booting, and when it
 * failed to open or is open in another tab — never a fabricated $0.00.
 */
function ShellTelemetry(): ReactElement {
  const overview = useOverviewOptional();
  const storeState = useStoreState();

  if (overview === null || overview.model === null) {
    const unavailable = overview === null || storeState.status === 'error' || overview.error !== null;
    const note = unavailable ? 'Figures unavailable' : 'Loading…';
    return <TelemetryRail readings={placeholderReadings()} note={note} />;
  }

  const model = overview.model;
  // Net worth stays neutral even when negative (design round 3 colour rules); its sign carries the meaning.
  const readings: TelemetryReading[] = [
    { id: 'net-worth', label: 'Net worth', value: model.netWorth },
    { id: 'budget-remaining', label: 'Left to spend', value: model.budgetPulse.remaining, tone: model.budgetPulse.remaining.isNegative() ? 'negative' : 'neutral' },
    { id: 'month-flow', label: 'Cash flow', value: model.monthFlow.ordinaryNet, tone: model.monthFlow.ordinaryNet.isNegative() ? 'negative' : model.monthFlow.ordinaryNet.isPositive() ? 'positive' : 'neutral' },
  ];
  return (
    <TelemetryRail
      readings={readings}
      note={<>Budget and cash flow for <DateText value={String(model.month)} format="shortMonth" /></>}
    />
  );
}

export function AppShell({ children, hideTelemetry = false }: AppShellProps): ReactElement {
  // Local UI state only (navigation density) — no global state store yet.
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();
  const renderedPath = useRef(location.pathname);
  const headerRef = useRef<HTMLElement>(null);
  const tabbarRef = useRef<HTMLElement>(null);
  const phone = useIsPhone();

  // Route change → focus the error heading when present, otherwise the main region.
  useEffect(() => {
    if (renderedPath.current === location.pathname) return;
    renderedPath.current = location.pathname;
    const main = document.getElementById('main-content');
    (main?.querySelector<HTMLElement>('[data-error-heading]') ?? main)?.focus();
  }, [location.pathname]);

  // A focused control must never sit under the compact chrome. After the
  // engine's own focus scroll, a control that fits the free area yet is still
  // covered is re-aligned with scrollIntoView, which honours scroll-padding.
  // A no-op on desktop, where the header and tab bar are not displayed.
  useEffect(() => {
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest('.meridian-tabbar, .meridian-mobile-header, .meridian-skip-link, dialog') !== null) return;
      requestAnimationFrame(() => {
        if (document.activeElement !== target) return;
        // The phone bar's raised Add disc rises above the bar's own box.
        const raised = tabbarRef.current?.querySelector('.meridian-nav__add-icon')?.getBoundingClientRect();
        const box = tabbarRef.current?.getBoundingClientRect();
        const bar = box === undefined ? undefined : { top: Math.min(box.top, raised?.top ?? box.top), height: box.height };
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
          <BrandMark />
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
        {/* Settings is pinned to the bottom of the same list (CSS), so the list stays one landmark. */}
        <div className="meridian-sidebar__footer">
          <nav aria-label="Secondary navigation">
            <ul className="meridian-nav__list">
              {SECONDARY_NAV.map(({ id, label, path, Icon }) => (
                <li key={id} className={id === 'settings' ? 'meridian-nav__item--pinned' : undefined}>
                  <NavLink
                    to={path}
                    className={({ isActive }) =>
                      `meridian-nav__link meridian-nav__link--secondary${
                        isActive ? ' meridian-nav__link--active' : ''
                      }`
                    }
                  >
                    <Icon size={22} aria-hidden={true} />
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
          <BrandMark />
          <span className="meridian-mobile-header__name">Meridian</span>
          {!phone && <MobileMore />}
        </header>

        <PwaStatus />

        {!hideTelemetry && <ShellTelemetry />}

        <SyncStatusBanner />

        <main id="main-content" className="meridian-content" tabIndex={-1} key={location.pathname}>
          {/* Per page: a route change drops any toast (and its pending Undo). */}
          <ToastProvider>{children}</ToastProvider>
        </main>

        {/* Mobile bottom tab bar (≤5 items, icon + label) */}
        <nav ref={tabbarRef} className="meridian-tabbar" aria-label="Primary navigation">
          {phone ? <PhoneTabs /> : <NavList mobile={true} />}
        </nav>
      </div>
    </div>
  );
}

/**
 * The one page header every page renders first: the page's only `h1` (its
 * accessible name, which route focus and the browser tests rely on), an
 * optional metadata line, an optional one-paragraph description and an
 * optional actions slot (month navigation, the page's primary action).
 */
export function PageHeader({
  title,
  context,
  description,
  actions,
}: {
  readonly title: string;
  /** Short metadata line (faint, tabular), e.g. what a figure covers. */
  readonly context?: ReactNode;
  /** One short paragraph saying what the page is for. */
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
}): ReactElement {
  return (
    <div className="meridian-page-header">
      <div className="meridian-page-header__text">
        <h1 className="meridian-page-header__title">{title}</h1>
        {context !== undefined && <p className="meridian-page-header__context">{context}</p>}
        {description !== undefined && <p className="meridian-page-header__description">{description}</p>}
      </div>
      {actions !== undefined && <div className="meridian-page-header__actions">{actions}</div>}
    </div>
  );
}
