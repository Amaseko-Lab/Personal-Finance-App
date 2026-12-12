// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { MobileHome, accountGroups } from '../../app/overview/MobileHome';
import { dailyAllowance } from '../../app/overview/daily-allowance';
import { loadOverview } from '../../app/overview/query';
import type { OverviewData } from '../../app/overview/OverviewProvider';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { createMemoryStore, type Store } from '../../store';
import { month } from '../../domain/budget/month';
import { Money } from '../../domain/money';
import * as native from '../../capture/native';
import { formatMoney } from '../../components/ui/MoneyText';

let store: Store | undefined;
afterEach(async () => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); await store?.close(); });
async function dataFor(): Promise<OverviewData> {
  store = await createMemoryStore();
  await seedPortfolio(store);
  return { model: await loadOverview(store, '2026-09'), selected: month('2026-09'), loading: false, error: null,
    gotoMonth: vi.fn(), gotoNextMonth: vi.fn(), gotoPreviousMonth: vi.fn(), reload: async () => {} };
}
const usd = (s: string) => Money.fromDecimalString(s, 'USD');
/** With budgets to watch as well, a card purchase folds into the one summary row: open it. */
async function openCapture(pattern: RegExp): Promise<void> {
  const summary = await screen.findByRole('button', { name: pattern });
  if (summary.getAttribute('aria-expanded') === 'false') await userEvent.click(summary);
}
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

it('shows model money, the daily hint, days left, recent four drills, goals and destination links', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 8, 28));
  try {
    const data = await dataFor();
    show({ ...data, model: { ...data.model!, budgetPulse: { ...data.model!.budgetPulse, remaining: usd('460.00') } } });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('September 2026');
    expect(screen.getByTestId('mobile-left-to-spend').textContent).toBe('$460.00');
    expect(screen.getByText(/a day/).textContent).toBe('$153.33 a day');
    // The days left sit once, under the month title.
    expect(screen.getByText('3 days left').className).toContain('meridian-page-header__context');
    expect(screen.queryByText(/a day · /)).toBeNull();
    // The month trigger is an icon: no words, but it keeps its name.
    const month = screen.getByRole('button', { name: 'Choose month, September 2026' });
    expect(month.textContent).toBe('');
    expect(month.querySelector('svg')).not.toBeNull();
    const recent = screen.getByRole('region', { name: 'Recent' });
    const rows = within(recent).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    expect(within(rows[0]!).getByRole('link').getAttribute('href')).toContain('/transactions?');
    // Recent has a section title and one quiet link to the full list besides its four rows.
    expect(within(recent).getAllByRole('link')).toHaveLength(5);
    expect(within(recent).getByRole('link', { name: 'See all' }).getAttribute('href')).toBe('/transactions');
    expect(within(recent).getByRole('heading', { level: 2, name: 'Recent' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'All goals' }).getAttribute('href')).toBe('/goals?month=2026-09');
    expect(within(screen.getByRole('region', { name: 'Goals' })).getAllByRole('progressbar').length).toBeLessThanOrEqual(3);
    // The lead names what was spent and of how much, with one labelled meter.
    const lead = screen.getByRole('region', { name: 'Left to spend' });
    expect(within(lead).getByRole('progressbar', { name: 'Budget used this month' })).toBeDefined();
    expect(lead.textContent).toMatch(/spent.*of \$/);
    expect(screen.getByRole('link', { name: /Net worth/ }).getAttribute('href')).toBe('/net-worth');
    // The Left to spend lead is the link to the budget; there is no separate Full budget row.
    const budget = screen.getAllByRole('link', { name: 'Full budget' });
    expect(budget).toHaveLength(1);
    expect(budget[0]!.getAttribute('href')).toBe('/budget?month=2026-09');
    expect(within(screen.getByRole('region', { name: 'Left to spend' })).getByRole('link', { name: 'Full budget' })).toBe(budget[0]);
  } finally { vi.useRealTimers(); }
});

it('filters budgets at 90%, includes overspent without a ratio, and caps the list at three', async () => {
  const data = await dataFor();
  const row = data.model!.budgetRows[0]!;
  const rows = [null, 9000n, 10000n, 9500n, 8999n].map((usedBp, i) => ({ ...row, categoryId: `c${i}`, name: `Category ${i}`, isOverspent: i === 0, usedBp }));
  show({ ...data, model: { ...data.model!, budgetRows: rows } });
  const attention = screen.getByRole('region', { name: 'Needs attention' });
  await userEvent.click(within(attention).getByRole('button', { name: /3 budgets to watch/ }));
  expect(within(attention).getAllByRole('listitem')).toHaveLength(3);
  expect(within(attention).queryByText(/Category 3/)).toBeNull();
  expect(within(attention).queryByText(/Category 4/)).toBeNull();
  const all = within(attention).getByRole('link', { name: 'All 5 budgets' });
  expect(all.getAttribute('href')).toBe('/budget?month=2026-09');
  expect(within(screen.getByRole('region', { name: 'Goals' })).getByRole('link', { name: 'All goals' }).textContent).toBe('All goals');
});

it('says each budget to watch in a sentence: the amount in the attention colour with the word over or left', async () => {
  const data = await dataFor();
  const row = data.model!.budgetRows[0]!;
  const rows = [
    { ...row, categoryId: 'dining', name: 'Dining', isOverspent: true, usedBp: 11000n, remaining: usd('-50.00') },
    { ...row, categoryId: 'groceries', name: 'Groceries', isOverspent: false, usedBp: 9500n, remaining: usd('50.00') },
  ];
  show({ ...data, model: { ...data.model!, budgetRows: rows } });
  const attention = screen.getByRole('region', { name: 'Needs attention' });
  await userEvent.click(within(attention).getByRole('button', { name: /2 budgets to watch/ }));
  const [over, left] = within(attention).getAllByRole('listitem');
  expect(over!.textContent).toBe('Dining is $50.00 over');
  expect(left!.textContent).toBe('Groceries has $50.00 left');
  for (const item of [over!, left!]) {
    expect(within(item).getByRole('link').getAttribute('href')).toBe('/budget?month=2026-09');
    expect(item.querySelector<HTMLElement>('.num')!.style.color).toBe('var(--c-attention)');
  }
  // Two rows of two: nothing more to list, so no link to the full list.
  expect(within(attention).queryByRole('link', { name: /^All / })).toBeNull();
});

it('says a budget with nothing left is all used, not "$0.00 left"', async () => {
  const data = await dataFor();
  const row = data.model!.budgetRows[0]!;
  show({ ...data, model: { ...data.model!, budgetRows: [{ ...row, categoryId: 'rent', name: 'Rent', isOverspent: false, usedBp: 10000n, remaining: usd('0.00') }] } });
  expect(within(screen.getByRole('region', { name: 'Needs attention' })).getByRole('listitem').textContent).toBe('Rent is all used');
});

it('names a recent row\'s category from the model even when it has no budget or spending this month', async () => {
  const data = await dataFor();
  const item = data.model!.recentTransactions.items[0]!;
  const { memo: _memo, transferId: _transfer, ...tx } = item.transaction;
  const gifts = 'gifts' as NonNullable<typeof tx.categoryId>;
  show({ ...data, model: { ...data.model!, budgetRows: [], spendingByCategory: [], categoryNames: new Map([[gifts, 'Gifts']]),
    recentTransactions: { ...data.model!.recentTransactions, items: [{ ...item, transaction: { ...tx, kind: 'expense' as const, splits: [], categoryId: gifts } }] } } });
  const [row] = within(screen.getByRole('region', { name: 'Recent' })).getAllByRole('listitem');
  expect(row!.querySelector('.mobile-home__detail')!.textContent).toContain(' · Gifts');
});

it('folds two or more attention items into one summary row, closed by default, with every full item inside', async () => {
  const data = await dataFor();
  const row = data.model!.budgetRows[0]!;
  const rows = [
    { ...row, categoryId: 'dining', name: 'Dining out with a very long label', isOverspent: true, usedBp: 11000n, remaining: usd('-1234.56') },
    { ...row, categoryId: 'groceries', name: 'Groceries', isOverspent: false, usedBp: 9500n, remaining: usd('50.00') },
  ];
  show({ ...data, model: { ...data.model!, budgetRows: rows } });
  const attention = screen.getByRole('region', { name: 'Needs attention' });
  const summary = within(attention).getByRole('button', { name: '2 budgets to watch' });
  expect(summary.getAttribute('aria-expanded')).toBe('false');
  // Closed: one row, no item links; Recent follows it directly.
  expect(within(attention).queryAllByRole('listitem')).toHaveLength(0);
  expect(within(attention).queryByRole('link')).toBeNull();
  const recentHeading = screen.getByRole('heading', { level: 2, name: 'Recent' });
  expect(attention.compareDocumentPosition(recentHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'Recent' })).getByRole('link', { name: 'See all' })).toBeDefined();
  await userEvent.click(summary);
  expect(summary.getAttribute('aria-expanded')).toBe('true');
  const [first] = within(attention).getAllByRole('listitem');
  expect(first!.textContent).toBe('Dining out with a very long label is $1,234.56 over');
  await userEvent.click(summary);
  expect(within(attention).queryAllByRole('listitem')).toHaveLength(0);
});

it('shows a lone attention item as its own row, with no summary toggle', async () => {
  const data = await dataFor();
  const row = data.model!.budgetRows[0]!;
  show({ ...data, model: { ...data.model!, budgetRows: [{ ...row, categoryId: 'dining', name: 'Dining', isOverspent: true, usedBp: 11000n, remaining: usd('-5.00') }] } });
  const attention = screen.getByRole('region', { name: 'Needs attention' });
  expect(within(attention).queryByRole('button')).toBeNull();
  expect(within(attention).getByRole('listitem').textContent).toBe('Dining is $5.00 over');
});

it('shows an incoming transfer as a transfer with its route and a neutral exact signed amount, not as green income', async () => {
  const data = await dataFor();
  const item = data.model!.recentTransactions.items[0]!;
  const { categoryId: _category, ...tx } = item.transaction;
  const checking = item.account!;
  const savings = { ...checking, id: 'savings', name: 'Savings' };
  const incoming = { ...item, account: savings, counterpartyAccount: checking, isTransferSource: false,
    transaction: { ...tx, id: 'tin', memo: 'Move to savings', kind: 'transfer' as const, transferId: 'tr-1', splits: [], amount: usd('250.00') } };
  show({ ...data, model: { ...data.model!, recentTransactions: { ...data.model!.recentTransactions, items: [incoming] } } });
  const [row] = within(screen.getByRole('region', { name: 'Recent' })).getAllByRole('listitem');
  expect(row!.querySelector('.mobile-home__detail')!.textContent).toContain(`Transfer: ${checking.name} → Savings`);
  const amount = within(row!).getByText('+$250.00');
  expect(amount.style.color).not.toBe('var(--c-positive)');
  expect(amount.style.color).toBe('var(--c-text-muted)');
});

it('does not draw the Needs attention section when nothing needs attention', async () => {
  const data = await dataFor();
  show({ ...data, model: { ...data.model!, budgetRows: [] } });
  expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull();
});

it('hides budgets to watch below threshold and prompts for uncategorised recent rows', async () => {
  const data = await dataFor();
  const item = data.model!.recentTransactions.items[0]!;
  const { categoryId: _category, memo: _memo, transferId: _transfer, ...tx } = item.transaction;
  // An ordinary purchase: transfers and split rows never take one category.
  show({ ...data, model: { ...data.model!, budgetRows: [], recentTransactions: { ...data.model!.recentTransactions,
    items: [{ ...item, transaction: { ...tx, kind: 'expense' as const, splits: [] } }] } } });
  expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull();
  expect(screen.getByText('Needs a category').style.color).toBe('');
  expect(screen.getByText('Needs a category').className).toBe('mobile-home__needs');
  expect(screen.queryByText('Tap to add a category')).toBeNull();
  expect(screen.getByText('No description')).toBeDefined();
});

it('does not ask for a category on a transfer leg', async () => {
  const data = await dataFor();
  const item = data.model!.recentTransactions.items[0]!;
  const { categoryId: _category, ...tx } = item.transaction;
  show({ ...data, model: { ...data.model!, recentTransactions: { ...data.model!.recentTransactions,
    items: [{ ...item, transaction: { ...tx, kind: 'transfer' as const, transferId: 'tr-1' } }] } } });
  expect(screen.queryByText('Needs a category')).toBeNull();
});

it('draws recent rows on two lines: payee and signed amount, then date and category', async () => {
  const data = await dataFor();
  const item = data.model!.recentTransactions.items[0]!;
  const { memo: _memo, transferId: _transfer, ...tx } = item.transaction;
  const category = data.model!.budgetRows[0]!;
  const make = (id: string, amount: ReturnType<typeof usd>) => ({ ...item, transaction: { ...tx, id, memo: id === 'in' ? 'Pay day' : 'Noodle House', kind: id === 'in' ? 'income' as const : 'expense' as const, splits: [], categoryId: category.categoryId, amount } });
  show({ ...data, model: { ...data.model!, recentTransactions: { ...data.model!.recentTransactions, items: [make('out', usd('-42.50')), make('in', usd('100.00'))] } } });
  const [out, income] = within(screen.getByRole('region', { name: 'Recent' })).getAllByRole('listitem');
  expect(within(out!).getByText('Noodle House').className).toBe('mobile-home__payee');
  expect(within(out!).getByText('−$42.50').style.color).toBe('var(--c-spending)');
  expect(out!.querySelector('.mobile-home__detail')!.textContent).toContain(` · ${category.name}`);
  expect(within(income!).getByText('+$100.00').style.color).toBe('var(--c-positive)');
});

it('never reads the native queue on the web', async () => {
  vi.spyOn(native, 'isNativeApp').mockReturnValue(false);
  const queue = { list: vi.fn(async () => []) };
  show(await dataFor(), queue);
  expect(queue.list).not.toHaveBeenCalled();
  expect(screen.queryByText(/to confirm/)).toBeNull();
});

it('hides an empty native queue, then refreshes when visible and links to capture review', async () => {
  vi.spyOn(native, 'isNativeApp').mockReturnValue(true);
  const queue = { list: vi.fn< native.CaptureQueue['list'] >().mockResolvedValueOnce([]).mockResolvedValue([
    { id: '1', source: 'wallet', packageName: 'com.google.android.apps.walletnfcrel', title: 'Coffee shop', text: 'SGD9.57 with DBS Visa', postedAt: new Date(2026, 8, 28, 12).getTime() },
  ]) };
  show(await dataFor(), queue);
  await waitFor(() => expect(queue.list).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/to confirm/)).toBeNull();
  fireEvent(document, new Event('visibilitychange'));
  await openCapture(/1 card purchase to confirm/);
  const capture = screen.getByRole('region', { name: 'Needs attention' });
  expect(within(capture).getByText(/Coffee shop/).textContent).toBe('Coffee shop · SGD 9.57');
  expect(within(capture).getByText(/9.57/)).toBeDefined();
  expect(capture.querySelector('time')).toBeNull();
  expect(within(capture).getByRole('link', { name: /1 card purchase to confirm/ }).getAttribute('href')).toBe('/transactions');
});

it('keeps loading, error and first-account states', async () => {
  const data = await dataFor();
  const view = show({ ...data, loading: true });
  // Kept for assistive technology, not drawn.
  expect(screen.getByText('Loading your overview…').className).toBe('meridian-visually-hidden');
  view.unmount();
  const error = show({ ...data, error: new Error('Unavailable') });
  expect(screen.getByText("We couldn't load your overview")).toBeDefined();
  expect(screen.getByText('Unavailable Reload to try again.')).toBeDefined();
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
  expect(screen.queryByText(/a day/)).toBeNull();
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
  await openCapture(/2 card purchases to confirm/);
  expect(screen.getByText(/Coffee shop/)).toBeDefined();
  expect(screen.queryByText('Earlier shop')).toBeNull();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  expect(queue.list).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('link', { name: /2 card purchases to confirm/ }));
  expect(screen.getByTestId('location').textContent).toBe('/transactions:{"openCapturedSpending":true}');
});

const phone = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));

it('says it could not refresh when a later read of the capture queue fails', async () => {
  vi.spyOn(native, 'isNativeApp').mockReturnValue(true);
  const alert = { id: '1', source: 'wallet' as const, packageName: 'com.google.android.apps.walletnfcrel', title: 'Coffee shop', text: 'SGD9.57 with DBS Visa', postedAt: new Date(2026, 8, 28, 12).getTime() };
  const queue = { list: vi.fn< native.CaptureQueue['list'] >().mockResolvedValueOnce([alert]).mockRejectedValue(new Error('unreadable')) };
  show(await dataFor(), queue);
  await openCapture(/1 card purchase to confirm/);
  fireEvent(document, new Event('visibilitychange'));
  expect((await screen.findByRole('status')).textContent).toBe("Couldn't refresh.");
});

it('shows one line for an empty Goals section and keeps a way to Goals', async () => {
  const data = await dataFor();
  show({ ...data, model: { ...data.model!, goalRows: [] } });
  const goals = screen.getByRole('region', { name: 'Goals' });
  expect(within(goals).getByText('No goals yet.')).toBeDefined();
  expect(within(goals).queryByRole('progressbar')).toBeNull();
  expect(within(goals).getByRole('link', { name: 'All goals' }).getAttribute('href')).toBe('/goals?month=2026-09');
});

it('on a phone, the first-run privacy line is short and the full sentence is behind Info', async () => {
  phone();
  const data = await dataFor();
  show({ ...data, model: { ...data.model!, accounts: [], history: { ...data.model!.history, hasAnyTransaction: false } } });
  expect(screen.getByText('Your data stays on this device.')).toBeDefined();
  expect(screen.queryByText(/Everything you enter stays/)).toBeNull();
  await userEvent.setup().click(screen.getByRole('button', { name: 'About your data' }));
  expect(screen.getByText(/Everything you enter stays on this device unless you choose to sync or use an AI provider/)).toBeDefined();
});

it('on a phone, an account with no transactions has no guidance line above its button', async () => {
  phone();
  const data = await dataFor();
  show({ ...data, model: { ...data.model!, history: { ...data.model!.history, hasAnyTransaction: false } } });
  expect(screen.queryByText(/Record your first transaction/)).toBeNull();
  expect(screen.getByRole('link', { name: 'Add your first transaction' })).toBeDefined();
});

it('leads with the net worth hero, then four quick actions, in the design-system order', async () => {
  show(await dataFor());
  const hero = screen.getByRole('link', { name: /Net worth/ });
  expect(hero.className).toContain('m-card--hero');
  expect(hero.getAttribute('href')).toBe('/net-worth');
  const tiles = within(screen.getByRole('navigation', { name: 'Quick actions' })).getAllByRole('link');
  expect(tiles.map((tile) => [tile.textContent, tile.getAttribute('href')])).toEqual([
    ['Add', '/add'], ['Budget', '/budget?month=2026-09'], ['Goals', '/goals?month=2026-09'], ['Reports', '/reports?month=2026-09'],
  ]);
  // One hero card on the screen, and the cards rise in order.
  expect(document.querySelectorAll('.m-card--hero')).toHaveLength(1);
  const indexes = [...document.querySelectorAll<HTMLElement>('.m-enter')].map((el) => Number(el.style.getPropertyValue('--i')));
  expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  expect(new Set(indexes).size).toBe(indexes.length);
});

it('shows where the money went: the three biggest categories, the rest as Other, exact amounts and shares', async () => {
  const data = await dataFor();
  const item = (id: string, label: string, amount: string) => ({ categoryId: id, label, value: usd(amount) });
  show({ ...data, model: { ...data.model!, spendingByCategory: [
    item('a', 'Rent', '500.00'), item('b', 'Groceries', '250.00'), item('c', 'Dining', '125.00'), item('d', 'Fuel', '75.00'), item('e', 'Gifts', '50.00'),
  ] } });
  const legend = within(screen.getByRole('list', { name: 'Spending by category' }));
  expect(legend.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
    'Rent$500.0050.00%', 'Groceries$250.0025.00%', 'Dining$125.0012.50%', 'Other$125.0012.50%',
  ]);
  expect(legend.getByRole('link', { name: 'Rent' }).getAttribute('href')).toContain('category=a');
  expect(legend.queryByRole('link', { name: 'Other' })).toBeNull();
});

it('says so when nothing was spent this month, and draws no ring', async () => {
  const data = await dataFor();
  show({ ...data, model: { ...data.model!, spendingByCategory: [] } });
  expect(screen.getByText('No cleared spending this month.')).toBeDefined();
  expect(document.querySelector('.m-home__donut')).toBeNull();
});

it('lays out the redesign header, money in and out, and your accounts with exact totals', async () => {
  const data = await dataFor();
  show(data);
  // The header: logo, then a bell and Settings on the right.
  expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('/settings');
  const bell = screen.getByRole('button', { name: /needs? you|Nothing needs you/ });
  expect(bell).toBeDefined();
  // Money in and out show the model's own month flow.
  const flow = screen.getByRole('link', { name: 'Money in and out this month' });
  expect(flow.getAttribute('href')).toBe('/reports?month=2026-09&view=flow');
  expect(screen.getByTestId('mobile-money-in').textContent).toBe(formatMoney(data.model!.monthFlow.income));
  expect(screen.getByTestId('mobile-money-out').textContent).toBe(formatMoney(data.model!.monthFlow.spending.abs()));
  // Your accounts: each group's total is the exact sum of its open accounts' balances.
  const groups = accountGroups(data.model!);
  expect(groups.length).toBeGreaterThan(0);
  const region = screen.getByRole('region', { name: 'Your accounts' });
  for (const group of groups) {
    const card = within(region).getByTestId(`mobile-accounts-${group.id}`);
    expect(card.textContent).toContain(group.title);
  }
  const bank = groups.find((group) => group.id === 'bank');
  if (bank !== undefined) {
    const expected = data.model!.accounts.filter((row) => !row.archived && ['checking', 'savings', 'cash'].includes(row.account.type))
      .reduce((sum, row) => sum.plus(row.currentBalance), Money.zero(data.model!.currency));
    expect(bank.total.equals(expected)).toBe(true);
  }
});

it('says plainly when the bell has nothing to show', async () => {
  const data = await dataFor();
  show({ ...data, model: { ...data.model!, budgetRows: [] } });
  await userEvent.click(screen.getByRole('button', { name: 'Nothing needs you' }));
  expect(screen.getByRole('status').textContent).toBe('Nothing needs you right now.');
});
