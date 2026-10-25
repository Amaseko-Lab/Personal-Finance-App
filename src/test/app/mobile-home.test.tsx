// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { MobileHome } from '../../app/overview/MobileHome';
import { dailyAllowance } from '../../app/overview/daily-allowance';
import { loadOverview } from '../../app/overview/query';
import type { OverviewData } from '../../app/overview/OverviewProvider';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { createMemoryStore, type Store } from '../../store';
import { month } from '../../domain/budget/month';
import { Money } from '../../domain/money';
import * as native from '../../capture/native';

let store: Store | undefined;
afterEach(async () => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); await store?.close(); });
async function dataFor(): Promise<OverviewData> {
  store = await createMemoryStore();
  await seedPortfolio(store);
  return { model: await loadOverview(store, '2026-09'), selected: month('2026-09'), loading: false, error: null,
    gotoMonth: vi.fn(), gotoNextMonth: vi.fn(), gotoPreviousMonth: vi.fn(), reload: async () => {} };
}
const usd = (s: string) => Money.fromDecimalString(s, 'USD');
const show = (data: OverviewData, queue?: Pick<native.CaptureQueue, 'list'>) => render(<MemoryRouter><MobileHome data={data} {...(queue ? { queue } : {})} /></MemoryRouter>);

it('allocates exact daily amounts, counting today and using the smallest uneven part', () => {
  const result = dailyAllowance(month('2026-09'), usd('10.00'), new Date(2026, 8, 28));
  expect(result?.days).toBe(3);
  expect(result?.amount.toDecimalString()).toBe('3.33');
  expect(dailyAllowance(month('2026-09'), usd('10.00'), new Date(2026, 8, 30))?.amount.equals(usd('10.00'))).toBe(true);
  expect(dailyAllowance(month('2026-02'), usd('1.00'), new Date(2026, 1, 27))?.days).toBe(2);
  expect(dailyAllowance(month('2026-09'), usd('0.00'), new Date(2026, 8, 28))).toBeNull();
  expect(dailyAllowance(month('2026-09'), usd('-1.00'), new Date(2026, 8, 28))).toBeNull();
  expect(dailyAllowance(month('2026-08'), usd('10.00'), new Date(2026, 8, 28))).toBeNull();
});

it('shows model money, the daily hint, recent four drills, goals and destination links', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 8, 28));
  try {
    const data = await dataFor();
    show({ ...data, model: { ...data.model!, budgetPulse: { ...data.model!.budgetPulse, remaining: usd('460.00') } } });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('September 2026');
    expect(screen.getByTestId('mobile-left-to-spend').textContent).toBe('$460.00');
    expect(screen.getByText(/About/).textContent).toBe('About $153.33 a day for the 3 days left');
    const recent = screen.getByRole('region', { name: 'Recent' });
    expect(within(recent).getAllByRole('link')).toHaveLength(4);
    expect(within(recent).getAllByRole('link')[0]?.getAttribute('href')).toContain('/transactions?');
    expect(screen.getByRole('link', { name: 'All goals' }).getAttribute('href')).toBe('/goals?month=2026-09');
    expect(within(screen.getByRole('region', { name: 'Goals' })).getAllByRole('progressbar').length).toBeLessThanOrEqual(3);
    expect(screen.getByRole('link', { name: /Net worth/ }).getAttribute('href')).toBe('/net-worth');
    expect(screen.getByRole('link', { name: 'Full budget' }).getAttribute('href')).toBe('/budget?month=2026-09');
  } finally { vi.useRealTimers(); }
});

it('filters budgets at 90%, includes overspent without a ratio, and caps the list at three', async () => {
  const data = await dataFor();
  const row = data.model!.budgetRows[0]!;
  const rows = [null, 9000n, 10000n, 9500n, 8999n].map((usedBp, i) => ({ ...row, categoryId: `c${i}`, name: `Category ${i}`, isOverspent: i === 0, usedBp }));
  show({ ...data, model: { ...data.model!, budgetRows: rows } });
  const watch = screen.getByRole('region', { name: 'Budgets to watch' });
  expect(within(watch).getAllByRole('progressbar')).toHaveLength(3);
  expect(within(watch).queryByText('Category 3')).toBeNull();
  expect(within(watch).queryByText('Category 4')).toBeNull();
  expect(within(watch).getByRole('link', { name: 'All 5' }).getAttribute('href')).toBe('/budget?month=2026-09');
});

it('hides budgets to watch below threshold and prompts for uncategorised recent rows', async () => {
  const data = await dataFor();
  const item = data.model!.recentTransactions.items[0]!;
  const { categoryId: _category, memo: _memo, transferId: _transfer, ...tx } = item.transaction;
  // An ordinary purchase: transfers and split rows never take one category.
  show({ ...data, model: { ...data.model!, budgetRows: [], recentTransactions: { ...data.model!.recentTransactions,
    items: [{ ...item, transaction: { ...tx, kind: 'expense' as const, splits: [] } }] } } });
  expect(screen.queryByRole('region', { name: 'Budgets to watch' })).toBeNull();
  expect(screen.getByText('Tap to add a category')).toBeDefined();
  expect(screen.getByText('No description')).toBeDefined();
});

it('does not ask for a category on a transfer leg', async () => {
  const data = await dataFor();
  const item = data.model!.recentTransactions.items[0]!;
  const { categoryId: _category, ...tx } = item.transaction;
  show({ ...data, model: { ...data.model!, recentTransactions: { ...data.model!.recentTransactions,
    items: [{ ...item, transaction: { ...tx, kind: 'transfer' as const, transferId: 'tr-1' } }] } } });
  expect(screen.queryByText('Tap to add a category')).toBeNull();
});

it('never reads the native queue on the web', async () => {
  vi.spyOn(native, 'isNativeApp').mockReturnValue(false);
  const queue = { list: vi.fn(async () => []) };
  show(await dataFor(), queue);
  expect(queue.list).not.toHaveBeenCalled();
  expect(screen.queryByRole('region', { name: 'Captured spending' })).toBeNull();
});

it('hides an empty native queue, then refreshes when visible and links to capture review', async () => {
  vi.spyOn(native, 'isNativeApp').mockReturnValue(true);
  const queue = { list: vi.fn< native.CaptureQueue['list'] >().mockResolvedValueOnce([]).mockResolvedValue([
    { id: '1', source: 'wallet', packageName: 'com.google.android.apps.walletnfcrel', title: 'Coffee shop', text: 'SGD9.57 with DBS Visa', postedAt: new Date(2026, 8, 28, 12).getTime() },
  ]) };
  show(await dataFor(), queue);
  await waitFor(() => expect(queue.list).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('region', { name: 'Captured spending' })).toBeNull();
  fireEvent(document, new Event('visibilitychange'));
  expect(await screen.findByText('1 card purchase to confirm')).toBeDefined();
  const capture = screen.getByRole('region', { name: 'Captured spending' });
  expect(within(capture).getByText('Coffee shop')).toBeDefined();
  expect(within(capture).getByText(/9.57/)).toBeDefined();
  expect(within(capture).getByRole('link', { name: 'Check and save' }).getAttribute('href')).toBe('/transactions');
});

it('keeps loading, error and first-account states', async () => {
  const data = await dataFor();
  const view = show({ ...data, loading: true });
  expect(screen.getByText('Loading your overview…')).toBeDefined();
  view.unmount();
  const error = show({ ...data, error: new Error('Unavailable') });
  expect(screen.getByText("We couldn't load your overview")).toBeDefined();
  error.unmount();
  show({ ...data, model: { ...data.model!, accounts: [], history: { ...data.model!.history, hasAnyTransaction: false } } });
  expect(screen.getByText('Welcome to Meridian')).toBeDefined();
  expect(screen.getByRole('link', { name: 'Set up an account' })).toBeDefined();
  expect(screen.getByRole('link', { name: 'Import a statement' })).toBeDefined();
  expect(screen.queryByTestId('mobile-left-to-spend')).toBeNull();
});

it('shows a first transaction action for an account with no transactions', async () => {
  const data = await dataFor();
  show({ ...data, model: { ...data.model!, history: { ...data.model!.history, hasAnyTransaction: false } } });
  expect(screen.getByText('Your account is ready')).toBeDefined();
  expect(screen.getByRole('link', { name: 'Add your first transaction' })).toBeDefined();
  expect(screen.queryByTestId('mobile-left-to-spend')).toBeNull();
});

it('caps goals at three and keeps negative net worth neutral and spending negative', async () => {
  const data = await dataFor();
  const goal = data.model!.goalRows[0]!;
  show({ ...data, model: { ...data.model!, monthEndNetWorth: usd('-123.45'),
    budgetPulse: { ...data.model!.budgetPulse, remaining: usd('-10.00') },
    goalRows: [0, 1, 2, 3].map((i) => ({ ...goal, id: `g${i}`, name: `Goal ${i}` })) } });
  expect(screen.getByTestId('net-worth').textContent).toBe('−$123.45');
  expect(screen.getByTestId('net-worth').style.color).toBe('');
  expect(screen.getByTestId('mobile-left-to-spend').style.color).toBe('var(--c-negative)');
  expect(screen.queryByText(/About/)).toBeNull();
  expect(within(screen.getByRole('region', { name: 'Goals' })).getAllByRole('progressbar')).toHaveLength(3);
  expect(screen.queryByText('Goal 3')).toBeNull();
});

it('shows the sticky readout only after its card leaves above, and disconnects on unmount', async () => {
  let notify: IntersectionObserverCallback = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) { notify = callback; }
    observe = vi.fn();
    disconnect = disconnect;
  });
  const view = show(await dataFor());
  const sticky = screen.getByTestId('mobile-spend-sticky').parentElement!;
  expect(sticky.hidden).toBe(true);
  const update = (isIntersecting: boolean, bottom: number) => act(() => notify([
    { isIntersecting, boundingClientRect: { bottom } } as IntersectionObserverEntry,
  ], {} as IntersectionObserver));
  update(false, 1000); // Below the viewport is not scrolled past.
  expect(sticky.hidden).toBe(true);
  update(false, -1);
  expect(sticky.hidden).toBe(false);
  update(true, 100);
  expect(sticky.hidden).toBe(true);
  view.unmount();
  expect(disconnect).toHaveBeenCalledOnce();
});

it('never shows the sticky readout without IntersectionObserver', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  show(await dataFor());
  expect(screen.getByTestId('mobile-spend-sticky').parentElement!.hidden).toBe(true);
});

it('filters and groups captured alerts, shows the latest purchase and passes the review router state', async () => {
  vi.spyOn(native, 'isNativeApp').mockReturnValue(true);
  const alert = { id: '1', source: 'wallet' as const, packageName: 'com.google.android.apps.walletnfcrel', title: 'Coffee shop', text: 'SGD9.57 with DBS Visa', postedAt: new Date(2026, 8, 28, 12).getTime() };
  const queue = { list: vi.fn(async () => [alert,
    { ...alert, id: 'bank', source: 'dbs' as const, packageName: 'com.dbs.sg.dbsmbanking', title: 'DBS', text: 'A card txn of SGD9.57 from DBS/POSB card ending 1702 to Coffee shop on 28 Sep 12:00 (SGT).' },
    { ...alert, id: 'older', title: 'Earlier shop', postedAt: alert.postedAt - 86400000 },
    { ...alert, id: 'marketing', text: 'Welcome to Wallet' },
  ]) };
  function Where() { const location = useLocation(); return <output data-testid="location">{location.pathname}:{JSON.stringify(location.state)}</output>; }
  render(<MemoryRouter><MobileHome data={await dataFor()} queue={queue} /><Where /></MemoryRouter>);
  expect(await screen.findByText('2 card purchases to confirm')).toBeDefined();
  expect(screen.getByText('Coffee shop')).toBeDefined();
  expect(screen.queryByText('Earlier shop')).toBeNull();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  expect(queue.list).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('link', { name: 'Check and save' }));
  expect(screen.getByTestId('location').textContent).toBe('/transactions:{"openCapturedSpending":true}');
});
