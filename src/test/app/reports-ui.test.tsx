// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, useLocation } from 'react-router';
import { ReportsRoute } from '../../app/reports/ReportsRoute';
import { ReportsPage } from '../../app/reports/ReportsPage';
import type { ReportsData } from '../../app/reports/useReports';
import { seedReports } from '../../app/store/state-reporter';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';
import { month } from '../../domain/budget/month';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createCategory } from '../../domain/categorization/category';
import { Money } from '../../domain/money/money';

let openStores: Store[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await Promise.all(openStores.map((store) => store.close().catch(() => undefined)));
  openStores = [];
});

async function createStore(seed = true): Promise<Store> {
  const store = await createMemoryStore();
  openStores.push(store);
  if (seed) await seedReports(store);
  return store;
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="url-search">{location.search}</div>;
}

function renderReports(store: Store, initialPath = '/reports?month=2026-08'): void {
  const boot = () => Promise.resolve(store);
  render(
    <StoreProvider boot={boot}>
      <MemoryRouter initialEntries={[initialPath]}>
        <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
          <LocationProbe />
          <Link to="/reports">bare reports link</Link>
          <Link to="/reports?month=2026-07">july reports link</Link>
          <ReportsRoute />
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
}

async function mixRows(): Promise<string[][]> {
  const table = await screen.findByTestId('category-mix');
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => [...row.querySelectorAll('th, td')].slice(0, 3).map((cell) => cell.textContent ?? ''));
}

function asData(patch: Partial<ReportsData>): ReportsData {
  return {
    model: null,
    loading: false,
    error: null,
    selected: month('2026-08'),
    gotoPreviousMonth: () => undefined,
    gotoNextMonth: () => undefined,
    gotoMonth: () => undefined,
    retry: () => undefined,
    ...patch,
  };
}

describe('Reports screen — populated', () => {
  it('renders the exact signed category mix, total, archived and net-refund labels in order', async () => {
    renderReports(await createStore());
    expect(await screen.findByRole('heading', { level: 2, name: 'Spending by category · August 2026' })).toBeTruthy();
    expect(await mixRows()).toEqual([
      ['Travel (archived)', '$275.00', 'Charge'],
      ['Groceries', '$274.00', 'Charge'],
      ['Dining', '$70.00', 'Charge'],
      ['Home', '$60.00', 'Charge'],
      ['Utilities', '$60.00', 'Charge'],
      ['Uncategorized', '$42.10', 'Charge'],
      ['Electronics', '−$49.99', 'Net refund'],
      ['Net spending, all categories', '$731.11', 'Charge'],
    ]);
    expect(screen.getByText('Net spending by category, 2026-08-01 to 2026-08-31 (USD)')).toBeTruthy();
    expect(screen.getByText(/appears on the Budget page with its spent as a\s+positive amount/)).toBeTruthy();
    expect(screen.getByTestId('url-search').textContent).toBe('?month=2026-08');
  });

  it('drills from a category to its exact contributing transactions and split allocations', async () => {
    renderReports(await createStore());
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'View transactions for Groceries' }));

    const panel = screen.getByRole('region', { name: 'Transactions behind Groceries for August 2026' });
    expect(within(panel).getByTestId('drill-total').textContent).toBe('$274.00');
    const items = within(panel).getAllByTestId('drill-item').map((li) => li.textContent);
    expect(items).toHaveLength(3);
    // Contributions to net spending (charges +) add up exactly to the $274.00 row.
    expect(items[0]).toContain('2026-08-31');
    expect(items[0]).toContain('+$0.55');
    expect(items[1]).toContain('2026-08-04');
    expect(items[1]).toContain('split allocation');
    expect(items[1]).toContain('+$150.00');
    expect(items[2]).toContain('2026-08-02');
    expect(items[2]).toContain('+$123.45');
    expect(panel.textContent).toContain('Together they add up exactly to the net spending above.');
    expect(panel.textContent).not.toContain('Seed reports pending groceries');
    expect(panel.textContent).not.toContain('Seed reports september groceries');
    expect(panel.textContent).not.toContain('−$999.00');
    expect(within(panel).getByRole('link', { name: /All cleared expenses in August 2026/ }).getAttribute('href'))
      .toBe('/transactions?kinds=expense&status=cleared&from=2026-08-01&to=2026-08-31');

    // The opposite-sign split child reduces Dining's net spending: −10.00 + 80.00 = 70.00.
    await user.click(screen.getByRole('button', { name: 'View transactions for Dining' }));
    const dining = screen.getByRole('region', { name: 'Transactions behind Dining for August 2026' });
    expect(within(dining).getAllByTestId('drill-item').map((li) => li.textContent)).toEqual([
      expect.stringContaining('−$10.00'),
      expect.stringContaining('+$80.00'),
    ]);
    expect(within(dining).getByTestId('drill-total').textContent).toBe('$70.00');
  });

  it('drills into the Uncategorized bucket and the net-refund category, and toggles closed', async () => {
    renderReports(await createStore());
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'View transactions for Uncategorized' }));
    const panel = screen.getByRole('region', { name: 'Transactions behind Uncategorized for August 2026' });
    expect(within(panel).getAllByTestId('drill-item')).toHaveLength(1);
    expect(within(panel).getByTestId('drill-item').textContent).toContain('+$42.10');

    await user.click(screen.getByRole('button', { name: 'View transactions for Electronics' }));
    const refund = screen.getByRole('region', { name: 'Transactions behind Electronics for August 2026' });
    expect(within(refund).getByTestId('drill-total').textContent).toBe('−$49.99');
    expect(refund.textContent).toContain('(net refund)');
    // The refund row carries the same sign in the drill as in the category row.
    const refundItems = within(refund).getAllByTestId('drill-item');
    expect(refundItems).toHaveLength(1);
    expect(refundItems[0]!.textContent).toContain('−$49.99');
    expect(refundItems[0]!.textContent).not.toContain('+$49.99');

    const toggle = screen.getByRole('button', { name: 'View transactions for Electronics' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await user.click(toggle);
    expect(screen.queryByTestId('reports-drill')).toBeNull();
  });

  it('moves focus to each opened drill region and returns it to the row button on Close', async () => {
    renderReports(await createStore());
    const user = userEvent.setup();
    const groceries = await screen.findByRole('button', { name: 'View transactions for Groceries' });
    await user.click(groceries);
    const panel = screen.getByRole('region', { name: 'Transactions behind Groceries for August 2026' });
    await waitFor(() => expect(document.activeElement).toBe(panel));
    // Switching categories announces the new drill too.
    const dining = screen.getByRole('button', { name: 'View transactions for Dining' });
    await user.click(dining);
    const diningPanel = screen.getByRole('region', { name: 'Transactions behind Dining for August 2026' });
    await waitFor(() => expect(document.activeElement).toBe(diningPanel));
    await user.click(within(diningPanel).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(document.activeElement).toBe(dining));
  });

  it('shows 12 months of exact net spending and selects a month for the category mix', async () => {
    renderReports(await createStore());
    const user = userEvent.setup();
    const trend = await screen.findByRole('list', { name: /Net spending by month/ });
    const buttons = within(trend).getAllByRole('button');
    expect(buttons).toHaveLength(12);
    expect(buttons[0]!.getAttribute('aria-label')).toBe('Sep 2025, net spending $0.00');
    expect(buttons[11]!.getAttribute('aria-label')).toBe('Aug 2026, net spending $731.11');
    expect(buttons[11]!.getAttribute('aria-pressed')).toBe('true');
    const table = screen.getByRole('table', { name: /Net spending by month, 2025-09 to 2026-08/ });
    expect(within(table).getByRole('rowheader', { name: 'Mar 2026' }).parentElement!.textContent).toContain('$10.01');

    await user.click(screen.getByRole('button', { name: 'View transactions for Groceries' }));
    await user.click(screen.getByTestId('trend-2026-07'));
    await waitFor(() => expect(screen.getByTestId('url-search').textContent).toBe('?month=2026-07'));
    expect(await screen.findByRole('heading', { level: 2, name: 'Spending by category · July 2026' })).toBeTruthy();
    expect(await mixRows()).toEqual([
      ['Electronics', '$49.99', 'Charge'],
      ['Dining', '$33.00', 'Charge'],
      ['Net spending, all categories', '$82.99', 'Charge'],
    ]);
    // A drill opened for August never carries over to July.
    expect(screen.queryByTestId('reports-drill')).toBeNull();
    expect(screen.getByTestId('month-transactions-link').getAttribute('href'))
      .toBe('/transactions?kinds=expense&status=cleared&from=2026-07-01&to=2026-07-31');
  });

  it('navigates months with the previous/next controls', async () => {
    renderReports(await createStore(), '/reports?month=2026-09');
    const user = userEvent.setup();
    expect(await mixRows()).toEqual([
      ['Groceries', '$77.00', 'Charge'],
      ['Net spending, all categories', '$77.00', 'Charge'],
    ]);
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    await screen.findByRole('heading', { level: 2, name: 'Spending by category · August 2026' });
    expect(screen.getByTestId('url-search').textContent).toBe('?month=2026-08');
  });
});

describe('Reports screen — URL and naming repairs', () => {
  it('keeps ?month= in step with the screen when a link drops or changes it (reload reproduces the view)', async () => {
    renderReports(await createStore(), '/reports?month=2026-03');
    const user = userEvent.setup();
    await screen.findByRole('heading', { level: 2, name: 'Spending by category · March 2026' });

    await user.click(screen.getByRole('link', { name: 'bare reports link' }));
    await waitFor(() => expect(screen.getByTestId('url-search').textContent).toBe('?month=2026-03'));
    expect(screen.getByRole('heading', { level: 2, name: 'Spending by category · March 2026' })).toBeTruthy();

    await user.click(screen.getByRole('link', { name: 'july reports link' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Spending by category · July 2026' })).toBeTruthy();
    expect(screen.getByTestId('url-search').textContent).toBe('?month=2026-07');
  });

  it('writes the default month into a bare /reports URL', async () => {
    renderReports(await createStore(), '/reports');
    await waitFor(() => expect(screen.getByTestId('url-search').textContent).toMatch(/^\?month=\d{4}-\d{2}$/));
  });

  it('gives colliding labels distinct accessible names (a category named "Uncategorized")', async () => {
    const store = await createStore(false);
    await store.accounts.create(createAccount({ id: 'a', name: 'Checking', type: 'checking' }));
    await store.categories.create(createCategory({ id: 'zz', name: 'Uncategorized' }));
    const usd = (s: string) => Money.fromDecimalString(s, 'USD');
    await store.transactions.saveMany([
      createTransaction({ id: 't1', accountId: 'a', date: '2026-08-01', amount: usd('-5.00'), kind: 'expense', categoryId: 'zz' }),
      createTransaction({ id: 't2', accountId: 'a', date: '2026-08-02', amount: usd('-7.00'), kind: 'expense' }),
    ]);
    renderReports(store);
    const user = userEvent.setup();
    // The disambiguation is visible too, not only in accessible names.
    expect((await mixRows()).map((row) => row[0])).toEqual([
      'Uncategorized (no category assigned)',
      'Uncategorized (category id zz)',
      'Net spending, all categories',
    ]);
    await user.click(await screen.findByRole('button', { name: 'View transactions for Uncategorized (no category assigned)' }));
    expect(screen.getByRole('region', { name: 'Transactions behind Uncategorized (no category assigned) for August 2026' }).textContent)
      .toContain('+$7.00');
    await user.click(screen.getByRole('button', { name: 'View transactions for Uncategorized (category id zz)' }));
    expect(screen.getByRole('region', { name: 'Transactions behind Uncategorized (category id zz) for August 2026' }).textContent)
      .toContain('+$5.00');
  });
});

describe('Reports screen — honest states', () => {
  it('explains a brand-new ledger instead of fabricating zeros', async () => {
    renderReports(await createStore(false));
    expect(await screen.findByText('No spending to report yet')).toBeTruthy();
    expect(screen.queryByTestId('category-mix')).toBeNull();
    expect(screen.getByRole('link', { name: 'Go to transactions' }).getAttribute('href')).toBe('/transactions');
  });

  it('shows an explicit empty month while keeping the series', async () => {
    renderReports(await createStore(), '/reports?month=2026-05');
    expect(await screen.findByText('No cleared expenses in May 2026')).toBeTruthy();
    expect(screen.queryByTestId('category-mix')).toBeNull();
    expect(within(screen.getByRole('list', { name: /Net spending by month/ })).getAllByRole('button')).toHaveLength(12);
  });

  it('renders a busy loading state', () => {
    render(
      <MemoryRouter>
        <ReportsPage data={asData({ loading: true })} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Loading reports…')).toBeTruthy();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByTestId('category-mix')).toBeNull();
  });

  it('renders an error with a working retry, and no financial values', async () => {
    const retry = vi.fn();
    render(
      <MemoryRouter>
        <ReportsPage data={asData({ error: new Error('Store read failed.'), retry })} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('alert').textContent).toContain("We couldn't load your reports");
    expect(screen.getByRole('alert').textContent).toContain('Store read failed.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('report-total')).toBeNull();
  });

  it('never renders a slower, older month under a newer selection', async () => {
    const store = await createStore();
    const realList = store.transactions.list.bind(store.transactions);
    let releaseFirst: () => void = () => undefined;
    let calls = 0;
    vi.spyOn(store.transactions, 'list').mockImplementation(async () => {
      calls += 1;
      if (calls === 1) await new Promise<void>((resolve) => { releaseFirst = resolve; });
      return realList();
    });
    renderReports(store, '/reports?month=2026-09');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Previous month' }));
    expect(await mixRows()).toContainEqual(['Net spending, all categories', '$731.11', 'Charge']);
    releaseFirst();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByRole('heading', { level: 2, name: 'Spending by category · August 2026' })).toBeTruthy();
    expect(await mixRows()).toContainEqual(['Net spending, all categories', '$731.11', 'Charge']);
  });
});
