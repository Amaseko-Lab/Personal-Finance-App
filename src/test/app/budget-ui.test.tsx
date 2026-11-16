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
import { BudgetPage } from '../../app/budget/BudgetPage';
import type { BudgetData } from '../../app/budget/useBudget';
import type { BudgetMonthModel, BudgetRow } from '../../app/budget/query';
import { loadBudgetMonth } from '../../app/budget/query';
import { loadGoals } from '../../app/goals/query';
import { loadPlan } from '../../app/plan/query';
import { loadOverview } from '../../app/overview/query';
import { SpendingSection } from '../../app/overview/DashboardSections';
import { categoryColor } from '../../viz/category-colors';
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

async function renderBudget(seed?: (store: Store) => Promise<void>, currency = 'USD'): Promise<Store> {
  const store = await createMemoryStore();
  openStores.push(store);
  await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking', currency }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
  await store.categories.create(createCategory({ id: 'fun', name: 'Fun' }));
  if (seed !== undefined) await seed(store);
  await renderStoredBudget(store);
  return store;
}

async function renderStoredBudget(store: Store): Promise<void> {
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/budget']}>
        <ToastProvider>
          <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}>
            <BudgetRoute initialMonth={MONTH} />
          </StoreReady>
        </ToastProvider>
      </MemoryRouter>
    </StoreProvider>,
  );
  await waitFor(() => {
    expect(screen.getByRole('table')).toBeDefined();
  });
}

function income(id: string, date: string, amount: string): ReturnType<typeof createTransaction> {
  return createTransaction({ id, accountId: 'acc-checking', date, amount: usd(amount), kind: 'income', status: 'cleared' });
}

const readyText = (): string | null => screen.getByTestId('ready-to-assign').textContent;

const foodRow = (): HTMLElement => screen.getByText('Food').closest('tr')!;

/** A minimal `BudgetData` for direct `BudgetPage` presentation tests of its state branches. */
function budgetData(overrides: Partial<BudgetData>): BudgetData {
  const noop = (): void => undefined;
  return {
    model: null,
    loading: false,
    error: null,
    selected: MONTH,
    writeError: null,
    drillCategoryId: null,
    gotoPreviousMonth: noop,
    gotoNextMonth: noop,
    gotoMonth: noop,
    setAssignment: async () => true,
    clearAssignment: async () => true,
    coverOverspend: async () => null,
    copyPreviousMonth: async () => null,
    openDrill: noop,
    closeDrill: noop,
    reload: async () => undefined,
    ...overrides,
  };
}

/** A stripe budget `BudgetMonthModel` with one named row, defaulting to zeroed Money. */
function monthModel(monthValue: string, rows: readonly BudgetRow[]): BudgetMonthModel {
  return { month: month(monthValue), currency: 'USD', rows, transactions: [], readyToAssign: Money.zero('USD'), copyable: [] };
}

function budgetRow(categoryId: string): BudgetRow {
  const zero = Money.zero('USD');
  return {
    categoryId,
    month: MONTH,
    name: categoryId,
    archived: false,
    assignment: undefined,
    policySourceMonth: undefined,
    assigned: zero,
    carryIn: zero,
    available: zero,
    spent: zero,
    spentMagnitude: zero,
    remaining: zero,
    isOverspent: false,
    overspent: zero,
    rollover: 'none',
    usedBp: null,
  };
}

describe('Budget screen — loading & error states', () => {
  it('shows an accessible loading skeleton while the first month is still resolving', () => {
    render(<BudgetPage data={budgetData({ loading: true })} />);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('does not render stale previous-month rows under a newly-selected month', () => {
    render(
      <BudgetPage
        data={budgetData({
          selected: month('2026-02'),
          model: monthModel('2026-01', [budgetRow('food')]),
          loading: true,
        })}
      />,
    );
    // The stale model must not show: stay on the loading skeleton instead.
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByTestId('budget-summary')).toBeNull();
  });

  it('surfaces a budget load error instead of rendering rows', async () => {
    const store = await createMemoryStore();
    openStores.push(store);
    await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
    await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
    // Force the authoritative budget read to reject; the page must surface it.
    vi.spyOn(store.budgetAssignments, 'list').mockRejectedValue(new Error('simulated budget load failure'));
    render(
      <StoreProvider boot={() => Promise.resolve(store)}>
        <MemoryRouter initialEntries={['/budget']}>
          <StoreReady loading={<div>granting store</div>} failed={(error) => <div>{error.message}</div>}>
            <BudgetRoute initialMonth={MONTH} />
          </StoreReady>
        </MemoryRouter>
      </StoreProvider>,
    );
    expect(await screen.findByText("We couldn't load your budget")).toBeDefined();
    expect(screen.getByText(/Reload the page to try again/)).toBeDefined();
  });
});

describe('Budget screen — structure', () => {
  it('summarizes exact assignments, signed carry, net spending and remaining across categories', async () => {
    await renderBudget(async (store) => {
      await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'food', month: '2026-02', assigned: usd('100.00'), rollover: 'full' }));
      await store.transactions.create(expense('feb', '2026-02-01', '-60.00', 'food'));
      await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'food', month: MONTH, assigned: usd('10.01'), rollover: 'full' }));
      await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'fun', month: MONTH, assigned: usd('20.02'), rollover: 'none' }));
      await store.transactions.create(expense('charge', '2026-03-01', '-10.01', 'food'));
      await store.transactions.create(expense('refund', '2026-03-02', '60.00', 'food'));
      await store.transactions.create(expense('fun', '2026-03-03', '-5.00', 'fun'));
    });
    const summary = screen.getByTestId('budget-summary');
    expect(summary.tagName).toBe('DL');
    for (const [label, value] of [
      ['Assigned', '$30.03'], ['Carry in', '+$40.00'],
      ['Spent', 'Refunded $44.99'], ['Left to spend', '+$115.02'],
    ] as const) {
      expect(within(summary).getByText(label).nextElementSibling?.textContent).toBe(value);
    }
    expect(foodRow().querySelector('[data-budget-cell="spent"]')?.textContent).toBe('Refunded $49.99');
  });

  it('names plain row controls by category without repeated visible labels or no-assignment badges', async () => {
    const user = userEvent.setup();
    await renderBudget();
    const row = foodRow();
    const amount = within(row).getByRole('textbox', { name: 'Assigned for Food' });
    const rollover = within(row).getByRole('button', { name: /Unspent money for Food/ });
    expect((amount as HTMLInputElement).value).toBe('');
    expect(row.querySelector('label')).toBeNull();
    expect(screen.queryByText('no assignment')).toBeNull();
    amount.focus();
    await user.tab();
    expect(document.activeElement).toBe(within(row).getByRole('button', { name: /View .* spent on Food/ }));
    await user.tab();
    expect(document.activeElement).toBe(rollover);
  });

  it('uses stored category names and readable legacy labels in row controls and drills', async () => {
    const user = userEvent.setup();
    await renderBudget(async (store) => {
      await store.categories.create(createCategory({ id: 'category-123', name: 'weekly shop' }));
      await store.transactions.create(expense('legacy', '2026-03-02', '-12.00', 'pet_care'));
    });
    expect(screen.getByText('weekly shop')).toBeDefined();
    expect(screen.queryByText('category-123')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Assigned for Pet Care' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'View 12.00 spent on Pet Care' }));
    expect(screen.getByLabelText(/Transactions behind Pet Care/)).toBeDefined();
  });

  it('uses shared month controls to jump, announce the month and return to this month', async () => {
    const user = userEvent.setup();
    await renderBudget();
    const controls = screen.getByRole('group', { name: 'Budget month controls' });
    const trigger = within(controls).getByRole('button', { name: 'Choose month, March 2026' });
    await user.click(trigger);
    const picker = screen.getByRole('dialog', { name: 'Choose a month' });
    await user.click(within(picker).getByRole('button', { name: 'Previous year' }));
    await user.click(within(picker).getByRole('button', { name: 'December 2025' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Budget for December 2025' })).toBeDefined());
    expect(screen.queryByRole('dialog', { name: 'Choose a month' })).toBeNull();
    const label = within(controls).getByText('December 2025');
    expect(label.getAttribute('aria-live')).toBe('polite');
    expect(label.getAttribute('aria-atomic')).toBe('true');
    await user.click(within(controls).getByRole('button', { name: 'This month' }));
    const current = new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' });
    await waitFor(() => expect(within(controls).getByText(current)).toBeDefined());
    await waitFor(() => expect(screen.getByTestId('budget-summary')).toBeDefined());
  });

  it.each([
    ['charge only', '0.00', '$10.01', '+$89.99'],
    ['mixed charge and refund', '3.00', '$7.01', '+$92.99'],
    ['net refund', '60.00', 'Refunded $49.99', '+$149.99'],
    ['exact zero', '10.01', '$0.00', '+$100.00'],
  ])('shows %s and signed drill contributions', async (_name, refund, spentText, remainingText) => {
    const user = userEvent.setup();
    await renderBudget(async (store) => {
      await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'food', month: MONTH, assigned: usd('100.00'), rollover: 'none' }));
      await store.transactions.create(expense('charge', '2026-03-01', '-10.01', 'food'));
      await store.transactions.create(expense('refund', '2026-03-31', refund, 'food'));
    });
    expect(foodRow().querySelector('[data-budget-cell="spent"]')!.textContent).toBe(spentText);
    expect(foodRow().querySelector('[data-budget-cell="remaining"]')!.textContent).toBe(remainingText);
    const summary = screen.getByTestId('budget-summary');
    expect(within(summary).getByText('Spent').nextElementSibling?.textContent).toBe(spentText);
    expect(within(summary).getByText('Left to spend').nextElementSibling?.textContent).toBe(remainingText);
    await user.click(within(foodRow()).getByRole('button', { name: /View .* (spent on|refunded to) Food/ }));
    const panel = screen.getByLabelText(/Transactions behind Food/);
    expect(within(panel).getByText('+$10.01')).toBeDefined();
    expect(within(panel).getByText(usd(refund).isZero() ? '+$0.00' : `−$${refund}`)).toBeDefined();
  });

  it.each(['none', 'surplus_only', 'full'] as const)('shows carry after a net refund under %s', async (rollover) => {
    await renderBudget(async (store) => {
      await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'food', month: '2026-02', assigned: usd('100.00'), rollover }));
      await store.transactions.create(expense('charge', '2026-02-01', '-10.01', 'food'));
      await store.transactions.create(expense('refund', '2026-02-28', '60.00', 'food'));
    });
    const expected = rollover === 'none' ? '$0.00' : '+$149.99';
    expect(foodRow().querySelector('[data-budget-cell="carry"]')!.textContent).toBe(expected);
    expect(foodRow().querySelector('[data-budget-cell="remaining"]')!.textContent).toBe(expected);
    const summary = screen.getByTestId('budget-summary');
    expect(within(summary).getByText('Carry in').nextElementSibling?.textContent).toBe(expected);
  });

  it('shows the selected month and exactly one row per category', async () => {
    await renderBudget(async (store) => {
      await store.transactions.create(expense('t1', '2026-03-02', '-12.00', 'food'));
    });
    expect(screen.getByText('March 2026')).toBeDefined();
    expect(screen.getByRole('table')).toBeDefined();
    expect(screen.getAllByRole('row')).toHaveLength(4); // header + 2 categories + total
    expect(document.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(document.querySelector('tfoot tr')?.textContent).toContain('Total');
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
    expect(within(panel).getByText('Mar 2, 2026').getAttribute('datetime')).toBe('2026-03-02');
    expect(within(panel).getByText('Mar 3, 2026')).toBeDefined();
    // February spending does not leak into the March drill.
    expect(within(panel).queryByText('Feb 1, 2026')).toBeNull();
  });
});

describe('Budget screen — assignment editing', () => {
  it('keeps pending blur saves separate when the selected month changes', async () => {
    const user = userEvent.setup();
    const store = await renderBudget();
    const upsert = store.budgetAssignments.upsert.bind(store.budgetAssignments);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(store.budgetAssignments, 'upsert').mockImplementationOnce(async (value) => {
      await gate;
      return upsert(value);
    });
    await user.type(within(foodRow()).getByRole('textbox'), '99.99');
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    await screen.findByRole('region', { name: 'Budget for April 2026' });
    await user.click(within(foodRow()).getByRole('button', { name: /Unspent money for Food/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Keep what’s left' }));
    try {
      await waitFor(async () => {
        const saved = await store.budgetAssignments.get('food', month('2026-04'));
        expect(saved?.assigned.toDecimalString()).toBe('0.00');
        expect(saved?.rollover).toBe('surplus_only');
      });
    } finally {
      release();
    }
  });

  it.each(['policy', 'clear'])('waits for a pending blur save before a menu %s action', async (action) => {
    const user = userEvent.setup();
    const store = await renderBudget(async (s) => {
      await s.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'food', month: MONTH, assigned: usd('50.25'), rollover: 'none' }));
    });
    const upsert = store.budgetAssignments.upsert.bind(store.budgetAssignments);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const writes = vi.spyOn(store.budgetAssignments, 'upsert').mockImplementationOnce(async (value) => {
      await gate;
      return upsert(value);
    });
    const deletes = vi.spyOn(store.budgetAssignments, 'delete');
    const amount = within(foodRow()).getByRole('textbox');
    await user.clear(amount);
    await user.type(amount, '99.99');
    await user.click(within(foodRow()).getByRole('button', { name: /Unspent money for Food/ }));
    await user.click(screen.getByRole('menuitem', { name: action === 'clear' ? 'Clear assignment' : 'Keep what’s left' }));
    expect(writes).toHaveBeenCalledTimes(1);
    expect(deletes).not.toHaveBeenCalled();
    release();
    await waitFor(async () => {
      const saved = await store.budgetAssignments.get('food', MONTH);
      if (action === 'clear') expect(saved).toBeUndefined();
      else {
        expect(saved?.assigned.toDecimalString()).toBe('99.99');
        expect(saved?.rollover).toBe('surplus_only');
      }
      expect((amount as HTMLInputElement).value).toBe(action === 'clear' ? '' : '99.99');
    });
  });

  it('shares category identity with Overview segments and legend despite different row order', async () => {
    const store = await renderBudget(async (s) => {
      await s.transactions.create(expense('food-charge', '2026-03-02', '-10.00', 'food'));
      await s.transactions.create(expense('fun-charge', '2026-03-02', '-90.00', 'fun'));
    });
    const model = await loadOverview(store, MONTH);
    render(<MemoryRouter><SpendingSection model={model} /></MemoryRouter>);
    for (const id of ['food', 'fun']) {
      const label = id === 'food' ? 'Food' : 'Fun';
      const swatch = Array.from(document.querySelectorAll('[data-budget-cell="category"]')).find((cell) => cell.textContent?.includes(label))!.querySelector<HTMLElement>('.meridian-category-chip__dot')!;
      const composition = screen.getByTestId('dashboard-spending-composition');
      const legend = within(composition).getByText(label).closest('li')!.querySelector<HTMLElement>('[aria-hidden="true"]')!;
      const segment = composition.querySelector<HTMLElement>(`[title="${label}"]`)!;
      expect(swatch.style.backgroundColor).toBe(categoryColor(id));
      expect(legend.style.backgroundColor).toBe(swatch.style.backgroundColor);
      expect(segment.style.backgroundColor).toBe(swatch.style.backgroundColor);
    }
  });

  it('saves a policy for an unassigned row with an exact zero amount', async () => {
    const user = userEvent.setup();
    const store = await renderBudget();
    const trigger = within(foodRow()).getByRole('button', { name: /Unspent money for Food/ });
    trigger.focus();
    await user.keyboard('{Enter}{End}{Enter}');
    await waitFor(async () => {
      const saved = await store.budgetAssignments.get('food', MONTH);
      expect(saved?.assigned.minorUnits).toBe(0n);
      expect(saved?.rollover).toBe('full');
    });
    expect(document.activeElement).toBe(trigger);
  });

  it('shows a failed policy save in its row, retains the policy and restores trigger focus', async () => {
    const user = userEvent.setup();
    const store = await renderBudget();
    vi.spyOn(store.budgetAssignments, 'upsert').mockRejectedValue(new Error('Could not save. Try again.'));
    const trigger = within(foodRow()).getByRole('button', { name: /Unspent money for Food/ });
    trigger.focus();
    await user.keyboard('{Enter}{End}{Enter}');
    const alert = await within(foodRow()).findByRole('alert');
    expect(alert.textContent).toBe('Could not save. Try again.');
    expect(trigger.textContent).toBe('Start fresh');
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(await store.budgetAssignments.get('food', MONTH)).toBeUndefined();
  });

  it.each([
    ['Start fresh', 'none'],
    ['Keep what’s left', 'surplus_only'],
    ['Keep what’s left or over', 'full'],
  ] as const)('saves %s from the row-end keyboard menu and returns focus', async (label, policy) => {
    const user = userEvent.setup();
    const store = await renderBudget(async (s) => {
      await s.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'food', month: MONTH, assigned: usd('50.25'), rollover: 'full' }));
    });
    const amount = within(foodRow()).getByLabelText('Assigned for Food');
    await user.clear(amount);
    await user.type(amount, '99.99');
    const trigger = within(foodRow()).getByRole('button', { name: /Unspent money for Food/ });
    trigger.focus();
    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('menu', { name: /Unspent money for Food/ });
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(4);
    await user.keyboard('{Home}');
    for (let i = 0; i < ['none', 'surplus_only', 'full'].indexOf(policy); i++) await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: label }));
    await user.keyboard('{Enter}');
    await waitFor(async () => {
      const saved = await store.budgetAssignments.get('food', MONTH);
      expect(saved?.rollover).toBe(policy);
      expect(saved?.assigned.toDecimalString()).toBe('99.99');
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });
    await user.keyboard('{ArrowDown}');
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it.each([['100.00', '-61.99', '+$38.01', '$38.01 left'], ['10.00', '-64.09', '−$54.09', '$54.09 over']] as const)(
    'gives each row one status and only a meter under Used (%s, %s)', async (assigned, spent, left, words) => {
      await renderBudget(async (s) => {
        await s.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'food', month: MONTH, assigned: usd(assigned), rollover: 'none' }));
        await s.transactions.create(expense('spent', '2026-03-02', spent, 'food'));
      });
      const row = foodRow();
      // Wide tables: the signed Left figure. Narrower layouts: the same fact in words.
      expect(row.querySelector('[data-budget-cell="remaining"]')?.textContent).toBe(left);
      expect(row.querySelector('.meridian-budget__compact-remainder')?.textContent).toBe(words);
      // Used is the bar alone: no percentage, no repeated amount, no status badge.
      const used = row.querySelector<HTMLElement>('[data-budget-cell="used"]')!;
      expect(within(used).getByRole('progressbar')).toBeDefined();
      expect(used.textContent).not.toMatch(/%|left|over/);
      expect(row.querySelectorAll('.meridian-badge')).toHaveLength(0);
      expect(row.querySelector('.meridian-category-chip__dot')).not.toBeNull();
    },
  );

  it('saves in EUR and reloads Budget, Goals, Plan and Overview with the exact EUR amount', async () => {
    const user = userEvent.setup();
    const store = await renderBudget(undefined, 'EUR');
    await user.type(within(foodRow()).getByLabelText('Assigned for Food'), '120.50');
    await user.keyboard('{Enter}');

    await waitFor(async () => {
      const assignment = await store.budgetAssignments.get('food', MONTH);
      expect(assignment?.assigned.toJSON()).toEqual(Money.fromDecimalString('120.50', 'EUR').toJSON());
      expect(foodRow().querySelector('[data-budget-cell="remaining"]')?.textContent).toBe('+€120.50');
    });

    // Remount the page over persisted facts, rather than retaining the saved view.
    cleanup();
    await renderStoredBudget(store);
    expect((within(foodRow()).getByLabelText('Assigned for Food') as HTMLInputElement).value).toBe('120.50');
    expect(foodRow().querySelector('[data-budget-cell="remaining"]')?.textContent).toBe('+€120.50');
    const summary = screen.getByTestId('budget-summary');
    expect(within(summary).getByText('Assigned').nextElementSibling?.textContent).toBe('€120.50');
    expect(within(summary).getByText('Left to spend').nextElementSibling?.textContent).toBe('+€120.50');
    const [budget, goals, plan, overview] = await Promise.all([
      loadBudgetMonth(store, MONTH), loadGoals(store, MONTH),
      loadPlan(store, MONTH, null), loadOverview(store, MONTH),
    ]);
    expect([budget.currency, goals.currency, plan.baseline.currency, overview.currency]).toEqual(['EUR', 'EUR', 'EUR', 'EUR']);
    for (const amount of [
      budget.rows.find((row) => row.categoryId === 'food')!.assigned,
      goals.budgetRemaining, plan.baseline.budgetSpending, overview.budgetPulse.remaining,
    ]) {
      expect(amount?.toJSON()).toEqual(Money.fromDecimalString('120.50', 'EUR').toJSON());
    }
  });

  it('saves an exact assignment and reloads the authoritative result', async () => {
    const user = userEvent.setup();
    const store = await renderBudget();
    const amount = within(foodRow()).getByLabelText('Assigned for Food');
    await user.clear(amount);
    await user.type(amount, '120.00');
    await user.keyboard('{Enter}');

    await waitFor(async () => {
      const list = await store.budgetAssignments.list();
      expect(list.some((a) => a.categoryId === 'food' && a.assigned.minorUnits === 12000n)).toBe(true);
      // The row shows the persisted 120.00 as remaining (no spending in the row).
      // The remaining cell renders an explicit + sign (sign="signed").
      expect(foodRow().querySelector('[data-budget-cell="remaining"]')?.textContent).toBe('+$120.00');
    });
  });

  it('rejects an invalid assignment value with a field error', async () => {
    const user = userEvent.setup();
    await renderBudget();
    const amount = within(foodRow()).getByLabelText('Assigned for Food');
    await user.clear(amount);
    await user.type(amount, '12,0');
    await user.keyboard('{Enter}');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Enter an exact amount like 120.00 (no symbols).');
    expect(amount.getAttribute('aria-invalid')).toBe('true');
    expect(amount.getAttribute('aria-describedby')).toBe(alert.id);
  });

  it('clears an existing assignment back to $0', async () => {
    const user = userEvent.setup();
    const store = await renderBudget(async (s) => {
      await s.budgetAssignments.upsert(
        createBudgetAssignment({ categoryId: 'food', month: MONTH, assigned: usd('50.00'), rollover: 'none' }),
      );
    });
    await user.click(within(foodRow()).getByRole('button', { name: /Unspent money for Food/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Clear assignment' }));
    await waitFor(async () => {
      const list = await store.budgetAssignments.list();
      expect(list.length).toBe(0);
    });
  });

  it('resets the row editor after Clear so Enter with an empty field does not recreate it', async () => {
    const user = userEvent.setup();
    const store = await renderBudget(async (s) => {
      await s.budgetAssignments.upsert(
        createBudgetAssignment({ categoryId: 'food', month: MONTH, assigned: usd('50.00'), rollover: 'full' }),
      );
    });
    const field = (): HTMLInputElement => within(foodRow()).getByLabelText('Assigned for Food') as HTMLInputElement;
    const rollover = (): HTMLElement => within(foodRow()).getByRole('button', { name: /Unspent money for Food/ });
    expect(field().value).toBe('50.00');
    expect(rollover().textContent).toBe('Keep what’s left or over');

    await user.click(rollover());
    await user.click(screen.getByRole('menuitem', { name: 'Clear assignment' }));
    await waitFor(() => {
      expect(field().value).toBe('');
    });
    expect(rollover().textContent).toBe('Start fresh');
    expect(await store.budgetAssignments.list()).toHaveLength(0);

    await user.keyboard('{Enter}');
    expect(await store.budgetAssignments.list()).toHaveLength(0);
    expect(field().value).toBe('');
  });

  it('keeps keyboard focus on the assignment after Enter and after Clear', async () => {
    const user = userEvent.setup();
    await renderBudget();
    const amount = within(foodRow()).getByLabelText('Assigned for Food');
    await user.type(amount, '75.00');
    await user.keyboard('{Enter}');
    await waitFor(() => expect((amount as HTMLInputElement).value).toBe('75.00'));
    expect(document.activeElement).toBe(amount);
    await user.click(within(foodRow()).getByRole('button', { name: /Unspent money for Food/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Clear assignment' }));
    await waitFor(() => {
      expect((amount as HTMLInputElement).value).toBe('');
    });
    await waitFor(() => expect(document.activeElement).toBe(amount));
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
    // A minus sign in the table, and the word "over" where the row is compact.
    await waitFor(() => expect(foodRow().querySelector('[data-budget-cell="remaining"]')?.textContent).toBe('−$15.00'));
    expect(foodRow().querySelector('.meridian-budget__compact-remainder')?.textContent).toBe('$15.00 over');
  });
});

describe('Budget screen — cover an overspend and copy last month', () => {
  it('covers the whole overspend from Ready to assign, updates every figure at once, and Undo puts it back', async () => {
    const user = userEvent.setup();
    const store = await renderBudget(async (s) => {
      await s.transactions.create(income('pay', '2026-03-01', '1000.00'));
      await s.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'food', month: MONTH, assigned: usd('10.00'), rollover: 'full' }));
      await s.transactions.create(expense('t1', '2026-03-05', '-25.37', 'food'));
    });
    // 1,000.00 − 25.37 cleared, minus −15.37 left in the budget = 990.00.
    expect(readyText()).toBe('+$990.00');
    const callout = screen.getByTestId('cover-food');
    expect(callout.textContent).toContain('Food is $15.37 over');
    await user.click(within(callout).getByRole('button', { name: 'Cover $15.37 from Ready to assign' }));

    await waitFor(() => expect(screen.queryByTestId('cover-food')).toBeNull());
    expect(readyText()).toBe('+$974.63');
    expect(foodRow().querySelector('[data-budget-cell="remaining"]')?.textContent).toBe('$0.00');
    expect((within(foodRow()).getByLabelText('Assigned for Food') as HTMLInputElement).value).toBe('25.37');
    const saved = await store.budgetAssignments.get('food', MONTH);
    expect(saved?.assigned.toJSON()).toEqual(usd('25.37').toJSON());
    expect(saved?.rollover).toBe('full');
    expect(screen.getByTestId('toast-message').textContent).toBe('Food raised to $25.37.');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.getByTestId('cover-food')).toBeDefined());
    expect(readyText()).toBe('+$990.00');
    expect((await store.budgetAssignments.get('food', MONTH))?.assigned.toJSON()).toEqual(usd('10.00').toJSON());
  });

  it('offers part of the overspend when Ready to assign is smaller, and nothing when it is not above zero', async () => {
    await renderBudget(async (s) => {
      await s.transactions.create(income('pay', '2026-03-01', '20.00'));
      await s.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'food', month: MONTH, assigned: usd('10.00'), rollover: 'none' }));
      await s.transactions.create(expense('t1', '2026-03-05', '-25.00', 'food'));
    });
    // 20.00 − 25.00 cleared, minus −15.00 left = 10.00 ready, less than the 15.00 over.
    expect(readyText()).toBe('+$10.00');
    expect(within(screen.getByTestId('cover-food')).getByRole('button', { name: 'Cover $10.00 of $15.00' })).toBeDefined();
    cleanup();

    await renderBudget(async (s) => {
      await s.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'food', month: MONTH, assigned: usd('10.00'), rollover: 'none' }));
      await s.transactions.create(expense('t1', '2026-03-05', '-25.00', 'food'));
    });
    expect(readyText()).toBe('−$10.00');
    expect(screen.queryByTestId('cover-food')).toBeNull();
    expect(foodRow().querySelector('.meridian-budget__compact-remainder')?.textContent).toBe('$15.00 over');
  });

  it('names a category without a saved name readably in the toast', async () => {
    const user = userEvent.setup();
    await renderBudget(async (s) => {
      await s.transactions.create(income('pay', '2026-03-01', '100.00'));
      await s.transactions.create(expense('t1', '2026-03-05', '-12.00', 'pet_care'));
    });
    await user.click(within(screen.getByTestId('cover-pet_care')).getByRole('button', { name: 'Cover $12.00 from Ready to assign' }));
    await waitFor(() => expect(screen.getByTestId('toast-message').textContent).toBe('Pet Care raised to $12.00.'));
  });

  it('shows at most three callouts, largest overspend first, then how many more', async () => {
    await renderBudget(async (s) => {
      await s.transactions.create(income('pay', '2026-03-01', '5000.00'));
      await s.categories.create(createCategory({ id: 'gym', name: 'Gym' }));
      await s.categories.create(createCategory({ id: 'pets', name: 'Pets' }));
      for (const [id, amount] of [['food', '-30.00'], ['fun', '-10.00'], ['gym', '-50.00'], ['pets', '-20.00']] as const) {
        await s.transactions.create(expense(`t-${id}`, '2026-03-05', amount, id));
      }
    });
    const callouts = [...document.querySelectorAll('[data-testid^="cover-"]')].map((el) => el.getAttribute('data-testid'));
    expect(callouts).toEqual(['cover-gym', 'cover-food', 'cover-pets']);
    expect(screen.getByText('and 1 more over budget')).toBeDefined();
  });

  it('copies last month’s amounts into empty categories, and Undo removes them', async () => {
    const user = userEvent.setup();
    const store = await renderBudget(async (s) => {
      await s.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'food', month: '2026-02', assigned: usd('50.25'), rollover: 'surplus_only' }));
      await s.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'fun', month: '2026-02', assigned: usd('20.00'), rollover: 'none' }));
      await s.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'fun', month: MONTH, assigned: usd('35.00'), rollover: 'none' }));
    });
    await user.click(screen.getByRole('button', { name: 'Copy February' }));
    await waitFor(() => expect((within(foodRow()).getByLabelText('Assigned for Food') as HTMLInputElement).value).toBe('50.25'));
    expect(screen.queryByRole('button', { name: 'Copy February' })).toBeNull();
    expect((await store.budgetAssignments.get('fun', MONTH))?.assigned.toJSON()).toEqual(usd('35.00').toJSON());
    expect(screen.getByTestId('toast-message').textContent).toBe('Copied 1 amount from February.');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copy February' })).toBeDefined());
    expect(await store.budgetAssignments.get('food', MONTH)).toBeUndefined();
  });
});
