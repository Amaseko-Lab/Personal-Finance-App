// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { GoalsRoute } from '../../app/goals/GoalsRoute';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { createGoal, createGoalContribution } from '../../domain/goals';
import { Money } from '../../domain/money/money';
import { month } from '../../domain/budget/month';

const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');
const SELECTED_MONTH = month('2026-08');

let openStores: Store[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await Promise.all(openStores.map((store) => store.close().catch(() => undefined)));
  openStores = [];
});

async function renderGoals(seed?: (store: Store) => Promise<void>): Promise<Store> {
  const store = await createMemoryStore();
  openStores.push(store);
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
  if (seed !== undefined) await seed(store);
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/goals']}>
        <StoreReady loading={<div>opening store</div>} failed={(error) => <div>{error.message}</div>}>
          <GoalsRoute initialMonth={SELECTED_MONTH} />
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  if (seed === undefined) await screen.findByText('No savings goals yet');
  else await screen.findByRole('region', { name: /Savings goals for/ });
  return store;
}

describe('Goals screen', () => {
  it('shows an honest empty state and creates an exact goal', async () => {
    const user = userEvent.setup();
    const store = await renderGoals();

    expect(screen.getByText('No savings goals yet')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'New goal' }));
    await user.type(screen.getByLabelText('Goal name'), 'Emergency reserve');
    await user.type(screen.getByLabelText('Target amount'), '1000.00');
    await user.click(screen.getByRole('button', { name: 'Save goal' }));

    await waitFor(async () => {
      expect((await store.goals.list()).some((goal) => goal.name === 'Emergency reserve')).toBe(true);
    });
    expect(screen.getByRole('heading', { name: 'Emergency reserve' })).toBeDefined();
    expect(screen.getByText('No contributions yet')).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Edit Emergency reserve' }));
    await user.clear(screen.getByLabelText('Target amount'));
    await user.type(screen.getByLabelText('Target amount'), '1200.00');
    await user.selectOptions(screen.getByLabelText('Linked account'), 'checking');
    await user.selectOptions(screen.getByLabelText('Linked budget category'), 'food');
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(async () => {
      const updated = (await store.goals.list())[0];
      expect(updated?.target.minorUnits).toBe(120000n);
      expect(updated?.accountId).toBe('checking');
      expect(updated?.categoryId).toBe('food');
    });
    expect(screen.getByText('Account: Checking')).toBeDefined();
    expect(screen.getByText('Category: Food')).toBeDefined();

    // Delete confirms up-front in a dialog naming the goal; the click alone deletes nothing.
    await user.click(screen.getByRole('button', { name: 'Delete Emergency reserve' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete goal?' });
    expect(within(dialog).getByText('“Emergency reserve”')).toBeDefined();
    expect(within(dialog).getByText(/whole contribution history are deleted/)).toBeDefined();
    expect(await store.goals.list()).toHaveLength(1);
    await user.click(within(dialog).getByRole('button', { name: 'Delete goal' }));
    await waitFor(async () => expect(await store.goals.list()).toHaveLength(0));
    expect(screen.getByText('No savings goals yet')).toBeDefined();
    expect(screen.getByRole('status').textContent).toBe('Deleted goal “Emergency reserve”.');
  });

  it('deletes exactly the confirmed contribution; Cancel and Escape keep it', async () => {
    const user = userEvent.setup();
    const store = await renderGoals(async (seedStore) => {
      await seedStore.goals.create(createGoal({ id: 'reserve', name: 'Reserve', target: usd('500') }));
      await seedStore.goalContributions.create(
        createGoalContribution({ id: 'c-1', goalId: 'reserve', date: '2026-08-01', amount: usd('100') }),
      );
      await seedStore.goalContributions.create(
        createGoalContribution({ id: 'c-2', goalId: 'reserve', date: '2026-08-02', amount: usd('40') }),
      );
    });

    const trigger = screen.getByRole('button', { name: 'Delete contribution from 2026-08-02' });
    await user.click(trigger);
    const dialog = screen.getByRole('alertdialog', { name: 'Delete contribution?' });
    expect(within(dialog).getByText('+$40.00')).toBeDefined();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(trigger);
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(await store.goalContributions.list('reserve')).toHaveLength(2);

    await user.click(trigger);
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete contribution' }),
    );
    await waitFor(async () => {
      const remaining = await store.goalContributions.list('reserve');
      expect(remaining.map((c) => c.id)).toEqual(['c-1']);
    });
    const status = screen.getByText('Deleted the 2026-08-02 contribution from “Reserve”.');
    await waitFor(() => expect(document.activeElement).toBe(status));
  });

  it('marks and focuses the invalid field after a failed submit and writes nothing', async () => {
    const user = userEvent.setup();
    const store = await renderGoals();

    await user.click(screen.getByRole('button', { name: 'New goal' }));
    // Opening the editor moves focus to its first field.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Goal name')));
    await user.type(screen.getByLabelText('Goal name'), 'Holiday');
    await user.type(screen.getByLabelText('Target amount'), 'abc');
    await user.click(screen.getByRole('button', { name: 'Save goal' }));

    const target = screen.getByLabelText('Target amount');
    await waitFor(() => expect(document.activeElement).toBe(target));
    expect(target.getAttribute('aria-invalid')).toBe('true');
    const described = (target.getAttribute('aria-describedby') ?? '').split(' ');
    const error = document.getElementById(described.at(-1)!)!;
    expect(error.getAttribute('role')).toBe('alert');
    expect(error.textContent).not.toBe('');
    expect(screen.getByLabelText('Goal name').getAttribute('aria-invalid')).toBeNull();
    expect(await store.goals.list()).toHaveLength(0);
  });

  it('records signed contributions, edits them, and reloads persisted progress', async () => {
    const user = userEvent.setup();
    const store = await renderGoals(async (seedStore) => {
      await seedStore.goals.create(createGoal({ id: 'reserve', name: 'Reserve', target: usd('500') }));
    });

    await user.click(screen.getByRole('button', { name: 'Add contribution to Reserve' }));
    const contributionForm = screen.getByRole('form', { name: 'Contribution for Reserve' });
    await user.type(within(contributionForm).getByLabelText('Contribution amount'), '300.00');
    await user.type(within(contributionForm).getByLabelText('Contribution date'), '2026-08-02');
    await user.click(within(contributionForm).getByRole('button', { name: 'Save contribution' }));

    await waitFor(async () => {
      const contributions = await store.goalContributions.list('reserve');
      expect(contributions).toHaveLength(1);
      expect(contributions[0]?.amount.minorUnits).toBe(30000n);
    });
    const persistedContribution = (await store.goalContributions.list('reserve'))[0]!;
    expect(screen.getAllByText('+$300.00').length).toBeGreaterThan(0);
    expect(screen.getByText(/Saved/)).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Edit contribution from 2026-08-02' }));
    const editForm = screen.getByRole('form', { name: 'Contribution for Reserve' });
    const amount = within(editForm).getByLabelText('Contribution amount');
    await user.clear(amount);
    await user.type(amount, '-50.00');
    await user.click(within(editForm).getByRole('button', { name: 'Save contribution' }));
    await waitFor(async () => {
      expect((await store.goalContributions.get(persistedContribution.id))?.amount.minorUnits).toBe(-5000n);
    });
    expect(screen.getAllByText('−$50.00').length).toBeGreaterThan(0);
  });

  it('shows the equation and an impossible-deadline warning without clamping history', async () => {
    const store = await renderGoals(async (seedStore) => {
      await seedStore.transactions.create(
        createTransaction({ id: 'opening', accountId: 'checking', date: '2026-07-01', amount: usd('100'), kind: 'openingBalance' }),
      );
      await seedStore.budgetAssignments.upsert(
        createBudgetAssignment({ categoryId: 'food', month: '2026-08', assigned: usd('200'), rollover: 'none' }),
      );
      await seedStore.goals.create(
        createGoal({ id: 'deadline', name: 'Deadline', target: usd('1000'), targetMonth: '2026-09' }),
      );
    });

    expect(screen.getByText('Available to budget')).toBeDefined();
    expect(screen.getByText(/liquid cleared balances/)).toBeDefined();
    const warning = screen.getByRole('alert', { name: /deadline/i });
    expect(warning).toBeDefined();
    expect(warning.textContent).toContain('requires');
    expect(warning.textContent).toContain('$1,000.00');
    expect(screen.getByRole('status').textContent).toContain('Reservations exceed cleared liquid funds');
    expect(screen.getByText('Not enough available capacity')).toBeDefined();
    expect((await store.goals.get('deadline'))?.target.minorUnits).toBe(100000n);
  });

  it('shows overfunded amounts separately from remaining', async () => {
    await renderGoals(async (seedStore) => {
      await seedStore.goals.create(createGoal({ id: 'overfunded', name: 'Overfunded', target: usd('100') }));
      await seedStore.goalContributions.create(
        createGoalContribution({ id: 'overfunded-1', goalId: 'overfunded', date: '2026-08-01', amount: usd('150') }),
      );
    });

    expect(screen.getByText('Over target')).toBeDefined();
    expect(screen.getAllByText('$50.00').length).toBeGreaterThan(0);
  });

  it('surfaces a load error instead of showing stale or empty data', async () => {
    const store = await createMemoryStore();
    openStores.push(store);
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    vi.spyOn(store.goals, 'list').mockRejectedValue(new Error('simulated goals load failure'));

    render(
      <StoreProvider boot={() => Promise.resolve(store)}>
        <MemoryRouter initialEntries={['/goals']}>
          <StoreReady loading={<div>opening store</div>} failed={(error) => <div>{error.message}</div>}>
            <GoalsRoute initialMonth={SELECTED_MONTH} />
          </StoreReady>
        </MemoryRouter>
      </StoreProvider>,
    );

    expect(await screen.findByText("We couldn't load your goals")).toBeDefined();
    expect(screen.getByText(/Reload the page to try again/)).toBeDefined();
  });
});
