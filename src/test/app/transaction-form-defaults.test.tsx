// @vitest-environment jsdom
/**
 * Transaction form defaults and category handling (issue #34).
 *
 * Archived accounts are never defaulted, choosing Split clears the single
 * category, an archived category on an edited row stays selectable and is kept,
 * an empty category list shows a note instead of a free-text id, and each split
 * Remove button names its line.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TransactionForm, type TransactionFormValues } from '../../app/transactions/TransactionForm';
import { archiveAccount, createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const accounts = [
  archiveAccount(createAccount({ id: 'acc-old', name: 'Old savings', type: 'savings' })),
  createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }),
  createAccount({ id: 'acc-cash', name: 'Cash', type: 'cash' }),
];
const categories = [
  { id: 'cat-food', name: 'Food', archived: false },
  { id: 'cat-home', name: 'Home', archived: false },
  { id: 'cat-groc', name: 'Groceries', archived: true },
];

afterEach(cleanup);

function setup(props: Partial<React.ComponentProps<typeof TransactionForm>> = {}) {
  const onSubmit = vi.fn(async (_values: TransactionFormValues) => undefined);
  render(
    <TransactionForm accounts={accounts} categories={categories} onCancel={() => undefined} onSubmit={onSubmit} {...props} />,
  );
  return { onSubmit, user: userEvent.setup() };
}

function submitted(onSubmit: ReturnType<typeof setup>['onSubmit']): Extract<TransactionFormValues, { mode: 'single' }> {
  const values = onSubmit.mock.calls[0]![0];
  if (values.mode !== 'single') throw new Error('expected single');
  return values;
}

describe('TransactionForm default accounts', () => {
  it('defaults Account to the first non-archived account', () => {
    setup();
    expect(screen.getByLabelText('Account')).toHaveProperty('value', 'acc-checking');
  });

  it('defaults To account to a different non-archived account', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Transfer' }));
    expect(screen.getByLabelText('From account')).toHaveProperty('value', 'acc-checking');
    expect(screen.getByLabelText('To account')).toHaveProperty('value', 'acc-cash');
  });

  it('saves the account the select shows', async () => {
    const { user, onSubmit } = setup();
    await user.type(screen.getByLabelText('Amount'), '5');
    await user.click(screen.getByRole('button', { name: 'Add transaction' }));
    expect(submitted(onSubmit).accountId).toBe('acc-checking');
  });
});

describe('TransactionForm category and Split', () => {
  it('clears the single category when Split is switched on, and does not restore it', async () => {
    const { user, onSubmit } = setup();
    await user.selectOptions(screen.getByLabelText('Category'), 'cat-food');
    await user.type(screen.getByLabelText('Amount'), '50');
    await user.click(screen.getByRole('button', { name: 'Split transaction' }));
    await user.selectOptions(screen.getByLabelText('Split 1 category'), 'cat-food');
    await user.type(screen.getByLabelText('Split 1 amount'), '10');
    await user.click(screen.getByRole('button', { name: 'Add split line' }));
    await user.selectOptions(screen.getByLabelText('Split 2 category'), 'cat-home');
    await user.type(screen.getByLabelText('Split 2 amount'), '40');
    await user.click(screen.getByRole('button', { name: 'Add transaction' }));

    const values = submitted(onSubmit);
    expect(values.categoryId).toBe('');
    expect(values.splits).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Use one category' }));
    expect(screen.getByLabelText('Category')).toHaveProperty('value', '');
  });
});

describe('TransactionForm archived category', () => {
  const editing = createTransaction({
    id: 't-1',
    accountId: 'acc-checking',
    date: '2026-08-02',
    amount: usd('-12.00'),
    kind: 'expense',
    categoryId: 'cat-groc',
  });

  it('shows it as a marked, selected option and keeps it on save', async () => {
    const { user, onSubmit } = setup({ editing });
    const select = screen.getByLabelText('Category') as HTMLSelectElement;
    expect(select.value).toBe('cat-groc');
    expect(screen.getByRole('option', { name: 'Groceries (archived)' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(submitted(onSubmit).categoryId).toBe('cat-groc');
  });

  it('does not offer an archived category on a new entry', () => {
    setup();
    expect(screen.queryByRole('option', { name: /Groceries/ })).toBeNull();
  });
});

describe('TransactionForm with no categories', () => {
  it('shows a note instead of a free-text field and saves uncategorized', async () => {
    const { user, onSubmit } = setup({ categories: [] });
    expect(screen.queryByRole('textbox', { name: 'Category' })).toBeNull();
    expect(screen.getByText(/create categories in Settings/)).toBeTruthy();

    await user.type(screen.getByLabelText('Amount'), '5');
    await user.click(screen.getByRole('button', { name: 'Add transaction' }));
    expect(submitted(onSubmit).categoryId).toBe('');
  });
});

describe('TransactionForm split Remove buttons', () => {
  it('names each button by its line and keeps the visible text', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Split transaction' }));
    await user.click(screen.getByRole('button', { name: 'Add split line' }));

    const second = screen.getByRole('button', { name: 'Remove split 2' });
    expect(screen.getByRole('button', { name: 'Remove split 1' })).toBeTruthy();
    expect(second.textContent).toBe('Remove');

    await user.click(second);
    expect(screen.queryByRole('button', { name: /Remove split/ })).toBeNull();
  });
});

describe('TransactionForm paired layout order', () => {
  it('keeps DOM order equal to the row-by-row reading order (Date|Amount, Type|Category)', () => {
    setup();
    const form = screen.getByRole('form', { name: 'Add transaction' });
    const order = ['Account', 'Date', 'Amount', 'Type', 'Category', 'Status', 'Memo'].map((l) => screen.getByLabelText(l));
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(form.className).toContain('txn-form--paired');
  });
});
