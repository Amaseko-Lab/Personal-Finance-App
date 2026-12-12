// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { createMemoryStore, type Store } from '../../store';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { ToastProvider } from '../../components/ui';
import { confirmBill, skipBill } from '../../app/recurring/commands';
import { UpcomingBillsList } from '../../app/recurring/UpcomingBills';
import { seedFromTransaction } from '../../app/recurring/RecurringItemDialog';
import { TransactionForm } from '../../app/transactions/TransactionForm';
import { loadOverview } from '../../app/overview/query';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createCategory } from '../../domain/categorization/category';
import { Money } from '../../domain/money/money';
import { createRecurringItem, type CreateRecurringItemInput } from '../../domain/recurring';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let stores: Store[] = [];
afterEach(async () => { cleanup(); vi.useRealTimers(); await Promise.all(stores.map((s) => s.close().catch(() => undefined))); stores = []; });

async function seeded(): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'housing', name: 'Housing' }));
  await store.transactions.create(createTransaction({ id: 'open', accountId: 'chk', date: '2026-10-01', amount: usd('3000'), kind: 'openingBalance' }));
  return store;
}

const bill = (over: Partial<CreateRecurringItemInput> = {}) => createRecurringItem({
  id: 'rent', accountId: 'chk', payee: 'Rent', amount: usd('-1500'), categoryId: 'housing', frequency: 'monthly', nextDate: '2026-10-31', ...over,
});

describe('confirmBill / skipBill', () => {
  it('confirming adds one categorized expense and moves the bill on, in one write', async () => {
    const store = await seeded();
    await store.recurringItems.save(bill());
    const added = await confirmBill(store, 'rent', '2026-10-31');
    expect(added).toMatchObject({ accountId: 'chk', date: '2026-10-31', kind: 'expense', status: 'cleared', categoryId: 'housing', memo: 'Rent' });
    expect(added.amount.equals(usd('-1500'))).toBe(true);
    expect(await store.transactions.get(added.id)).toEqual(added);
    expect(await store.categorizationProvenance.get(added.id)).toMatchObject({ categoryId: 'housing', origin: 'manual' });
    expect((await store.recurringItems.get('rent'))?.nextDate).toBe('2026-11-30');
    expect((await store.recurringItems.get('rent'))?.dayOfMonth).toBe(31);
  });

  it('a second confirm of the same date adds nothing', async () => {
    const store = await seeded();
    await store.recurringItems.save(bill());
    await confirmBill(store, 'rent', '2026-10-31');
    await expect(confirmBill(store, 'rent', '2026-10-31')).rejects.toThrow(/already confirmed, skipped or stopped/);
    expect((await store.transactions.list()).filter((t) => t.kind === 'expense')).toHaveLength(1);
    expect((await store.recurringItems.get('rent'))?.nextDate).toBe('2026-11-30');
  });

  it('skipping moves the bill on without touching the ledger; a stopped bill cannot be confirmed', async () => {
    const store = await seeded();
    await store.recurringItems.save(bill({ categoryId: undefined }));
    const before = await store.transactions.list();
    await skipBill(store, 'rent', '2026-10-31');
    expect((await store.recurringItems.get('rent'))?.nextDate).toBe('2026-11-30');
    expect(await store.transactions.list()).toEqual(before);
    await store.recurringItems.delete('rent');
    await expect(confirmBill(store, 'rent', '2026-11-30')).rejects.toThrow(/stopped/);
    expect(await store.transactions.list()).toEqual(before);
  });
});

describe('Overview model', () => {
  it('carries the bills still to pay for the current month only', async () => {
    const store = await seeded();
    await store.recurringItems.save(bill());
    await store.recurringItems.save(bill({ id: 'gym', payee: 'Gym', amount: usd('-10.50'), categoryId: undefined, frequency: 'weekly', nextDate: '2026-11-04' }));
    const now = await loadOverview(store, '2026-11', { today: '2026-11-03' });
    expect(now.upcomingBills?.bills.map((b) => [b.item.id, b.dates.length, b.isDue])).toEqual([['rent', 2, true], ['gym', 4, false]]);
    expect(now.upcomingBills?.stillToPay.toDecimalString()).toBe('3042.00');
    expect(now.categories.map((c) => c.id)).toEqual(['housing']);
    expect((await loadOverview(store, '2026-10', { today: '2026-11-03' })).upcomingBills).toBeNull();
    expect((await loadOverview(store, '2026-12', { today: '2026-11-03' })).upcomingBills).toBeNull();
  });
});

async function renderBills(store: Store, today = '2026-11-03'): Promise<void> {
  const model = await loadOverview(store, today.slice(0, 7), { today });
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter>
        <ToastProvider>
          <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}>
            <UpcomingBillsList bills={model.upcomingBills!} accounts={model.accounts.map((r) => r.account)} categories={model.categories} />
          </StoreReady>
        </ToastProvider>
      </MemoryRouter>
    </StoreProvider>,
  );
  await screen.findByText('Still to pay this month');
}

describe('UpcomingBillsList', () => {
  it('confirms a due bill into the ledger only when asked', async () => {
    const store = await seeded();
    await store.recurringItems.save(bill());
    await renderBills(store);
    expect(screen.getByTestId('bills-still-to-pay').textContent).toBe('$3,000.00');
    const row = screen.getAllByTestId('upcoming-bill')[0]!;
    expect(row.textContent).toContain('Due');
    expect(row.textContent).toContain('and 1 more this month');
    expect((await store.transactions.list()).filter((t) => t.kind === 'expense')).toEqual([]);
    fireEvent.click(within(row).getByRole('button', { name: /^Confirm Rent/ }));
    await screen.findByText(/Added “Rent” .* to your transactions\./);
    expect((await store.transactions.list()).filter((t) => t.kind === 'expense').map((t) => t.date)).toEqual(['2026-10-31']);
    expect((await store.recurringItems.get('rent'))?.nextDate).toBe('2026-11-30');
  });

  it('on phone Home rows, the payee and its due line are one Edit button with the due line as its description', async () => {
    const store = await seeded();
    await store.recurringItems.save(bill({ id: 'water', payee: 'Water', nextDate: '2026-11-20', dayOfMonth: 20 }));
    const model = await loadOverview(store, '2026-11', { today: '2026-11-03' });
    render(
      <StoreProvider boot={() => Promise.resolve(store)}>
        <MemoryRouter>
          <ToastProvider>
            <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}>
              <UpcomingBillsList variant="rows" bills={model.upcomingBills!} accounts={model.accounts.map((r) => r.account)} categories={model.categories} />
            </StoreReady>
          </ToastProvider>
        </MemoryRouter>
      </StoreProvider>,
    );
    const edit = await screen.findByRole('button', { name: 'Edit Water' });
    expect(edit.textContent).toBe('WaterDue Fri, 20 Nov · Checking');
    expect(document.getElementById(edit.getAttribute('aria-describedby')!)?.textContent).toBe('Due Fri, 20 Nov · Checking');
    expect(edit.classList.contains('upcoming-bills__payee')).toBe(true);
  });

  it('offers no Confirm before a bill is due, and skips without adding', async () => {
    const store = await seeded();
    await store.recurringItems.save(bill({ id: 'later', payee: 'Phone', nextDate: '2026-11-20', dayOfMonth: 20 }));
    await store.recurringItems.save(bill({ id: 'due', payee: 'Water', nextDate: '2026-11-02', dayOfMonth: 2 }));
    await renderBills(store);
    const [water, phone] = screen.getAllByTestId('upcoming-bill');
    expect(within(phone!).queryByRole('button', { name: /Confirm/ })).toBeNull();
    fireEvent.click(within(water!).getByRole('button', { name: /^Skip Water/ }));
    await screen.findByText(/Skipped “Water” .*Nothing was added\./);
    expect((await store.transactions.list()).filter((t) => t.kind === 'expense')).toEqual([]);
    expect((await store.recurringItems.get('due'))?.nextDate).toBe('2026-12-02');
  });

  it('adds a bill from scratch, checking each field first', async () => {
    const store = await seeded();
    await renderBills(store);
    expect(screen.getByText(/No repeating bills yet/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Add a repeating bill' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a repeating bill' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add bill' }));
    expect(within(dialog).getByText(/Enter who you pay/)).toBeDefined();
    expect(within(dialog).getByText(/Enter the amount without a sign, such as/)).toBeDefined();
    fireEvent.change(within(dialog).getByLabelText('Payee'), { target: { value: 'Streaming' } });
    fireEvent.change(within(dialog).getByLabelText('Amount', { exact: false }), { target: { value: '12.99' } });
    fireEvent.change(within(dialog).getByLabelText('How often', { exact: false }), { target: { value: 'yearly' } });
    fireEvent.change(within(dialog).getByLabelText('Next date'), { target: { value: '2027-02-28' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add bill' }));
    await screen.findByText(/“Streaming” now repeats yearly/);
    const [saved] = await store.recurringItems.list();
    expect(saved).toMatchObject({ payee: 'Streaming', accountId: 'chk', frequency: 'yearly', nextDate: '2027-02-28', dayOfMonth: 28 });
    expect(saved?.amount.equals(usd('-12.99'))).toBe(true);
    expect(saved?.categoryId).toBeUndefined();
  });

  it('edits a bill keeping its day, and stops it after a confirmation', async () => {
    const store = await seeded();
    await store.recurringItems.save(bill({ nextDate: '2026-11-30', dayOfMonth: 31 }));
    await renderBills(store);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Rent' }));
    let dialog = await screen.findByRole('dialog', { name: 'Edit repeating bill' });
    fireEvent.change(within(dialog).getByLabelText('Amount', { exact: false }), { target: { value: '1550' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Saved “Rent”.');
    expect(await store.recurringItems.get('rent')).toMatchObject({ nextDate: '2026-11-30', dayOfMonth: 31 });
    expect((await store.recurringItems.get('rent'))?.amount.equals(usd('-1550'))).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Edit Rent' }));
    dialog = await screen.findByRole('dialog', { name: 'Edit repeating bill' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop repeating' }));
    const confirm = await screen.findByRole('alertdialog', { name: /Stop repeating “Rent”/ });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Stop repeating' }));
    await screen.findByText(/Stopped “Rent”/);
    expect(await store.recurringItems.list()).toEqual([]);
  });
});

describe('Make repeating', () => {
  const expense = createTransaction({ id: 'e', accountId: 'chk', date: '2026-01-31', amount: usd('-1500'), kind: 'expense', categoryId: 'housing', memo: 'Rent' });
  const accounts = [createAccount({ id: 'chk', name: 'Checking', type: 'checking' })];

  it('is offered on an unsplit expense only', () => {
    const onMakeRepeating = vi.fn();
    const { unmount } = render(<TransactionForm accounts={accounts} editing={expense} onCancel={vi.fn()} onSubmit={vi.fn()} onMakeRepeating={onMakeRepeating} />);
    fireEvent.click(screen.getByRole('button', { name: 'Make repeating' }));
    expect(onMakeRepeating).toHaveBeenCalledOnce();
    unmount();
    const salary = createTransaction({ id: 'i', accountId: 'chk', date: '2026-01-31', amount: usd('2000'), kind: 'income' });
    render(<TransactionForm accounts={accounts} editing={salary} onCancel={vi.fn()} onSubmit={vi.fn()} onMakeRepeating={onMakeRepeating} />);
    expect(screen.queryByRole('button', { name: 'Make repeating' })).toBeNull();
  });

  it('starts a monthly bill one month after the transaction, on its day', () => {
    expect(seedFromTransaction(expense)).toEqual({
      payee: 'Rent', amount: '1500.00', accountId: 'chk', categoryId: 'housing', frequency: 'monthly', nextDate: '2026-02-28', dayOfMonth: 31,
    });
  });
});
