// @vitest-environment jsdom
/**
 * Budget on a phone (issue 146): each category is one tappable row, and the
 * amount, last month's quick fills and the month-end choice live in a sheet.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { BudgetRoute } from '../../app/budget/BudgetRoute';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { ToastProvider } from '../../components/ui';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { month } from '../../domain/budget/month';
import { Money } from '../../domain/money/money';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

let stores: Store[] = [];

beforeEach(() => {
  // vaul captures the pointer on the sheet; jsdom has no pointer capture.
  Element.prototype.setPointerCapture ??= () => {};
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {},
  }));
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await Promise.all(stores.map((s) => s.close().catch(() => undefined)));
  stores = [];
});

/** February: Food $80.00 budgeted, $70.00 spent. March: $30.00 spent on Food, nothing budgeted. */
async function mountBudget(march?: string): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
  await store.categories.create(createCategory({ id: 'fun', name: 'Fun' }));
  await store.transactions.saveMany([
    createTransaction({ id: 'in', accountId: 'chk', date: '2026-02-01', amount: usd('1000.00'), kind: 'income', status: 'cleared' }),
    createTransaction({ id: 'feb', accountId: 'chk', date: '2026-02-10', amount: usd('-70.00'), kind: 'expense', status: 'cleared', categoryId: 'food' }),
    createTransaction({ id: 'mar', accountId: 'chk', date: '2026-03-05', amount: usd('-30.00'), kind: 'expense', status: 'cleared', categoryId: 'food', memo: 'Lunch' }),
  ]);
  await store.budgetAssignments.upsert(createBudgetAssignment({ month: '2026-02', categoryId: 'food', assigned: usd('80.00'), rollover: 'none' }));
  if (march !== undefined) {
    await store.budgetAssignments.upsert(createBudgetAssignment({ month: '2026-03', categoryId: 'food', assigned: usd(march), rollover: 'none' }));
  }
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/budget']}>
        <ToastProvider>
          <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
            <BudgetRoute initialMonth={month('2026-03')} />
          </StoreReady>
        </ToastProvider>
      </MemoryRouter>
    </StoreProvider>,
  );
  await screen.findByRole('list', { name: 'Categories' });
  return store;
}

async function marchFood(store: Store) {
  return (await store.budgetAssignments.list()).find((a) => a.month === '2026-03' && a.categoryId === 'food');
}

describe('Budget edit sheet on a phone', () => {
  it('shows each category as one row, with "No budget yet" for an untouched one', async () => {
    await mountBudget();
    expect(screen.getByRole('button', { name: 'Food $30.00 over' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fun No budget yet' })).toBeTruthy();
  });

  it('fills from last month and saves the amount and month-end choice together', async () => {
    const user = userEvent.setup();
    const store = await mountBudget();
    const row = screen.getByRole('button', { name: 'Food $30.00 over' });
    await user.click(row);
    const sheet = await screen.findByRole('dialog', { name: 'Food' });
    const amount = within(sheet).getByLabelText('Budget for March');
    expect((amount as HTMLInputElement).value).toBe('');

    await user.click(within(sheet).getByRole('button', { name: 'Same as February: $80.00' }));
    expect((amount as HTMLInputElement).value).toBe('80.00');
    await user.click(within(sheet).getByRole('button', { name: 'Spent in February: $70.00' }));
    expect((amount as HTMLInputElement).value).toBe('70.00');
    expect(within(sheet).getByRole('radio', { name: /Start fresh/ })).toHaveProperty('checked', true);
    await user.click(within(sheet).getByRole('radio', { name: /^Keep what’s left Unspent/ }));
    // Quick fills only fill the field: nothing is saved until Save.
    expect(await marchFood(store)).toBeUndefined();

    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const saved = await marchFood(store);
    expect(saved?.assigned.toDecimalString()).toBe('70.00');
    expect(saved?.rollover).toBe('surplus_only');
    expect(await screen.findByRole('button', { name: 'Food $40.00 left of $70.00' })).toBeTruthy();
  });

  it('rejects a negative or inexact amount without saving', async () => {
    const user = userEvent.setup();
    const store = await mountBudget('100.00');
    await user.click(screen.getByRole('button', { name: 'Food $70.00 left of $100.00' }));
    const sheet = await screen.findByRole('dialog', { name: 'Food' });
    const amount = within(sheet).getByLabelText('Budget for March');
    expect((amount as HTMLInputElement).value).toBe('100.00');

    await user.clear(amount);
    await user.type(amount, '-5');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(within(sheet).getByRole('alert').textContent).toBe('A budget can’t be negative.');
    expect(amount.getAttribute('aria-invalid')).toBe('true');

    await user.clear(amount);
    await user.type(amount, '12.345');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(within(sheet).getByRole('alert').textContent).toBe('Enter an exact amount like 120.00 (no symbols).');
    expect((await marchFood(store))?.assigned.toDecimalString()).toBe('100.00');
    expect(screen.getByRole('dialog', { name: 'Food' })).toBeTruthy();
  });

  it('clears the budget and shows the transactions behind Spent', async () => {
    const user = userEvent.setup();
    const store = await mountBudget('100.00');
    await user.click(screen.getByRole('button', { name: 'Food $70.00 left of $100.00' }));
    const sheet = await screen.findByRole('dialog', { name: 'Food' });

    const spent = within(sheet).getByText(/^Spent in March:/);
    const details = spent.closest('details')!;
    expect(details.open).toBe(false);
    await user.click(spent);
    expect(details.open).toBe(true);
    expect(within(details).getByText('Lunch')).toBeTruthy();

    await user.click(within(sheet).getByRole('button', { name: 'Clear budget' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await marchFood(store)).toBeUndefined();
    expect(await screen.findByRole('button', { name: 'Food $30.00 over' })).toBeTruthy();
  });
});
