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
  it('keeps every summary explanation unchanged inside the closed disclosure', async () => {
    await renderGoals(async (store) => {
      await store.goals.create(createGoal({ id: 'reserve', name: 'Reserve', target: usd('500') }));
    });
    const details = screen.getByText('How availability is calculated').closest('details')!;
    expect(details.open).toBe(false);
    const notes = [
      ['Available to budget', 'Cleared money in checking, savings and cash that is not yet set aside for this month’s budget or your goals.'],
      ['Available for goals', 'Available to budget, or zero when that is negative. Goal suggestions use this.'],
      ['Cleared checking, savings and cash', 'Active accounts only.'],
      ['Budget remaining', 'Left in the selected month’s budget; overspending makes it negative.'],
      ['Saved for goals', 'All recorded contributions, less withdrawals.'],
    ];
    const items = within(details).getAllByRole('listitem', { hidden: true });
    expect(items.map((item) => item.textContent)).toEqual(notes.map(([label, note]) => `${label}: ${note}`));
    expect(document.querySelectorAll('.goals-summary .meridian-readout__note')).toHaveLength(0);
    await userEvent.setup().click(within(details).getByText('How availability is calculated'));
    expect(details.open).toBe(true);
  });

  it('leads with the goals and Add, then one availability section holding both amounts and the calculation', async () => {
    await renderGoals(async (store) => {
      await store.goals.create(createGoal({ id: 'reserve', name: 'Reserve', target: usd('500') }));
    });
    const after = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const goal = screen.getByRole('article', { name: 'Reserve' });
    const section = screen.getByRole('region', { name: 'Availability' });
    expect(after(screen.getByRole('button', { name: 'New goal' }), goal)).toBe(true);
    expect(after(goal, section)).toBe(true);
    // Both amounts keep their own labels, and the calculation lives in the same section.
    expect(within(section).getByText('Available to budget')).toBeDefined();
    expect(within(section).getByText('Available for goals')).toBeDefined();
    expect(within(section).getByText('How availability is calculated')).toBeDefined();
  });

  it.each([
    ['120.00', '24.00% saved', '24'],
    ['166.65', '33.33% saved', '33'],
    ['600.00', '120.00% saved', '100'],
    ['-50.00', '−10.00% saved', '0'],
  ])('shows the exact completion meter for %s saved and keeps Delete last', async (amount, valueText, valueNow) => {
    await renderGoals(async (store) => {
      await store.goals.create(createGoal({ id: 'reserve', name: 'Reserve', target: usd('500') }));
      await store.goalContributions.create(createGoalContribution({ id: 'c1', goalId: 'reserve', date: '2026-08-02', amount: usd(amount) }));
    });
    const card = screen.getByRole('article', { name: 'Reserve' });
    const meter = within(card).getByRole('progressbar', { name: 'Reserve progress' });
    expect(meter.getAttribute('aria-valuetext')).toBe(valueText);
    expect(meter.getAttribute('aria-valuenow')).toBe(valueNow);
    expect(card.querySelector('.goal-card__actions')?.lastElementChild).toBe(within(card).getByRole('button', { name: 'Delete Reserve' }));
  });

  it('confirms goal and contribution deletes in a dialog; Cancel and Escape write nothing', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm');
    const store = await renderGoals(async (seedStore) => {
      await seedStore.goals.create(createGoal({ id: 'reserve', name: 'Reserve', target: usd('500') }));
      await seedStore.goalContributions.create(
        createGoalContribution({ id: 'c1', goalId: 'reserve', date: '2026-08-02', amount: usd('120.00') }),
      );
    });

    // Contribution: Cancel keeps it and returns focus to its Delete button.
    const delContribution = screen.getByRole('button', { name: 'Delete contribution from Aug 2, 2026' });
    await user.click(delContribution);
    const contributionDialog = screen.getByRole('alertdialog', { name: "Delete this contribution from 'Reserve'?" });
    expect(contributionDialog.textContent).toContain('+$120.00 on Aug 2, 2026');
    expect(document.activeElement).toBe(within(contributionDialog).getByRole('button', { name: 'Cancel' }));
    await user.click(within(contributionDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(delContribution);
    expect(await store.goalContributions.list('reserve')).toHaveLength(1);

    // Goal: Escape keeps it. The card action is a quiet ghost button, not destructive.
    const delGoal = screen.getByRole('button', { name: 'Delete Reserve' });
    expect(delGoal.className).toContain('meridian-btn--ghost');
    expect(delGoal.className).not.toContain('meridian-btn--destructive');
    await user.click(delGoal);
    expect(screen.getByRole('alertdialog').textContent).toContain('1 recorded contribution are deleted');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await store.goals.list()).toHaveLength(1);

    // Confirmed contribution delete removes exactly that contribution.
    await user.click(screen.getByRole('button', { name: 'Delete contribution from Aug 2, 2026' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete contribution' }));
    await waitFor(async () => expect(await store.goalContributions.list('reserve')).toHaveLength(0));
    expect(await store.goals.list()).toHaveLength(1);
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Deleted a contribution from “Reserve”.'));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('moves focus into the goal editor, to the error on a failed save, and back to the opener on close', async () => {
    const user = userEvent.setup();
    await renderGoals();

    const newGoal = screen.getByRole('button', { name: 'New goal' });
    await user.click(newGoal);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Goal name')));
    await user.type(screen.getByLabelText('Goal name'), 'Reserve');
    await user.type(screen.getByLabelText('Target amount'), 'abc');
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    const form = screen.getByRole('form', { name: 'Goal form' });
    await waitFor(() => expect(document.activeElement).toBe(within(form).getByRole('alert')));
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.activeElement).toBe(newGoal));
  });

  it('shows an honest empty state and creates an exact goal', async () => {
    const user = userEvent.setup();
    const store = await renderGoals();

    expect(screen.getByText('No savings goals yet')).toBeDefined();
    expect(document.querySelector('.meridian-readout')).toBeNull();
    expect(screen.getByRole('button', { name: 'Create your first goal' })).toBeDefined();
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

    await user.click(screen.getByRole('button', { name: 'Delete Emergency reserve' }));
    const dialog = screen.getByRole('alertdialog', {
      name: "Delete 'Emergency reserve' and its contribution history?",
    });
    await user.click(within(dialog).getByRole('button', { name: 'Delete goal' }));
    await waitFor(async () => expect(await store.goals.list()).toHaveLength(0));
    expect(screen.getByText('No savings goals yet')).toBeDefined();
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
    expect(screen.getByTestId('goal-status-reserve').textContent).toBe('$200.00 to go');
    expect(screen.getByText(/saved of/).textContent).toBe('$300.00 saved of $500.00');

    await user.click(screen.getByRole('button', { name: 'Edit contribution from Aug 2, 2026' }));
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
    expect(screen.getByText(/Cleared checking, savings and cash − budget left − saved for goals = available to budget/)).toBeDefined();
    // A standing warning is a polite status, not an interrupting alert.
    expect(screen.queryByRole('alert', { name: /deadline/i })).toBeNull();
    const warning = screen.getByRole('status', { name: /deadline/i });
    expect(warning).toBeDefined();
    expect(warning.textContent).toContain('a month');
    expect(warning.textContent).toContain('$1,000.00');
    expect(screen.getByText('More is set aside than you have.')).toBeDefined();
    expect(screen.getByText('Not enough available for this deadline')).toBeDefined();
    // One status line carries what is left and the monthly need; no status badges.
    expect(screen.getByTestId('goal-status-deadline').textContent).toMatch(/^\$1,000\.00 to go · needs \$[\d,]+\.\d\d a month for \d+ months?$/);
    expect(screen.getByRole('article', { name: 'Deadline' }).querySelectorAll('.meridian-badge')).toHaveLength(0);
    expect((await store.goals.get('deadline'))?.target.minorUnits).toBe(100000n);
  });

  it('blames a below-zero cash balance, not set-asides, when nothing is set aside', async () => {
    await renderGoals(async (seedStore) => {
      await seedStore.transactions.create(
        createTransaction({ id: 'coffee', accountId: 'checking', date: '2026-08-03', amount: usd('-4.50'), kind: 'expense' }),
      );
      await seedStore.goals.create(createGoal({ id: 'reserve', name: 'Reserve', target: usd('500') }));
    });

    expect(screen.getByTestId('available-to-budget').textContent).toBe('−$4.50');
    expect(screen.getByText('Your cleared cash is below zero.')).toBeDefined();
    expect(screen.queryByText('More is set aside than you have.')).toBeNull();
  });

  it('shows overfunded amounts separately from remaining', async () => {
    await renderGoals(async (seedStore) => {
      await seedStore.goals.create(createGoal({ id: 'overfunded', name: 'Overfunded', target: usd('100') }));
      await seedStore.goalContributions.create(
        createGoalContribution({ id: 'overfunded-1', goalId: 'overfunded', date: '2026-08-01', amount: usd('150') }),
      );
    });

    expect(screen.getByTestId('goal-status-overfunded').textContent).toBe('Reached · $50.00 over target');
    expect(screen.getByRole('progressbar', { name: 'Overfunded progress' }).getAttribute('aria-valuetext')).toBe('150.00% saved');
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

  it('renders a quiet ghost delete button with the goal name as its accessible name', async () => {
    await renderGoals(async (seedStore) => {
      await seedStore.goals.create(createGoal({ id: 'vacation', name: 'Summer vacation', target: usd('1500') }));
    });

    const deleteButton = screen.getByRole('button', { name: 'Delete Summer vacation' });
    expect(deleteButton).toBeDefined();
    expect(deleteButton.className).toContain('meridian-btn--ghost');
    expect(deleteButton.className).not.toContain('meridian-btn--destructive');
  });
});
