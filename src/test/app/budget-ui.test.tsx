// @vitest-environment jsdom
/**
 * Budget screen over a real (in-memory) Store — the component boundary.
 *
 * Asserts the wiring the browser suite would only catch slowly: exactly one
 * row per category, exact assignment saving with authoritative reload, month
 * navigation, drill-through to the transactions that produced `spent`, and the
 * invalid-input surface.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, within, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { BudgetRoute } from '../../app/budget/BudgetRoute';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { month } from '../../domain/budget/month';
import { Money } from '../../domain/money/money';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const MONTH = month('2026-03');

let openStores: Store[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await Promise.all(openStores.map((s) => s.close().catch(() => undefined)));
  openStores = [];
});

function expense(id: string, date: string, amount: string, categoryId: string): ReturnType<typeof createTransaction> {
  return createTransaction({
    id,
    accountId: 'acc-checking',
    date,
    amount: usd(amount),
    kind: 'expense',
    status: 'cleared',
    categoryId,
  });
}

async function renderBudget(seed?: (store: Store) => Promise<void>): Promise<Store> {
  const store = await createMemoryStore();
  openStores.push(store);
  await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
  await store.categories.create(createCategory({ id: 'fun', name: 'Fun' }));
  if (seed !== undefined) await seed(store);
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/budget']}>
        <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}>
          <BudgetRoute initialMonth={MONTH} />
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  await waitFor(() => {
    expect(screen.getByRole('table')).toBeDefined();
  });
  return store;
}

const foodRow = (): HTMLElement => screen.getByText('Food').closest('tr')!;

describe('Budget screen — structure', () => {
  it('shows the selected month and exactly one row per category', async () => {
    await renderBudget(async (store) => {
      await store.transactions.create(expense('t1', '2026-03-02', '-12.00', 'food'));
    });
    expect(screen.getByText('March 2026')).toBeDefined();
    expect(screen.getByRole('table')).toBeDefined();
    expect(screen.getAllByRole('row')).toHaveLength(3); // header + 2 categories
    expect(screen.getAllByText('Food')).toHaveLength(1);
    expect(screen.getAllByText('Fun')).toHaveLength(1);
  });

  it('navigates months deterministically across a year boundary', async () => {
    const user = userEvent.setup();
    await renderBudget();
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByText('February 2026')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByText('January 2026')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByText('December 2025')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByText('January 2026')).toBeDefined();
  });

  it('drills into the transactions that produced spent', async () => {
    const user = userEvent.setup();
    await renderBudget(async (store) => {
      await store.transactions.create(expense('t1', '2026-03-02', '-12.00', 'food'));
      await store.transactions.create(expense('t2', '2026-03-03', '-8.00', 'food'));
      await store.transactions.create(expense('t3', '2026-02-01', '-99.00', 'food'));
    });
    await user.click(screen.getByRole('button', { name: /View .* spent on Food/ }));
    const panel = screen.getByLabelText(/Transactions behind Food/);
    expect(within(panel).getByText('2026-03-02')).toBeDefined();
    expect(within(panel).getByText('2026-03-03')).toBeDefined();
    // February spending does not leak into the March drill.
    expect(within(panel).queryByText('2026-02-01')).toBeNull();
  });
});

describe('Budget screen — assignment editing', () => {
  it('saves an exact assignment and reloads the authoritative result', async () => {
    const user = userEvent.setup();
    const store = await renderBudget();
    const amount = within(foodRow()).getByLabelText('Assigned for Food');
    await user.clear(amount);
    await user.type(amount, '120.00');
    await user.click(within(foodRow()).getByRole('button', { name: 'Save' }));

    await waitFor(async () => {
      const list = await store.budgetAssignments.list();
      expect(list.some((a) => a.categoryId === 'food' && a.assigned.minorUnits === 12000n)).toBe(true);
      // The row shows the persisted 120.00 as remaining (no spending in the row).
      // The remaining cell renders an explicit + sign (sign="signed").
      expect(within(foodRow()).getByText(/\+?\$120\.00/)).toBeDefined();
    });
  });

  it('rejects an invalid assignment value with a field error', async () => {
    const user = userEvent.setup();
    await renderBudget();
    const amount = within(foodRow()).getByLabelText('Assigned for Food');
    await user.clear(amount);
    await user.type(amount, '12,0');
    await user.click(within(foodRow()).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeDefined();
  });

  it('clears an existing assignment back to $0', async () => {
    const user = userEvent.setup();
    const store = await renderBudget(async (s) => {
      await s.budgetAssignments.upsert(
        createBudgetAssignment({ categoryId: 'food', month: MONTH, assigned: usd('50.00'), rollover: 'none' }),
      );
    });
    await user.click(screen.getByRole('button', { name: 'Clear assignment for Food' }));
    await waitFor(async () => {
      const list = await store.budgetAssignments.list();
      expect(list.length).toBe(0);
    });
  });

  it('surfaces domain-defined rollover: a prior surplus carries into the selected month', async () => {
    await renderBudget(async (store) => {
      // February: food assigned 100.00, spent 60.00 → February remaining 40.00.
      await store.budgetAssignments.upsert(
        createBudgetAssignment({ categoryId: 'food', month: month('2026-02'), assigned: usd('100.00'), rollover: 'full' }),
      );
      await store.transactions.create(expense('t-feb', '2026-02-10', '-60.00', 'food'));
    });
    // March (the selected month) inherits the full-rollover carry: +$40.00.
    // Both the carry-in and the (unspent) remaining cells read +$40.00.
    const carryCells = within(foodRow()).getAllByText('+$40.00');
    expect(carryCells.length).toBeGreaterThanOrEqual(1);
  });

  it('marks an overspent category explicitly (not colour alone)', async () => {
    await renderBudget(async (store) => {
      await store.budgetAssignments.upsert(
        createBudgetAssignment({ categoryId: 'food', month: MONTH, assigned: usd('10.00'), rollover: 'none' }),
      );
      await store.transactions.create(expense('t1', '2026-03-05', '-25.00', 'food'));
    });
    expect(await screen.findByText('overspent')).toBeDefined();
  });
});