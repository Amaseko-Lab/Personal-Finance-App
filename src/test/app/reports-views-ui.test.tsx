// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ReportsRoute } from '../../app/reports/ReportsRoute';
import { seedReports } from '../../app/store/state-reporter';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { queryTransactions, DEFAULT_QUERY, UNCATEGORIZED_FILTER, matchesCategory } from '../../app/transactions/query';
import { transactionsDrillLink } from '../../app/overview/links';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';

let stores: Store[] = [];
afterEach(async () => { cleanup(); await Promise.all(stores.map((s) => s.close())); stores = []; });

function Probe(): null {
  const location = useLocation();
  document.body.dataset.location = `${location.pathname}${location.search}`;
  return null;
}

async function renderReports(path: string): Promise<Store> {
  const store = await createMemoryStore(); stores.push(store);
  await seedReports(store);
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={[path]}>
        <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
          <Probe />
          <ReportsRoute />
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  return store;
}

describe('report views (roadmap Stage 14)', () => {
  it('switches views with accessible tabs and keeps the view and period in the URL', async () => {
    const user = userEvent.setup();
    await renderReports('/reports?month=2026-08');
    const tabs = await screen.findByRole('tablist', { name: 'Report views' });
    const spending = within(tabs).getByRole('tab', { name: 'Spending' });
    expect(spending.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('spending-composition')).toBeDefined();
    await user.click(within(tabs).getByRole('tab', { name: 'Income & cash flow' }));
    expect(document.body.dataset.location).toContain('view=cashflow');
    expect((await screen.findByTestId('cashflow-net')).textContent).toBe('+$3,268.89');
    expect(screen.getByTestId('cashflow-savings-rate').textContent).toBe('81.72%');
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe('reports-tab-cashflow');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Income & cash flow' }), { key: 'ArrowRight' });
    expect(await screen.findByTestId('networth-liabilities')).toBeDefined();
    expect(document.body.dataset.location).toContain('view=networth');
    await user.click(within(screen.getByRole('group', { name: 'Report period' })).getByRole('button', { name: '3 months' }));
    expect(document.body.dataset.location).toContain('period=3m');
    expect(await screen.findByRole('heading', { level: 2, name: 'Net worth · end of Jun – Aug 2026' })).toBeDefined();
  });

  it('colours each spending category as everywhere else; grey only for Other and no category', async () => {
    await renderReports('/reports?month=2026-08');
    const swatches = [...(await screen.findByTestId('spending-composition')).querySelectorAll<HTMLElement>('.meridian-composition__swatch')];
    // Folded into Other, or no share of the bar (a net refund): drawn by class, not by category.
    const byCategory = swatches.filter((s) => !s.classList.contains('meridian-series-other') && !s.classList.contains('meridian-series-none'));
    expect(byCategory.length).toBeGreaterThan(1);
    for (const swatch of byCategory) expect(swatch.style.backgroundColor).toMatch(/^var\(--c-series-([1-5]|other)\)$/);
  });

  it('restores a report from its URL and shows period trends and totals', async () => {
    await renderReports('/reports?month=2026-08&period=3m');
    expect(await screen.findByRole('heading', { level: 2, name: 'Spending by category · Jun – Aug 2026' })).toBeDefined();
    expect(screen.getByTestId('report-total').textContent).toBe('$814.10');
    const trends = screen.getByTestId('category-trends');
    expect(within(trends).getByText(/against Mar – May 2026/)).toBeDefined();
    expect(trends.classList.contains('meridian-table')).toBe(true);
    for (const row of trends.querySelectorAll('tbody tr')) {
      expect(row.querySelectorAll('td.meridian-table__td--numeric')).toHaveLength(4);
    }
    expect(trends.querySelectorAll('thead th.meridian-table__th--numeric')).toHaveLength(4);
  });

  it('shows exact tooltips on focus in the cash-flow chart and selects a month', async () => {
    const user = userEvent.setup();
    await renderReports('/reports?month=2026-08&view=cashflow');
    const august = await screen.findByTestId('cashflow-2026-08');
    expect(august.getAttribute('aria-label')).toBe('Aug 2026: income $4,000.00, spending $731.11, net +$3,268.89');
    expect(august.getAttribute('aria-pressed')).toBe('true');
    fireEvent.focus(august);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toContain('$4,000.00');
    expect(tooltip.textContent).toContain('+$3,268.89');
    await user.click(screen.getByTestId('cashflow-2026-07'));
    expect(document.body.dataset.location).toContain('month=2026-07');
    expect(screen.getByRole('table', { name: /Ordinary monthly flow/ })).toBeDefined();
  });

  it('drills income by category and links spending drills to the filtered ledger', async () => {
    const user = userEvent.setup();
    await renderReports('/reports?month=2026-08&view=cashflow');
    await user.click(await screen.findByRole('button', { name: 'View income for Uncategorized' }));
    const drill = screen.getByTestId('income-drill');
    expect(within(drill).getAllByTestId('income-drill-item')).toHaveLength(1);
    expect(within(drill).getByTestId('income-drill-total').textContent).toBe('$4,000.00');
    await user.click(screen.getByRole('tab', { name: 'Spending' }));
    await user.click(await screen.findByRole('button', { name: 'View transactions for Groceries' }));
    const link = screen.getByTestId('drill-ledger-link');
    expect(link.getAttribute('href')).toBe('/transactions?kinds=expense&status=cleared&from=2026-08-01&to=2026-08-31&category=groceries');
  });
});

describe('transactions category filter', () => {
  const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
  const accounts = [createAccount({ id: 'a', name: 'A', type: 'checking' })];
  const txs = [
    createTransaction({ id: 'plain', accountId: 'a', date: '2026-01-01', amount: usd('-1'), kind: 'expense', categoryId: 'food' }),
    createTransaction({ id: 'split', accountId: 'a', date: '2026-01-02', amount: usd('-3'), kind: 'expense', splits: [{ categoryId: 'food', amount: usd('-1') }, { categoryId: 'home', amount: usd('-2') }] }),
    createTransaction({ id: 'none', accountId: 'a', date: '2026-01-03', amount: usd('-4'), kind: 'expense' }),
  ];

  it('matches a row by its own category or any split allocation, and uncategorized rows by `none`', () => {
    const ids = (categoryId: string) => queryTransactions(txs, accounts, { ...DEFAULT_QUERY, categoryId }).items.map((i) => i.transaction.id).sort();
    expect(ids('food')).toEqual(['plain', 'split']);
    expect(ids('home')).toEqual(['split']);
    expect(ids(UNCATEGORIZED_FILTER)).toEqual(['none']);
    expect(ids('')).toEqual(['none', 'plain', 'split']);
    expect(matchesCategory(txs[1]!, 'other')).toBe(false);
  });

  it('is part of the drill URL contract', () => {
    expect(transactionsDrillLink({ categoryId: 'food', kinds: ['expense'] })).toBe('/transactions?kinds=expense&category=food');
    expect(transactionsDrillLink({ categoryId: '' })).toBe('/transactions');
  });
});
