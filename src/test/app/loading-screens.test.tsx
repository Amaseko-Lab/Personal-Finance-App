// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { RouteLoading, StoreGate } from '../../app/App';
import { StoreProvider } from '../../app/store/StoreProvider';
import type { Store } from '../../store';
import { ASSISTANT_NAV, PRIMARY_NAV, SECONDARY_NAV } from '../../app/shell/nav';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** The page title the loading screen draws, if any, and whether it is hidden from assistive technology. */
function drawnTitle(): { text: string | null; hidden: string | null } | null {
  const el = document.querySelector('.meridian-store-state__page-title');
  return el === null ? null : { text: el.textContent, hidden: el.getAttribute('aria-hidden') };
}

function at(path: string): void {
  render(<MemoryRouter initialEntries={[path]}><RouteLoading /></MemoryRouter>);
}

describe('route loading fallback', () => {
  // The h1 each page's own PageHeader renders, written out so a nav rename shows up here.
  const pages: ReadonlyArray<readonly [string, string]> = [
    ['/', 'Overview'],
    ['/transactions', 'Transactions'],
    ['/budget', 'Budget'],
    ['/goals', 'Goals'],
    ['/plan', 'Plan'],
    ['/reports', 'Reports'],
    ['/investments', 'Investments'],
    ['/assistant', 'Ask about your money'],
    ['/settings', 'Settings'],
    ['/net-worth', 'Net worth'],
    ['/owed', 'Money owed'],
  ];

  it('covers every nav destination', () => {
    expect([...PRIMARY_NAV, ...SECONDARY_NAV, ASSISTANT_NAV].map((s) => s.path).every((p) => pages.some(([path]) => path === p))).toBe(true);
  });

  it.each(pages)('%s draws its page title, while the only heading says it is loading', (path, title) => {
    at(path);
    expect(drawnTitle()).toEqual({ text: title, hidden: 'true' });
    // The page's real heading must not exist before the page does: tests and screen readers wait on it.
    expect(screen.queryByRole('heading', { name: new RegExp(title) })).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Loading…');
  });

  it('draws no title for an unknown path', () => {
    at('/nowhere');
    expect(drawnTitle()).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Loading…');
  });

  it('is one busy polite region with the page shape', () => {
    at('/budget');
    const region = screen.getByRole('heading', { level: 1 }).parentElement!;
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.querySelectorAll('.meridian-skeleton')).toHaveLength(4);
  });
});

describe('boot loading state', () => {
  // A Store that never opens keeps the gate on its loading screen.
  function bootingAt(path: string): void {
    render(<StoreProvider boot={() => new Promise<Store>(() => {})}><MemoryRouter initialEntries={[path]}>
      <StoreGate><p>page</p></StoreGate>
    </MemoryRouter></StoreProvider>);
  }

  it('draws the page title above a visible "Opening your local database…" heading, then the shape', () => {
    bootingAt('/budget');
    expect(drawnTitle()).toEqual({ text: 'Budget', hidden: 'true' });
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1.textContent).toBe('Opening your local database…');
    expect(h1.className).not.toContain('visually-hidden');
    expect(screen.queryByRole('heading', { name: /Budget/ })).toBeNull();
    expect(document.querySelectorAll('.meridian-skeleton')).toHaveLength(4);
    expect(screen.queryByText('page')).toBeNull();
  });

  it('does not draw "Overview" on the phone home, whose heading is the month', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    bootingAt('/');
    expect(drawnTitle()).toBeNull();
    cleanup();
    bootingAt('/budget');
    expect(drawnTitle()?.text).toBe('Budget');
  });

  it('draws no title when the path has no known one', () => {
    bootingAt('/settings/data');
    expect(drawnTitle()).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Opening your local database…');
  });
});
