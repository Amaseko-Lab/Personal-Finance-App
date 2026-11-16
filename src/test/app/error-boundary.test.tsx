// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { lazy, Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import App from '../../app/App';
import { ErrorBoundary } from '../../app/ErrorBoundary';
import { AppShell } from '../../app/shell/AppShell';
import { createMemoryStore, type Store } from '../../store';

const failures = vi.hoisted(() => ({ page: false, shell: false }));

vi.mock('../../app/store/boot', () => ({ bootStore: vi.fn(), onStoreHandedOver: vi.fn() }));
vi.mock('../../app/overview/OverviewRoute', () => ({
  OverviewRoute: () => {
    if (failures.page) throw new Error('Private ledger detail');
    return <h1>Working overview</h1>;
  },
}));
vi.mock('../../app/transactions/TransactionsRoute', () => ({
  get TransactionsRoute() {
    throw new TypeError('Failed to fetch dynamically imported module: /assets/old.js');
  },
}));
vi.mock('../../app/shell/AppShell', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../app/shell/AppShell')>();
  return {
    ...original,
    AppShell: ({ children }: { children: ReactNode }) => {
      if (failures.shell) throw new Error('Shell render failed');
      return <original.AppShell>{children}</original.AppShell>;
    },
  };
});

let store: Store;
beforeEach(async () => {
  failures.page = false;
  failures.shell = false;
  window.history.replaceState(null, '', '/');
  store = await createMemoryStore();
  const { bootStore } = await import('../../app/store/boot');
  vi.mocked(bootStore).mockResolvedValue(store);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await store.close();
});

async function focusedFallback(): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { level: 1, name: "This page couldn't be displayed" });
  await waitFor(() => expect(document.activeElement).toBe(heading));
  expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  return heading;
}

describe('App error boundaries (issue #41)', () => {
  it('a throwing page renders a focused fallback while shell and navigation survive', async () => {
    failures.page = true;
    render(<App />);
    await focusedFallback();
    expect(screen.getByRole('complementary', { name: 'Primary' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Transactions' }).length).toBeGreaterThan(0);
    expect(screen.queryByText('Private ledger detail')).toBeNull();
    expect(screen.queryByText(/new version may be available/i)).toBeNull();
  });

  it('a rejected lazy import shows the reload note and lets navigation recover', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Working overview' });
    await user.click(screen.getAllByRole('link', { name: 'Transactions' })[0]!);
    await focusedFallback();
    expect(screen.getByText(/new version may be available/i)).toBeTruthy();
    expect(screen.queryByText(/old\.js/)).toBeNull();
    const nav = within(screen.getAllByRole('navigation', { name: 'Primary navigation' })[0]!);
    await user.click(nav.getByRole('link', { name: 'Overview' }));
    await screen.findByRole('heading', { name: 'Working overview' });
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
  });

  it('a shell error is caught by the top-level boundary', async () => {
    failures.shell = true;
    render(<App />);
    await focusedFallback();
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});

describe('ErrorBoundary fallback', () => {
  it('focuses a throwing child fallback and makes Reload the next keyboard stop', async () => {
    function ThrowingChild(): never { throw new Error('Private ledger detail'); }
    render(<ErrorBoundary><ThrowingChild /></ErrorBoundary>);
    await focusedFallback();
    await userEvent.setup().tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reload' }));
    expect(screen.queryByText('Private ledger detail')).toBeNull();
  });

  it.each([
    new TypeError('Failed to fetch dynamically imported module: /assets/old.js'),
    new TypeError('error loading dynamically imported module'),
    new TypeError('Importing a module script failed.'),
    new Error('Unable to preload CSS for /assets/old.css'),
    Object.assign(new Error('Loading chunk 12 failed.'), { name: 'ChunkLoadError' }),
  ])('shows the update note for a rejected lazy import (%s)', async (error) => {
    const LazyPage = lazy(() => Promise.reject(error));
    render(<ErrorBoundary><Suspense fallback={<p>Loading…</p>}><LazyPage /></Suspense></ErrorBoundary>);
    await focusedFallback();
    expect(screen.getByText(/new version may be available/i)).toBeTruthy();
    expect(screen.queryByText(error.message)).toBeNull();
  });

  it('keeps focus on the error heading when navigation renders a throwing child synchronously', async () => {
    function ThrowingChild(): never { throw new Error('Page render failed'); }
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AppShell>
          <ErrorBoundary>
            <Routes>
              <Route path="/" element={<h1>Working overview</h1>} />
              <Route path="/transactions" element={<ThrowingChild />} />
            </Routes>
          </ErrorBoundary>
        </AppShell>
      </MemoryRouter>,
    );
    await user.click(screen.getAllByRole('link', { name: 'Transactions' })[0]!);
    await focusedFallback();
    await user.click(screen.getAllByRole('link', { name: 'Overview' })[0]!);
    expect(screen.getByRole('heading', { name: 'Working overview' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });
});
