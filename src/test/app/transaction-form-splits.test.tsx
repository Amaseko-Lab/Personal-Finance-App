// @vitest-environment jsdom
/**
 * Split amounts in the transaction form (issue #20).
 *
 * The parent Amount is a magnitude signed by the Type; split lines follow the
 * same rule, so "Expense 50 split 10 + 40" saves without typing minus signs and
 * an existing split shows unsigned amounts that save back unchanged. Each test
 * drives the form and hands its values to the domain's `createTransaction`, so
 * the real reconcile rule decides whether a save succeeds.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TransactionForm, type TransactionFormValues } from '../../app/transactions/TransactionForm';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction, type Transaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const accounts = [createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' })];
const categories = [
  { id: 'cat-food', name: 'Food', archived: false },
  { id: 'cat-home', name: 'Home', archived: false },
];

afterEach(cleanup);

/** Build the transaction the page would, so the domain split rules apply. */
function harness(): {
  saved: Transaction[];
  onSubmit: (values: TransactionFormValues) => Promise<void>;
} {
  const saved: Transaction[] = [];
  return {
    saved,
    onSubmit: vi.fn(async (values: TransactionFormValues) => {
      if (values.mode !== 'single') throw new Error('unexpected transfer');
      saved.push(
        createTransaction({
          id: 't-1',
          accountId: values.accountId,
          date: values.date,
          amount: values.amount,
          kind: values.kind,
          status: values.status,
          ...(values.categoryId !== '' ? { categoryId: values.categoryId } : {}),
          ...(values.splits !== undefined ? { splits: values.splits } : {}),
        }),
      );
    }),
  };
}

async function fillSplitExpense(
  user: ReturnType<typeof userEvent.setup>,
  total: string,
  lines: readonly [string, string],
): Promise<void> {
  await user.type(screen.getByLabelText('Amount'), total);
  await user.click(screen.getByRole('button', { name: 'Split transaction' }));
  await user.click(screen.getByRole('button', { name: 'Add split line' }));
  await user.selectOptions(screen.getByLabelText('Split 1 category'), 'cat-food');
  await user.type(screen.getByLabelText('Split 1 amount'), lines[0]);
  await user.selectOptions(screen.getByLabelText('Split 2 category'), 'cat-home');
  await user.type(screen.getByLabelText('Split 2 amount'), lines[1]);
}

describe('TransactionForm split amounts', () => {
  it('saves a new expense split into unsigned lines', async () => {
    const user = userEvent.setup();
    const { saved, onSubmit } = harness();
    render(<TransactionForm accounts={accounts} categories={categories} onCancel={() => undefined} onSubmit={onSubmit} />);

    await fillSplitExpense(user, '50', ['10', '40']);
    await user.click(screen.getByRole('button', { name: 'Add transaction' }));

    expect(saved).toHaveLength(1);
    expect(saved[0]!.amount.toDecimalString()).toBe('-50.00');
    expect(saved[0]!.splits.map((s) => s.amount.toDecimalString())).toEqual(['-10.00', '-40.00']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('saves a new income split into positive lines', async () => {
    const user = userEvent.setup();
    const { saved, onSubmit } = harness();
    render(<TransactionForm accounts={accounts} categories={categories} onCancel={() => undefined} onSubmit={onSubmit} />);

    await user.selectOptions(screen.getByLabelText('Type'), 'income');
    await fillSplitExpense(user, '50', ['10', '40']);
    await user.click(screen.getByRole('button', { name: 'Add transaction' }));

    expect(saved[0]!.amount.toDecimalString()).toBe('50.00');
    expect(saved[0]!.splits.map((s) => s.amount.toDecimalString())).toEqual(['10.00', '40.00']);
  });

  it('shows an existing split without signs and saves it back unchanged', async () => {
    const user = userEvent.setup();
    const { saved, onSubmit } = harness();
    const editing = createTransaction({
      id: 't-1',
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: usd('-50.00'),
      kind: 'expense',
      splits: [
        { categoryId: 'cat-food', amount: usd('-10.00') },
        { categoryId: 'cat-home', amount: usd('-40.00') },
      ],
    });
    render(<TransactionForm accounts={accounts} categories={categories} editing={editing} onCancel={() => undefined} onSubmit={onSubmit} />);

    expect(screen.getByLabelText('Amount')).toHaveProperty('value', '50.00');
    expect(screen.getByLabelText('Split 1 amount')).toHaveProperty('value', '10.00');
    expect(screen.getByLabelText('Split 2 amount')).toHaveProperty('value', '40.00');

    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(saved).toHaveLength(1);
    expect(saved[0]!.amount.equals(editing.amount)).toBe(true);
    expect(saved[0]!.splits).toEqual(editing.splits);
  });

  it('still shows the reconcile error when the lines do not add up', async () => {
    const user = userEvent.setup();
    const { saved, onSubmit } = harness();
    render(<TransactionForm accounts={accounts} categories={categories} onCancel={() => undefined} onSubmit={onSubmit} />);

    await fillSplitExpense(user, '50', ['10', '30']);
    await user.click(screen.getByRole('button', { name: 'Add transaction' }));

    expect(saved).toHaveLength(0);
    expect((await screen.findByRole('alert')).textContent).toMatch(/does not reconcile to the parent amount/);
  });

  it('round-trips a stored mixed-sign split exactly', async () => {
    const user = userEvent.setup();
    const { saved, onSubmit } = harness();
    const editing = createTransaction({
      id: 't-1',
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: usd('-50.00'),
      kind: 'expense',
      splits: [
        { categoryId: 'cat-food', amount: usd('-60.00') },
        { categoryId: 'cat-home', amount: usd('10.00') },
      ],
    });
    render(<TransactionForm accounts={accounts} categories={categories} editing={editing} onCancel={() => undefined} onSubmit={onSubmit} />);

    expect(screen.getByLabelText('Split 1 amount')).toHaveProperty('value', '60.00');
    expect(screen.getByLabelText('Split 2 amount')).toHaveProperty('value', '-10.00');

    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(saved).toHaveLength(1);
    expect(saved[0]!.amount.equals(editing.amount)).toBe(true);
    expect(saved[0]!.splits.map((s) => s.amount.toDecimalString())).toEqual(['-60.00', '10.00']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stores a minus-prefixed line on a new expense as the opposite direction', async () => {
    const user = userEvent.setup();
    const { saved, onSubmit } = harness();
    render(<TransactionForm accounts={accounts} categories={categories} onCancel={() => undefined} onSubmit={onSubmit} />);

    await fillSplitExpense(user, '50', ['60', '-10']);
    await user.click(screen.getByRole('button', { name: 'Add transaction' }));

    expect(saved[0]!.amount.toDecimalString()).toBe('-50.00');
    expect(saved[0]!.splits.map((s) => s.amount.toDecimalString())).toEqual(['-60.00', '10.00']);
  });

  it('stores a minus-prefixed line on a new income as negative', async () => {
    const user = userEvent.setup();
    const { saved, onSubmit } = harness();
    render(<TransactionForm accounts={accounts} categories={categories} onCancel={() => undefined} onSubmit={onSubmit} />);

    await user.selectOptions(screen.getByLabelText('Type'), 'income');
    await fillSplitExpense(user, '50', ['60', '-10']);
    await user.click(screen.getByRole('button', { name: 'Add transaction' }));

    expect(saved[0]!.splits.map((s) => s.amount.toDecimalString())).toEqual(['60.00', '-10.00']);
  });
});
