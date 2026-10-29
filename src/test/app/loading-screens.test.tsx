// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { RouteLoading, StoreGate } from '../../app/App';
import { StoreProvider } from '../../app/store/StoreProvider';
import type { Store } from '../../store';
import { PRIMARY_NAV, SECONDARY_NAV } from '../../app/shell/nav';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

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
  ];

  it('covers every nav destination', () => {
    expect([...PRIMARY_NAV, ...SECONDARY_NAV].map((s) => s.path).every((p) => pages.some(([path]) => path === p))).toBe(true);
  });

  it.each(pages)('%s shows its page title, with loading said to screen readers', (path, title) => {
    at(path);
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1.textContent).toBe(`${title}, loading…`);
    expect(h1.className).not.toContain('visually-hidden');
  });

  it('shows a plain "Loading…" for an unknown path', () => {
    at('/nowhere');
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

  it('shows the page title, a visible status line, then the shape', () => {
    bootingAt('/budget');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Budget');
    expect(screen.getByText('Opening your local database…').tagName).toBe('P');
    expect(document.querySelectorAll('.meridian-skeleton')).toHaveLength(4);
    expect(screen.queryByText('page')).toBeNull();
  });

  it('does not promise "Overview" on the phone home, whose heading is the month', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    bootingAt('/');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Opening your local database…');
    cleanup();
    bootingAt('/budget');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Budget');
  });

  it('names what is happening when the path has no known title', () => {
    bootingAt('/settings/data');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Opening your local database…');
    expect(document.querySelectorAll('.meridian-store-state__status')).toHaveLength(0);
  });
});
