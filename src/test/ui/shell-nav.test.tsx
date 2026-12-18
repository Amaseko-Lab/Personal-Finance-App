// @vitest-environment jsdom
// Repository Stage 16 — the navigation `aria-current` contract and
// route-change focus.
//
// Contract: exactly the destination whose route matches the current PATHNAME
// carries aria-current="page" (query strings never change the match; `/`
// matches only exactly); inactive links carry no aria-current; routes without a
// navigation entry expose none; the visual active class always agrees.
// Production-build evidence lives in e2e/keyboard.spec.ts.
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { AppShell } from '../../app/shell/AppShell';

afterEach(() => cleanup());

function renderShell(path: string): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell>
        <Routes>
          <Route path="*" element={<p>content</p>} />
        </Routes>
      </AppShell>
    </MemoryRouter>,
  );
}

/** Links of one navigation list, keyed by visible label. */
function currentIn(nav: HTMLElement): { readonly current: string[]; readonly active: string[] } {
  const links = within(nav).getAllByRole('link');
  return {
    current: links.filter((a) => a.getAttribute('aria-current') !== null).map((a) => `${a.textContent}=${a.getAttribute('aria-current')}`),
    active: links.filter((a) => a.classList.contains('meridian-nav__link--active')).map((a) => a.textContent ?? ''),
  };
}

function navs(): { readonly sidebar: HTMLElement; readonly secondary: HTMLElement } {
  const primary = screen.getAllByRole('navigation', { name: 'Primary navigation' });
  return {
    sidebar: primary[0]!,
    secondary: screen.getByRole('navigation', { name: 'Secondary navigation' }),
  };
}

const MATRIX: readonly { readonly path: string; readonly primary: string | null; readonly secondary: string | null }[] = [
  { path: '/', primary: 'Overview', secondary: null },
  { path: '/?month=2026-08', primary: 'Overview', secondary: null },
  { path: '/transactions', primary: 'Transactions', secondary: null },
  { path: '/transactions?accountId=acc-checking&status=cleared&from=2026-08-01', primary: 'Transactions', secondary: null },
  { path: '/budget', primary: 'Budget', secondary: null },
  { path: '/goals?month=2026-08', primary: 'Goals', secondary: null },
  { path: '/plan', primary: 'Plan', secondary: null },
  { path: '/reports?month=2026-08', primary: null, secondary: 'Reports' },
  { path: '/investments', primary: null, secondary: 'Investments' },
  // Design round 4: the assistant left the sidebar for the floating button.
  { path: '/assistant', primary: null, secondary: null },
  { path: '/owed', primary: null, secondary: 'Money owed' },
  { path: '/settings', primary: null, secondary: 'Settings' },
  { path: '/net-worth?month=2026-08', primary: null, secondary: null },
  { path: '/design-system', primary: null, secondary: null },
];

describe('AppShell — aria-current contract', () => {
  for (const { path, primary, secondary } of MATRIX) {
    it(`marks exactly the current destination for ${path}`, () => {
      renderShell(path);
      const { sidebar, secondary: secondaryNav } = navs();
      const expectedPrimary = primary === null ? [] : [`${primary}=page`];
      const expectedSecondary = secondary === null ? [] : [`${secondary}=page`];
      expect(currentIn(sidebar).current).toEqual(expectedPrimary);
      // At web widths the sidebar is the only primary navigation.
      expect(screen.getAllByRole('navigation', { name: 'Primary navigation' })).toHaveLength(1);
      expect(currentIn(secondaryNav).current).toEqual(expectedSecondary);
      // Visual state and accessibility state agree.
      expect(currentIn(sidebar).active).toEqual(primary === null ? [] : [primary]);
      expect(currentIn(secondaryNav).active).toEqual(secondary === null ? [] : [secondary]);
    });
  }
});

describe('AppShell — the floating Assistant link (web widths)', () => {
  it('is one round link named exactly "Assistant", after main in the tab order, on every page but /assistant', () => {
    renderShell('/budget');
    const fab = screen.getByRole('link', { name: 'Assistant' });
    expect(fab.getAttribute('href')).toBe('/assistant');
    expect(fab.className).toBe('meridian-assistant-fab');
    expect(fab.getAttribute('aria-current')).toBeNull();
    // Not inside any navigation landmark, and after the page content.
    expect(fab.closest('nav')).toBeNull();
    const main = screen.getByRole('main');
    expect(main.compareDocumentPosition(fab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('.meridian-shell')?.hasAttribute('data-fab')).toBe(true);
    cleanup();
    renderShell('/assistant');
    expect(screen.queryByRole('link', { name: 'Assistant' })).toBeNull();
    expect(document.querySelector('.meridian-shell')?.hasAttribute('data-fab')).toBe(false);
  });

  it('the sidebar lists Reports, Investments, Money owed and Settings, not the assistant', () => {
    renderShell('/');
    const { secondary } = navs();
    expect(within(secondary).getAllByRole('link').map((a) => a.textContent)).toEqual(['Reports', 'Investments', 'Money owed', 'Settings']);
  });

  it('the collapse button keeps its name and expanded state with an icon instead of a character', async () => {
    const user = userEvent.setup();
    renderShell('/');
    const toggle = screen.getByRole('button', { name: 'Collapse navigation' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toBe('');
    expect(toggle.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    await user.click(toggle);
    expect(toggle.getAttribute('aria-label')).toBe('Expand navigation');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.meridian-shell')?.hasAttribute('data-collapsed')).toBe(true);
  });
});

describe('AppShell — route-change focus', () => {
  it('does not move focus on the initial load', () => {
    renderShell('/transactions');
    expect(document.activeElement).toBe(document.body);
  });

  it('moves focus to the main region when the pathname changes', async () => {
    const user = userEvent.setup();
    renderShell('/');
    const { sidebar } = navs();
    await user.click(within(sidebar).getByRole('link', { name: 'Transactions' }));
    await waitFor(() => expect(document.activeElement?.id).toBe('main-content'));
    expect(within(sidebar).getByRole('link', { name: 'Transactions' }).getAttribute('aria-current')).toBe('page');
    expect(within(sidebar).getByRole('link', { name: 'Overview' }).getAttribute('aria-current')).toBeNull();
  });

  it('keeps focus where it is for a query-string-only change', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/reports?month=2026-08']}>
        <AppShell>
          <Routes>
            <Route path="*" element={<Link to="/reports?month=2026-07">Previous month</Link>} />
          </Routes>
        </AppShell>
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'Previous month' });
    await user.click(link);
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Previous month' }));
  });
});
