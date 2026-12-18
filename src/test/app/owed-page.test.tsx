// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { createMemoryStore, type Store } from '../../store';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { ToastProvider } from '../../components/ui';
import { OwedPage, owedLine, reminderLabel } from '../../app/owed/OwedPage';
import { matchesFor, owedModel, MATCH_LIMIT } from '../../app/owed/owed-query';
import { localReminderMs, owedSentence, remindersToSchedule } from '../../app/owed/reminders';
import { deleteOwedItem, reopenOwedItem, saveOwedItem, settleOwedItem } from '../../app/owed/commands';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { createOwedItem, type CreateOwedItemInput } from '../../domain/owed';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let stores: Store[] = [];
afterEach(async () => { cleanup(); vi.useRealTimers(); await Promise.all(stores.map((s) => s.close().catch(() => undefined))); stores = []; });

const owed = (over: Partial<CreateOwedItemInput> = {}) => createOwedItem({
  id: 'sam', person: 'Sam', direction: 'owed_to_me', amount: usd('20'), createdOn: '2026-12-10', ...over,
});
const account = createAccount({ id: 'chk', name: 'Everyday', type: 'checking' });
const moneyIn = (id: string, date: string, amount: string, memo: string) =>
  createTransaction({ id, accountId: 'chk', date, amount: usd(amount), kind: 'income', memo });
const moneyOut = (id: string, date: string, amount: string, memo: string) =>
  createTransaction({ id, accountId: 'chk', date, amount: usd(`-${amount}`), kind: 'expense', memo });

describe('matchesFor', () => {
  it('finds money in for money owed to you: exact amounts first, then the person\'s name, newest first', () => {
    const found = matchesFor(owed(), [
      moneyIn('old', '2026-12-01', '20', 'Too early'),
      moneyIn('name', '2026-12-12', '15', 'PayNow from SAM'),
      moneyIn('exact', '2026-12-11', '20', 'Transfer'),
      moneyIn('exact2', '2026-12-14', '20', 'Transfer'),
      moneyIn('other', '2026-12-12', '15', 'Salary'),
      moneyOut('out', '2026-12-12', '20', 'Sam'),
    ], new Set());
    expect(found.map((t) => t.id)).toEqual(['exact2', 'exact', 'name']);
  });

  it('finds payments for money you owe, skips ones already linked, and keeps to the limit', () => {
    const item = owed({ direction: 'i_owe' });
    const txns = ['a', 'b', 'c', 'd', 'e'].map((id, i) => moneyOut(id, `2026-12-1${i}`, '20', 'PayNow'));
    expect(matchesFor(item, [...txns, moneyIn('in', '2026-12-12', '20', 'Sam')], new Set(['e'])).map((t) => t.id)).toEqual(['d', 'c', 'b', 'a']);
    expect(matchesFor(item, txns, new Set())).toHaveLength(MATCH_LIMIT);
  });
});

describe('owedModel', () => {
  it('adds up what is still owed each way and leaves settled items out', () => {
    const items = [
      owed(),
      owed({ id: 'kim', person: 'Kim', amount: usd('12.50') }),
      owed({ id: 'lee', person: 'Lee', direction: 'i_owe', amount: usd('8') }),
      owed({ id: 'done', person: 'Ana', amount: usd('99'), settledOn: '2026-12-11', settledTransactionId: 't1' }),
    ];
    const model = owedModel(items, [moneyIn('t1', '2026-12-11', '99', 'Ana')], 'USD');
    expect(model.owedToMe.equals(usd('32.50'))).toBe(true);
    expect(model.iOwe.equals(usd('8'))).toBe(true);
    expect(model.open.map((i) => i.id)).toEqual(['sam', 'kim', 'lee']);
    expect(model.settled.map((i) => i.id)).toEqual(['done']);
    expect(model.linked.get('t1')?.memo).toBe('Ana');
    expect(model.matches.get('kim')).toEqual([]);
  });
});

describe('reminders', () => {
  it('reads a reminder as local time and words it as one sentence', () => {
    expect(localReminderMs('2026-12-21T09:30')).toBe(new Date(2026, 11, 21, 9, 30).getTime());
    expect(owedSentence(owed())).toBe('Sam owes you $20.00');
    expect(owedSentence(owed({ direction: 'i_owe' }))).toBe('You owe Sam $20.00');
    expect(reminderLabel('2026-12-21T09:00')).toBe('21 Dec, 9:00 am');
  });

  it('schedules only open reminders still to come, soonest first', () => {
    const now = new Date(2026, 11, 18, 12).getTime();
    const scheduled = remindersToSchedule([
      owed({ id: 'late', remindAt: '2026-12-25T09:00', note: 'Dinner' }),
      owed({ id: 'soon', person: 'Kim', direction: 'i_owe', remindAt: '2026-12-19T08:00' }),
      owed({ id: 'past', remindAt: '2026-12-18T09:00' }),
      owed({ id: 'none' }),
      owed({ id: 'settled', remindAt: '2026-12-30T09:00', settledOn: '2026-12-17' }),
    ], now);
    expect(scheduled).toEqual([
      { id: 'soon', at: new Date(2026, 11, 19, 8).getTime(), title: 'You owe Kim $20.00', body: 'Tap to open Money owed.' },
      { id: 'late', at: new Date(2026, 11, 25, 9).getTime(), title: 'Sam owes you $20.00', body: 'Dinner' },
    ]);
  });

  it('says on each row when the reminder is, or that it passed', () => {
    const now = new Date(2026, 11, 18, 12).getTime();
    expect(owedLine(owed({ remindAt: '2026-12-21T09:00' }), now)).toEqual({ text: 'Reminder 21 Dec, 9:00 am', passed: false });
    expect(owedLine(owed({ remindAt: '2026-12-17T09:00' }), now)).toEqual({ text: 'Reminded 17 Dec, 9:00 am', passed: true });
    expect(owedLine(owed({ note: 'Lunch' }), now).text).toBe('Lunch');
    expect(owedLine(owed(), now).text).toBe('No reminder');
    expect(owedLine(owed({ settledOn: '2026-12-15' }), now).text).toBe('Settled 15 Dec');
  });
});

describe('owed commands', () => {
  it('settles once, reopens, and deletes', async () => {
    const store = await createMemoryStore();
    stores.push(store);
    await saveOwedItem(store, owed());
    const before = await settleOwedItem(store, 'sam', '2026-12-18', 'paynow');
    expect(before.settledOn).toBeUndefined();
    expect(await store.owedItems.get('sam')).toMatchObject({ settledOn: '2026-12-18', settledTransactionId: 'paynow' });
    await expect(settleOwedItem(store, 'sam', '2026-12-18')).rejects.toThrow(/already settled or removed/);
    await reopenOwedItem(store, 'sam');
    expect((await store.owedItems.get('sam'))?.settledOn).toBeUndefined();
    await deleteOwedItem(store, 'sam');
    expect(await store.owedItems.get('sam')).toBeUndefined();
  });
});

function renderPage(store: Store): void {
  render(<StoreProvider boot={() => Promise.resolve(store)}><MemoryRouter><ToastProvider>
    <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}><OwedPage /></StoreReady>
  </ToastProvider></MemoryRouter></StoreProvider>);
}

describe('OwedPage', () => {
  it('adds money someone owes, then settles it with the matching money in', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 18, 9) });
    const store = await createMemoryStore();
    stores.push(store);
    await store.accounts.create(account);
    await store.transactions.create(moneyIn('paynow', '2026-12-18', '20', 'PayNow from Sam'));
    renderPage(store);
    expect(await screen.findByRole('heading', { level: 1, name: 'Money owed' })).toBeDefined();
    expect(await screen.findByText(/Nothing owed right now/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Add money owed' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'They owe me', pressed: true })).toBeDefined();
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Sam' } });
    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '20' } });
    expect((within(dialog).getByLabelText('Remind me on') as HTMLInputElement).value).toBe('2026-12-25');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));

    await waitFor(() => expect(screen.getByTestId('owed-to-me').textContent).toBe('$20.00'));
    expect(screen.getByTestId('i-owe').textContent).toBe('$0.00');
    const saved = (await store.owedItems.list())[0]!;
    expect(saved.remindAt).toBe('2026-12-25T09:00');
    const [row] = screen.getAllByTestId('owed-row');
    expect(within(row!).getByText('Reminder 25 Dec, 9:00 am')).toBeDefined();

    fireEvent.click(within(row!).getByRole('button', { expanded: false }));
    expect(within(row!).getByText('Money in that could be this:')).toBeDefined();
    fireEvent.click(within(row!).getByRole('button', { name: 'Settle with 18 Dec · PayNow from Sam, $20.00' }));
    await waitFor(() => expect(screen.getByText('Sam marked as settled')).toBeDefined());
    await waitFor(() => expect(screen.getByTestId('owed-to-me').textContent).toBe('$0.00'));
    expect((await store.owedItems.get(saved.id))?.settledTransactionId).toBe('paynow');

    fireEvent.click(screen.getByRole('button', { name: 'Settled', pressed: false }));
    const settledRow = screen.getAllByTestId('owed-row')[0]!;
    expect(within(settledRow).getByText('Settled 18 Dec')).toBeDefined();
    fireEvent.click(within(settledRow).getByRole('button', { expanded: false }));
    expect(within(settledRow).getByText('Paid with 18 Dec · PayNow from Sam.')).toBeDefined();
  });

  it('marks money you owe as settled and puts it back with Undo', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 18, 9) });
    const store = await createMemoryStore();
    stores.push(store);
    await store.accounts.create(account);
    await store.owedItems.save(owed({ id: 'kim', person: 'Kim', direction: 'i_owe', amount: usd('12.50') }));
    renderPage(store);
    await waitFor(() => expect(screen.getByTestId('i-owe').textContent).toBe('$12.50'));
    expect(screen.getAllByRole('heading', { level: 2, name: 'You owe' })).toHaveLength(2);
    const [row] = screen.getAllByTestId('owed-row');
    fireEvent.click(within(row!).getByRole('button', { expanded: false }));
    fireEvent.click(within(row!).getByRole('button', { name: 'Mark Kim, $12.50, as settled' }));
    await waitFor(() => expect(screen.getByTestId('i-owe').textContent).toBe('$0.00'));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.getByTestId('i-owe').textContent).toBe('$12.50'));
    expect((await store.owedItems.get('kim'))?.settledOn).toBeUndefined();
  });
});
