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
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { ASSISTANT_NAV, MOBILE_MORE_NAV, MOBILE_NAV, PRIMARY_NAV, SECONDARY_NAV } from './nav';
import { useIsPhone } from './useIsPhone';
import { PwaStatus } from '../pwa/PwaStatus';
import { SyncStatusBanner } from '../sync/SyncStatusBanner';
import { Drawer, ToastProvider } from '../../components/ui';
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
      <Drawer open={moreOpen} onOpenChange={setMoreOpen} title="More" hideTitle={true}>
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
