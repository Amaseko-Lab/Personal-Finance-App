/**
 * AppShell — the structural frame of the application.
 *
 * Layout (design round 4):
 *   ≥768px: a sidebar on the page background with a hairline on its right
 *   (icons only through 1023px or when collapsed) + the content column: page
 *   header → page content. A round floating Assistant link sits at the bottom
 *   right of every page except `/assistant`.
 *   <768px (phone): no top chrome (the page title leads, below the top
 *   safe-area inset); the bottom bar is `MOBILE_NAV` (Home, Activity, a flat
 *   Add pill, Ask, More); More opens a bottom sheet.
 *
 * Keyboard/a11y: skip link, `<nav>` landmarks with labels, current location
 * marked with aria-current="page" (set by NavLink on the active link only)
 * AND a raised fill with a heavier weight (never color alone).
 *
 * Focus contract (repository Stage 16): when the pathname changes after the
 * first render, focus moves to the error heading when present, otherwise to
 * `main#main-content`, so users start at the new page rather than a stale nav link.
 * Query-string-only changes (filters, `?month=`) and the initial load never
 * move focus. A focused control is never left hidden under fixed chrome (the
 * phone tab bar, or the floating Assistant button on wider screens; WCAG
 * 2.4.11): `scroll-padding` in AppShell.css covers engines that honour it on
 * focus, and a `focusin` correction covers those that do not.
 */

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { ArrowLeft, ChevronRight, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { ASSISTANT_NAV, MOBILE_MORE_NAV, MOBILE_NAV, PRIMARY_NAV, SECONDARY_NAV } from './nav';
import { useIsPhone } from './useIsPhone';
import { PwaStatus } from '../pwa/PwaStatus';
import { SyncStatusBanner } from '../sync/SyncStatusBanner';
import { Drawer, ToastProvider } from '../../components/ui';
import { formatMoney } from '../../components/ui/MoneyText';
import { useOverviewOptional } from '../overview/OverviewProvider';
import type { OverviewModel } from '../overview/query';
import './AppShell.css';

export interface AppShellProps {
  readonly children: ReactNode;
}

function NavList(): ReactElement {
  return (
    <ul className="meridian-nav__list">
      {PRIMARY_NAV.map(({ id, label, path, Icon }) => (
        <li key={id}>
          <NavLink
            to={path}
            aria-label={label}
            title={label}
            end={path === '/'}
            className={({ isActive }) =>
              `meridian-nav__link${isActive ? ' meridian-nav__link--active' : ''}`
            }
          >
            <Icon size={22} aria-hidden={true} />
            <span className="meridian-nav__label">{label}</span>
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

/** Router state that opens add-by-typing on Transactions (the full form, with transfers and splits). */
export const ADD_TRANSACTION_STATE = { addTransaction: true } as const;

/**
 * The second line of a More row (Meridian phone redesign, More screen): a live figure where the
 * overview has one (the portfolio's value, what is left to spend, goals on track), otherwise a
 * plain description of the page.
 */
export function moreDetail(id: string, model: OverviewModel | null): string {
  switch (id) {
    case 'investments':
      return model?.investments ? `${formatMoney(model.investments.marketValue)} market value` : 'Your holdings and prices';
    case 'budget': {
      const remaining = model?.budgetPulse.remaining;
      if (remaining === undefined) return 'Plan what to spend';
      return remaining.isNegative() ? `${formatMoney(remaining.abs())} over this month` : `${formatMoney(remaining)} left this month`;
    }
    case 'goals': {
      const goals = model?.goalRows;
      if (goals === undefined) return 'Save for what matters';
      if (goals.length === 0) return 'No goals yet';
      const onTrack = goals.filter((goal) => !goal.isOverdue).length;
      return `${onTrack} of ${goals.length} ${goals.length === 1 ? 'goal' : 'goals'} on track`;
    }
    case 'plan': return 'Your monthly money plan';
    case 'reports': return 'Spending, income and trends';
    case 'settings': return 'Accounts, data and sync';
    default: return '';
  }
}

/** The phone bottom bar (`MOBILE_NAV`): links, the flat Add pill and the More sheet. */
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
            <button type="button" className="meridian-nav__link meridian-nav__add" data-nav-add=""
              onClick={() => void navigate(path)}>
              <span className="meridian-nav__add-pill"><Icon size={20} aria-hidden={true} /></span>
              <span className="meridian-nav__label">{label}</span>
            </button>
          ) : action === 'more' ? (
            <button type="button" aria-haspopup="dialog" aria-expanded={moreOpen}
              className={`meridian-nav__link${moreActive ? ' meridian-nav__link--active' : ''}`}
              onClick={() => setMoreOpen(true)}>
              <Icon size={20} aria-hidden={true} />
              <span className="meridian-nav__label">{label}</span>
            </button>
          ) : (
            <NavLink to={path} end={path === '/'}
              className={({ isActive }) => `meridian-nav__link${isActive ? ' meridian-nav__link--active' : ''}`}>
              <Icon size={20} aria-hidden={true} />
              <span className="meridian-nav__label">{label}</span>
            </NavLink>
          )}
        </li>
      ))}
    </ul>
      <Drawer open={moreOpen} onOpenChange={setMoreOpen} title="More">
        <MoreDestinations onNavigate={() => setMoreOpen(false)} />
      </Drawer>
    </>
  );
}

/** Only mounted while the drawer is present, so a closed tab bar never formats balances. */
function MoreDestinations({ onNavigate }: { onNavigate: () => void }): ReactElement {
  const model = useOverviewOptional()?.model ?? null;
  return (
    <nav aria-label="More destinations">
      <ul className="meridian-nav__list">
        {MOBILE_MORE_NAV.map(({ id, label, path, Icon }) => (
          <li key={id}>
            <NavLink to={path} onClick={onNavigate} aria-label={label} aria-describedby={`more-${id}-detail`}
              className={({ isActive }) => `meridian-nav__link meridian-more__row${isActive ? ' meridian-nav__link--active' : ''}`}>
              <span className={`meridian-more__icon meridian-more__icon--${id}`}><Icon size={20} aria-hidden={true} /></span>
              <span className="meridian-more__text">
                <span className="meridian-nav__label">{label}</span>
                <span className="meridian-more__detail" id={`more-${id}-detail`}>{moreDetail(id, model)}</span>
              </span>
              <ChevronRight size={16} aria-hidden="true" />
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The Meridian mark: the brand-pack meridian glyph on an accent tile. */
function BrandMark(): ReactElement {
  return (
    <svg className="meridian-sidebar__mark" width="36" height="24" viewBox="260 360 740 490" aria-hidden="true" focusable="false">
      <path d="M 315 822 L 395 822 Q 415 822 430 805 L 555 640 Q 590 605 625 632 L 668 662 L 602 582 Q 542 528 480 582 L 296 785 Q 285 822 315 822 Z" fill="var(--m-mark)" />
      <path d="M 578 822 L 660 822 Q 680 822 695 805 L 878 568 Q 912 532 938 558 C 930 520 905 490 865 490 C 840 490 818 500 800 518 L 562 790 Q 552 822 578 822 Z" fill="var(--m-mark)" />
      <circle cx="934" cy="429" r="44" fill="var(--m-mint)" />
    </svg>
  );
}

/** Input types that do not open the on-screen keyboard. */
const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file', 'color', 'image', 'hidden']);

function isTextEntry(element: Element | null): boolean {
  if (element instanceof HTMLTextAreaElement) return !element.readOnly;
  if (element instanceof HTMLInputElement) return !element.readOnly && !NON_TEXT_INPUTS.has(element.type);
  return element instanceof HTMLElement && element.isContentEditable;
}

/**
 * True while a text field has focus, which is when a phone's on-screen
 * keyboard is up. The fixed tab bar is hidden meanwhile (see AppShell.css),
 * so it never covers the field or its submit button above the keyboard.
 */
function useTextEntryFocus(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const sync = (): void => setTyping(isTextEntry(document.activeElement));
    // Moving between fields blurs one before focusing the next; read the settled focus.
    const onFocusOut = (): void => { requestAnimationFrame(sync); };
    document.addEventListener('focusin', sync);
    document.addEventListener('focusout', onFocusOut);
    sync();
    return () => {
      document.removeEventListener('focusin', sync);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);
  return typing;
}

export function AppShell({ children }: AppShellProps): ReactElement {
  // Local UI state only (navigation density) — no global state store yet.
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();
  const renderedPath = useRef(location.pathname);
  const tabbarRef = useRef<HTMLElement>(null);
  const fabRef = useRef<HTMLAnchorElement>(null);
  const phone = useIsPhone();
  const typing = useTextEntryFocus();
  // The phone Add screen is full screen with its own Close.
  const capture = phone && location.pathname === '/add';
  // The phone has its Ask tab; the assistant page needs no link to itself.
  const fab = !phone && !location.pathname.startsWith(ASSISTANT_NAV.path);

  // Route change → focus the error heading when present, otherwise the main region.
  useEffect(() => {
    if (renderedPath.current === location.pathname) return;
    renderedPath.current = location.pathname;
    const main = document.getElementById('main-content');
    (main?.querySelector<HTMLElement>('[data-error-heading]') ?? main)?.focus();
  }, [location.pathname]);

  // A focused control must never sit under fixed chrome: the phone tab bar,
  // or the floating Assistant button on wider screens. After the engine's own
  // focus scroll, a control that fits the free area yet is still covered is
  // re-aligned with scrollIntoView, which honours scroll-padding.
  useEffect(() => {
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest('.meridian-tabbar, .meridian-assistant-fab, .meridian-skip-link, dialog') !== null) return;
      requestAnimationFrame(() => {
        if (document.activeElement !== target) return;
        const bar = tabbarRef.current?.getBoundingClientRect();
        const chrome = bar ?? fabRef.current?.getBoundingClientRect();
        if (chrome === undefined || chrome.height === 0) return;
        const rect = target.getBoundingClientRect();
        if (rect.height > chrome.top) return; // e.g. the main region itself
        // The round button covers only its own corner; a control beside it is clear.
        if (bar === undefined && (rect.right <= chrome.left || rect.left >= chrome.right)) return;
        if (rect.bottom > chrome.top || rect.top < 0) target.scrollIntoView({ block: 'nearest' });
      });
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);

  return (
    <div className="meridian-shell" data-collapsed={collapsed || undefined} data-capture={capture || undefined} data-fab={fab || undefined} data-typing={(phone && typing) || undefined}>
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
            {collapsed ? <PanelLeftOpen size={20} aria-hidden={true} /> : <PanelLeftClose size={20} aria-hidden={true} />}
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
                    aria-label={label}
                    title={label}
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
        <PwaStatus />

        <SyncStatusBanner />

        <main id="main-content" className="meridian-content" tabIndex={-1} key={location.pathname}>
          {/* Per page: a route change drops any toast (and its pending Undo). */}
          <ToastProvider>{children}</ToastProvider>
        </main>

        {/* The assistant on the web: after main, so it is last in the tab order. */}
        {fab && <Link ref={fabRef} to={ASSISTANT_NAV.path} className="meridian-assistant-fab" aria-label={ASSISTANT_NAV.label} title={ASSISTANT_NAV.label}>
          <ASSISTANT_NAV.Icon size={24} aria-hidden={true} />
        </Link>}

        {/* Mobile bottom tab bar (≤5 items, icon + label) */}
        {phone && !capture && <nav ref={tabbarRef} className="meridian-tabbar" aria-label="Primary navigation">
          <PhoneTabs />
        </nav>}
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
  homeLink = false,
  context,
  description,
  actions,
}: {
  readonly title: string;
  /** Phone detail screens have a centred title and a stable way back to Home. */
  readonly homeLink?: boolean;
  /** Short metadata line (faint, tabular), e.g. what a figure covers. */
  readonly context?: ReactNode;
  /** One short paragraph saying what the page is for. */
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
}): ReactElement {
  return (
    <div className={homeLink ? 'meridian-page-header meridian-page-header--detail' : 'meridian-page-header'}>
      {homeLink && <Link className="meridian-page-header__back m-press" to="/" aria-label="Back to Home">
        <ArrowLeft size={20} aria-hidden="true" />
      </Link>}
      <div className="meridian-page-header__text">
        <h1 className="meridian-page-header__title">{title}</h1>
        {context !== undefined && <p className="meridian-page-header__context">{context}</p>}
        {description !== undefined && <p className="meridian-page-header__description">{description}</p>}
      </div>
      {actions !== undefined && <div className="meridian-page-header__actions">{actions}</div>}
    </div>
  );
}
