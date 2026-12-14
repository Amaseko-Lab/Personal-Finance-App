// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { createMemoryStore, type Store } from '../../store';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { ToastProvider } from '../../components/ui';
import { BillsPage, dueLine, historyLine } from '../../app/recurring/BillsPage';
import { billsModel, plusDays } from '../../app/recurring/bills-query';
import { confirmBill, undoConfirmBill } from '../../app/recurring/commands';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { createRecurringItem, type CreateRecurringItemInput } from '../../domain/recurring';
import type { CalendarDate } from '../../domain/ledger/calendar-date';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let stores: Store[] = [];
afterEach(async () => { cleanup(); vi.useRealTimers(); await Promise.all(stores.map((s) => s.close().catch(() => undefined))); stores = []; });

const bill = (over: Partial<CreateRecurringItemInput> = {}) => createRecurringItem({
  id: 'phone', accountId: 'chk', payee: 'Singtel mobile', amount: usd('-42.80'), frequency: 'monthly', nextDate: '2026-12-07', ...over,
});
const today = '2026-12-06' as CalendarDate;
const account = createAccount({ id: 'chk', name: 'Everyday', type: 'checking' });
const paid = (id: string, date: string, amount: string, memo = 'Singtel mobile') =>
  createTransaction({ id, accountId: 'chk', date, amount: usd(`-${amount}`), kind: 'expense', memo });

describe('billsModel', () => {
  const items = [
    bill(),
    bill({ id: 'rent', payee: 'Rent', amount: usd('-2300'), nextDate: '2026-12-08' }),
    bill({ id: 'power', payee: 'SP Group', amount: usd('-182.40'), nextDate: '2026-12-15' }),
    bill({ id: 'gym', payee: 'Anytime Fitness', amount: usd('-128'), nextDate: '2027-01-02' }),
    bill({ id: 'far', payee: 'Insurance', amount: usd('-900'), frequency: 'yearly', nextDate: '2027-03-01' }),
  ];
  const model = billsModel({ items, transactions: [paid('t1', '2026-12-01', '45.10'), paid('t2', '2026-11-07', '42.80'), paid('t3', '2026-10-07', '42.80')],
    accounts: [account], categories: [], today, currency: 'USD' });

  it('groups the next 30 days as this week, later this month and next month, and adds them up', () => {
    expect(model.groups.map((g) => [g.title, g.entries.map((e) => e.item.payee)])).toEqual([
      ['This week', ['Singtel mobile', 'Rent']],
      ['Later in December', ['SP Group']],
      ['January', ['Anytime Fitness']],
    ]);
    expect(model.count).toBe(4);
    expect(model.total.equals(usd('2653.20'))).toBe(true);
    expect(model.through).toBe('2027-01-05');
    expect(plusDays(today, 30)).toBe('2027-01-05');
  });

  it('lists a weekly bill on each of its dates, and only the earliest can be marked as paid', () => {
    const weekly = billsModel({ items: [bill({ id: 'w', payee: 'Cleaner', frequency: 'weekly', nextDate: '2026-12-04' })], transactions: [], accounts: [account], categories: [], today, currency: 'USD' });
    const entries = weekly.groups.flatMap((g) => g.entries);
    expect(entries.map((e) => e.date)).toEqual(['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25', '2027-01-01']);
    expect(entries.map((e) => e.payable)).toEqual([true, false, false, false, false]);
    expect(entries[0]!.inDays).toBe(-2);
  });

  it('finds this month\'s payments and each bill\'s history, newest first', () => {
    expect(model.paid.map((p) => p.transaction.id)).toEqual(['t1']);
    expect(historyLine(model.history.get('phone')!)).toBe('Last 3 payments: 45.10, 42.80, 42.80');
    expect(historyLine([])).toBe('No payments recorded for this bill yet.');
  });

  it('says when a bill is due, marking soon and missed ones', () => {
    const [first] = model.groups[0]!.entries;
    expect(dueLine(first!, 'Everyday')).toEqual({ text: 'Due 7 Dec · tomorrow · Everyday', soon: true });
    expect(dueLine(model.groups[1]!.entries[0]!, 'Everyday')).toEqual({ text: 'Due 15 Dec · Everyday', soon: false });
    expect(dueLine({ ...first!, inDays: -3 }, undefined).text).toBe('Due 7 Dec · missed 3 days ago');
  });
});

describe('undoConfirmBill', () => {
  it('removes the payment and puts the bill back, once', async () => {
    const store = await createMemoryStore();
    stores.push(store);
    await store.accounts.create(account);
    await store.recurringItems.save(bill());
    const before = (await store.recurringItems.get('phone'))!;
    const added = await confirmBill(store, 'phone', '2026-12-07');
    await undoConfirmBill(store, before, added.id);
    expect(await store.transactions.get(added.id)).toBeUndefined();
    expect((await store.recurringItems.get('phone'))?.nextDate).toBe('2026-12-07');
    await expect(undoConfirmBill(store, before, added.id)).rejects.toThrow(/nothing was undone/);
  });
});

describe('BillsPage', () => {
  it('shows the total, opens a bill to its history and marks it as paid', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 6, 9) });
    const store = await createMemoryStore();
    stores.push(store);
    await store.accounts.create(account);
    await store.recurringItems.save(bill());
    await store.recurringItems.save(bill({ id: 'rent', payee: 'Rent', amount: usd('-2300'), nextDate: '2026-12-20' }));
    render(<StoreProvider boot={() => Promise.resolve(store)}><MemoryRouter><ToastProvider>
      <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}><BillsPage /></StoreReady>
    </ToastProvider></MemoryRouter></StoreProvider>);
    expect(await screen.findByRole('heading', { level: 1, name: 'Upcoming bills' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Back to Home' }).getAttribute('href')).toBe('/');
    expect((await screen.findByTestId('bills-total')).textContent).toBe('$2,342.80');
    expect(screen.getByText('2 bills, up to 5 Jan')).toBeDefined();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Still to pay in the next 30 days', 'This week', 'Later in December']);
    const [row] = screen.getAllByTestId('bill-row');
    const toggle = within(row!).getByRole('button', { expanded: false });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(within(row!).getByText('No payments recorded for this bill yet.')).toBeDefined();
    fireEvent.click(within(row!).getByRole('button', { name: /^Mark Singtel mobile, .*, as paid$/ }));
    await waitFor(() => expect(screen.getByText('Singtel mobile marked as paid')).toBeDefined());
    await waitFor(() => expect(screen.getByTestId('bills-total').textContent).toBe('$2,300.00'));
    fireEvent.click(screen.getByRole('button', { name: 'Paid', pressed: false }));
    expect(within(screen.getByTestId('bill-paid')).getByText('Paid · 7 Dec')).toBeDefined();
  });
});
