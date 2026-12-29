// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { MobileHome, accountGroups, budgetLine, confirmTotal, monthHeading, plainAmount } from '../../app/overview/MobileHome';
import { sparklinePath } from '../../app/overview/HomeParts';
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
function Where() { const location = useLocation(); return <output data-testid="location">{location.pathname}:{JSON.stringify(location.state)}</output>; }
const coffee = { id: '1', source: 'wallet' as const, packageName: 'com.google.android.apps.walletnfcrel', title: 'Coffee shop', text: 'SGD9.57 with DBS Visa', postedAt: new Date(2026, 8, 28, 12).getTime() };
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

it('opens like the approved board: the mark and the greeting as the title, with no bell and no Settings button', async () => {
  show(await dataFor());
  const title = screen.getByRole('heading', { level: 1 });
  expect(title.textContent).toMatch(/^Home\. Good (morning|afternoon|evening)$/);
  // "Home" is for screen readers; the greeting is what shows.
  expect(within(title).getByText('Home.').className).toBe('meridian-visually-hidden');
  expect(screen.queryByRole('button', { name: /needs? you/ })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull();
  // The month picker, Left to spend, Recent, Goals and quick actions are not on the board's Home.
  expect(screen.queryByRole('button', { name: /Choose month/ })).toBeNull();
  expect(screen.queryByRole('navigation', { name: 'Quick actions' })).toBeNull();
  for (const name of ['Left to spend', 'Recent', 'Goals', 'Needs attention']) expect(screen.queryByRole('region', { name })).toBeNull();
});

it('leads with the net worth hero, then the month, accounts and bills, rising in order', async () => {
  const data = await dataFor();
  show(data);
  const hero = screen.getByRole('region', { name: 'Net worth' });
  expect(hero.className).toContain('m-card--hero');
  expect(within(hero).getByTestId('net-worth').textContent).toBe(formatMoney(data.model!.monthEndNetWorth));
  expect(within(hero).getByRole('link', { name: 'Open net worth graph' }).getAttribute('href')).toBe('/net-worth');
  expect(within(hero).getByRole('link', { name: 'Net worth trend, open graph' }).getAttribute('href')).toBe('/net-worth');
  // The eye sits beside the figure, as on the board.
  expect(within(hero).getByTestId('net-worth').closest('.m-home__figure-row')!.contains(within(hero).getByRole('button', { name: 'Hide balances' }))).toBe(true);
  const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
  expect(headings.slice(0, 3)).toEqual(['Net worth', 'September 2026', 'Your accounts']);
  expect(document.querySelectorAll('.m-card--hero')).toHaveLength(1);
  const indexes = [...document.querySelectorAll<HTMLElement>('.m-enter')].map((el) => Number(el.style.getPropertyValue('--i')));
  expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  expect(new Set(indexes).size).toBe(indexes.length);
});

it('draws the trend line from the history, and none with a single point', async () => {
  const data = await dataFor();
  const series = data.model!.netWorthHistory;
  const path = sparklinePath(series)!;
  expect(path.startsWith('M 0.0 ')).toBe(true);
  expect(path.match(/ C /g)).toHaveLength(series.points.length - 1);
  expect(path.endsWith(', 300.0 ' + path.split(' ').at(-1))).toBe(true);
  expect(sparklinePath({ ...series, points: series.points.slice(0, 1) })).toBeNull();
});

it('says the month\'s change with an arrow, the exact amount and its share of last month\'s net worth', async () => {
  const data = await dataFor();
  const series = { ...data.model!.netWorthHistory, points: [
    { ...data.model!.netWorthHistory.points[0]!, value: usd('1000.00'), change: usd('0.00') },
    { ...data.model!.netWorthHistory.points[0]!, value: usd('1010.00'), change: usd('10.00') },
  ] };
  show({ ...data, model: { ...data.model!, netWorthHistory: series } });
  expect(screen.getByTestId('net-worth-change').textContent).toBe('▲ +$10.00 (+1.00%)this month');
  expect(screen.getByTestId('net-worth-change').querySelector('.m-home__change-value--positive')).not.toBeNull();
});

it('keeps a negative net worth neutral', async () => {
  const data = await dataFor();
  show({ ...data, model: { ...data.model!, monthEndNetWorth: usd('-123.45') } });
  expect(screen.getByTestId('net-worth').textContent).toBe('−$123.45');
  expect(screen.getByTestId('net-worth').style.color).toBe('');
});

it('hides every balance on Home behind the eye, and keeps the choice on this device', async () => {
  window.localStorage.removeItem('meridian.home.hide-balances.v1');
  const view = show(await dataFor());
  const eye = screen.getByRole('button', { name: 'Hide balances' });
  expect(eye.getAttribute('aria-pressed')).toBe('false');
  await userEvent.click(eye);
  expect(eye.getAttribute('aria-pressed')).toBe('true');
  for (const id of ['net-worth', 'mobile-money-in', 'mobile-money-out']) expect(screen.getByTestId(id).textContent).toBe('••••••');
  expect(within(screen.getByRole('region', { name: 'Your accounts' })).queryByText(/\$/)).toBeNull();
  view.unmount();
  show(await dataFor());
  expect(screen.getByRole('button', { name: 'Hide balances' }).getAttribute('aria-pressed')).toBe('true');
  await userEvent.click(screen.getByRole('button', { name: 'Hide balances' }));
  expect(window.localStorage.getItem('meridian.home.hide-balances.v1')).toBe('0');
});

it('names the month in progress "so far", and a past month by name and year', () => {
  expect(monthHeading('2026-12', new Date(2026, 11, 12))).toBe('December so far');
  expect(monthHeading('2026-09', new Date(2026, 11, 12))).toBe('September 2026');
});

it('shows money in and out with exact totals, the budget line, and your accounts as rows', async () => {
  const data = await dataFor();
  show(data);
  expect(screen.getByRole('link', { name: 'September details' }).getAttribute('href')).toBe('/reports?month=2026-09&view=flow');
  const month = screen.getByRole('region', { name: 'September 2026' });
  expect(within(month).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/reports?month=2026-09&view=flow', '/reports?month=2026-09&view=flow']);
  expect(screen.getByTestId('mobile-money-in').textContent).toBe(formatMoney(data.model!.monthFlow.income));
  expect(screen.getByTestId('mobile-money-out').textContent).toBe(formatMoney(data.model!.monthFlow.spending.abs()));
  const region = screen.getByRole('region', { name: 'Your accounts' });
  // The board has no manage button here: accounts are managed from More, Settings.
  expect(within(region).queryByRole('link', { name: 'Manage accounts' })).toBeNull();
  const groups = accountGroups(data.model!);
  expect(groups.length).toBeGreaterThan(0);
  for (const group of groups) {
    const row = within(region).getByTestId(`mobile-accounts-${group.id}`);
    expect(row.textContent).toContain(group.title);
    expect(row.textContent).toContain(group.caption);
    expect(row.textContent).toContain(formatMoney(group.total));
  }
  const bank = groups.find((group) => group.id === 'bank');
  if (bank !== undefined) {
    const expected = data.model!.accounts.filter((row) => !row.archived && ['checking', 'savings', 'cash'].includes(row.account.type))
      .reduce((sum, row) => sum.plus(row.currentBalance), Money.zero(data.model!.currency));
    expect(bank.total.equals(expected)).toBe(true);
    expect(bank.caption).toBe(`${bank.count} ${bank.count === 1 ? 'account' : 'accounts'} · available`);
  }
});

it('says how much budget is left, how much is used and whether spending is on track for the day', () => {
  const pulse = (spent: string, available: string) => ({
    assigned: usd(available), available: usd(available), spent: usd(spent), remaining: usd(available).minus(usd(spent)),
    usedBp: (usd(spent).minorUnits * 10_000n) / usd(available).minorUnits, overspentCount: 0, categoryCount: 1,
  });
  expect(budgetLine(pulse('486.30', '2000.00'), '2026-12', new Date(2026, 11, 6))).toEqual({ usedPercent: 24, over: false, status: 'Spending ahead of pace · day 6 of 31' });
  expect(budgetLine(pulse('300.00', '2000.00'), '2026-12', new Date(2026, 11, 6))).toEqual({ usedPercent: 15, over: false, status: 'On track · day 6 of 31' });
  expect(budgetLine(pulse('2100.00', '2000.00'), '2026-12', new Date(2026, 11, 6))).toEqual({ usedPercent: 100, over: true, status: 'Over budget · day 6 of 31' });
  expect(budgetLine(pulse('300.00', '2000.00'), '2026-09', new Date(2026, 11, 6))?.status).toBe('Within budget');
  expect(budgetLine({ ...pulse('0.00', '1.00'), available: usd('0.00'), usedBp: null }, '2026-12', new Date(2026, 11, 6))).toBeNull();
  expect(plainAmount(usd('2000.00'))).toBe('2,000');
  expect(plainAmount(usd('1234567.50'))).toBe('1,234,567.50');
});

it('draws the budget bar for the month, and hides its amounts behind the eye', async () => {
  window.localStorage.removeItem('meridian.home.hide-balances.v1');
  const data = await dataFor();
  const pulse = { ...data.model!.budgetPulse, available: usd('2000.00'), spent: usd('486.30'), remaining: usd('1513.70'), usedBp: 2431n };
  show({ ...data, model: { ...data.model!, budgetPulse: pulse } });
  const line = screen.getByTestId('mobile-budget');
  expect(line.textContent).toContain('$1,513.70 left of 2,000');
  expect(within(line).getByRole('img', { name: '24% of budget used' })).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'Hide balances' }));
  expect(line.textContent).not.toMatch(/\d,\d{3}/);
  await userEvent.click(screen.getByRole('button', { name: 'Hide balances' }));
});

it('lists bills coming up with a letter, the due day and the account, and the exact amount', async () => {
  const data = await dataFor();
  const account = data.model!.accounts[0]!.account;
  const item = { id: 'b1', accountId: account.id, payee: 'Singtel mobile', amount: usd('-42.80'), frequency: 'monthly' as const,
    nextDate: '2026-09-30' as never, dayOfMonth: 30 };
  show({ ...data, model: { ...data.model!, upcomingBills: { bills: [{ item, dates: [item.nextDate], isDue: false, toPay: usd('42.80') }], later: [], stillToPay: usd('42.80') } } });
  const region = screen.getByRole('region', { name: 'Coming up' });
  expect(within(region).getByRole('link', { name: 'See all upcoming bills' }).getAttribute('href')).toBe('/bills');
  const [row] = within(region).getAllByTestId('upcoming-bill');
  expect(row!.textContent).toBe(`SSingtel mobileDue Wed, 30 Sep · ${account.name}$42.80`);
  expect(within(row!).getByRole('button', { name: 'Edit Singtel mobile' })).toBeDefined();
});

it('hides an empty native queue, then shows one compact card at the top that opens the review', async () => {
  vi.spyOn(native, 'isNativeApp').mockReturnValue(true);
  const queue = { list: vi.fn< native.CaptureQueue['list'] >().mockResolvedValueOnce([]).mockResolvedValue([coffee]) };
  render(<MemoryRouter><MobileHome data={await dataFor()} queue={queue} /><Where /></MemoryRouter>);
  await waitFor(() => expect(queue.list).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('link', { name: /to confirm/ })).toBeNull();
  fireEvent(document, new Event('visibilitychange'));
  const card = await screen.findByRole('link', { name: /to confirm/ });
  expect(card.textContent!.replace(/\s/g, ' ')).toBe('C1 purchase to confirmFrom bank alerts · SGD 9.57');
  // It comes first on Home, above the net worth hero.
  expect(card.compareDocumentPosition(screen.getByRole('region', { name: 'Net worth' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(card);
  expect(screen.getByTestId('location').textContent).toBe('/transactions:{"openCapturedSpending":true}');
});

it('groups captured alerts, counts the purchases, adds their total and shows up to three letters', async () => {
  vi.spyOn(native, 'isNativeApp').mockReturnValue(true);
  const queue = { list: vi.fn(async () => [coffee,
    { ...coffee, id: 'bank', source: 'dbs' as const, packageName: 'com.dbs.sg.dbsmbanking', title: 'DBS', text: 'A card txn of SGD9.57 from DBS/POSB card ending 1702 to Coffee shop on 28 Sep 12:00 (SGT).' },
    { ...coffee, id: 'older', title: 'Earlier shop', text: 'SGD10.00 with DBS Visa', postedAt: coffee.postedAt - 86400000 },
    { ...coffee, id: 'marketing', text: 'Welcome to Wallet' },
  ]) };
  show(await dataFor(), queue);
  const card = await screen.findByRole('link', { name: /to confirm/ });
  expect(card.textContent!.replace(/\s/g, ' ')).toBe('CE2 purchases to confirmFrom bank alerts · SGD 19.57');
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  expect(queue.list).toHaveBeenCalledOnce();
});

it('leaves the total out when the alerts do not agree on a currency', () => {
  const purchase = (total: string, currency?: string) => ({ alerts: [], date: '2026-09-28' as never, postedAt: 0, parsed: { total, ...(currency !== undefined ? { currency } : {}) } });
  expect(confirmTotal([purchase('9.57', 'SGD'), purchase('1.00', 'SGD')])?.toDecimalString()).toBe('10.57');
  expect(confirmTotal([purchase('9.57', 'SGD'), purchase('1.00', 'USD')])).toBeNull();
  expect(confirmTotal([purchase('9.57')])).toBeNull();
});

it('leaves the total out when one of the alerts is money received', () => {
  const purchase = (total: string, direction?: 'in') => ({ alerts: [], date: '2026-09-28' as never, postedAt: 0, parsed: { total, currency: 'SGD', ...(direction !== undefined ? { direction } : {}) } });
  expect(confirmTotal([purchase('9.57'), purchase('1.00', 'in')])).toBeNull();
});

it('says it could not refresh when a later read of the capture queue fails', async () => {
  vi.spyOn(native, 'isNativeApp').mockReturnValue(true);
  const queue = { list: vi.fn< native.CaptureQueue['list'] >().mockResolvedValueOnce([coffee]).mockRejectedValue(new Error('unreadable')) };
  show(await dataFor(), queue);
  await screen.findByRole('link', { name: /to confirm/ });
  fireEvent(document, new Event('visibilitychange'));
  expect((await screen.findByRole('status')).textContent).toBe("Couldn't refresh.");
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
  expect(screen.queryByRole('region', { name: 'Net worth' })).toBeNull();
});

it('shows a first transaction action for an account with no transactions', async () => {
  const data = await dataFor();
  show({ ...data, model: { ...data.model!, history: { ...data.model!.history, hasAnyTransaction: false } } });
  expect(screen.getByText('Your account is ready')).toBeDefined();
  expect(screen.getByRole('link', { name: 'Add your first transaction' })).toBeDefined();
  expect(screen.queryByRole('region', { name: 'Net worth' })).toBeNull();
});

it('never reads the native queue on the web', async () => {
  vi.spyOn(native, 'isNativeApp').mockReturnValue(false);
  const queue = { list: vi.fn(async () => []) };
  show(await dataFor(), queue);
  expect(queue.list).not.toHaveBeenCalled();
  expect(screen.queryByText(/to confirm/)).toBeNull();
});

const phone = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));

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

