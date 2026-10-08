// @vitest-environment jsdom
/**
 * Transactions screen over a real (in-memory) Store.
 *
 * These are the component-level guarantees the browser suite would only catch
 * slowly: exactly one row per transaction, labelled controls, announced field
 * errors, a delete that requires confirmation in a dialog, and a transfer whose two legs
 * are edited as one — and which can never be converted into an ordinary row.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, within, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { TransactionsPage } from '../../app/transactions/TransactionsPage';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { addTransfer } from '../../app/transactions/commands';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Ledger } from '../../domain/ledger/ledger';
import { Money } from '../../domain/money/money';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

/**
 * The ledger derived from what is actually persisted. Balances are never
 * stored, so this is the authority on whether a stored sign means what the user
 * intended.
 */
async function ledgerOf(store: Store): Promise<Ledger> {
  const [accounts, transactions] = await Promise.all([
    store.accounts.list(),
    store.transactions.list(),
  ]);
  return Ledger.from(accounts, transactions);
}

let openStores: Store[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await Promise.all(openStores.map((s) => s.close().catch(() => undefined)));
  openStores = [];
});

/**
 * Mount the page the way the application does: the Store is opened once at the
 * top and passed down, and the screen only mounts once it is ready.
 */
async function renderPage(seed?: (store: Store) => Promise<void>): Promise<Store> {
  const store = await createMemoryStore();
  openStores.push(store);
  await store.accounts.create(
    createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }),
  );
  await store.accounts.create(
    createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' }),
  );
  if (seed !== undefined) await seed(store);

  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/transactions']}>
        <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}>
          <TransactionsPage />
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  await screen.findByLabelText('Search');
  // The page loads its rows in an effect; wait for the skeleton to clear.
  await waitFor(() => {
    expect(screen.queryByText('Loading transactions…')).toBeNull();
  });
  return store;
}

const wholeFoods = (store: Store): Promise<void> =>
  store.transactions
    .create(
      createTransaction({
        id: 't-groceries',
        accountId: 'acc-checking',
        date: '2026-08-02',
        amount: usd('-150.00'),
        kind: 'expense',
        memo: 'Whole Foods',
      }),
    )
    .then(() => undefined);

/**
 * An existing opening balance, written straight to the Store as a valid domain
 * record. The domain allows a signed opening balance (an account can be
 * overdrawn or open as a liability), so this is legitimate persisted data the
 * form must not re-sign.
 */
const openingBalanceOf =
  (amount: string) =>
  (store: Store): Promise<void> =>
    store.transactions
      .create(
        createTransaction({
          id: 't-open',
          accountId: 'acc-checking',
          date: '2026-01-01',
          amount: usd(amount),
          kind: 'openingBalance',
          memo: 'Opening',
        }),
      )
      .then(() => undefined);

describe('Transactions screen — structure', () => {
  it('labels every control and renders each transaction exactly once', async () => {
    await renderPage(async (store) => {
      await wholeFoods(store);
      await store.transactions.create(
        createTransaction({
          id: 't-salary',
          accountId: 'acc-checking',
          date: '2026-08-01',
          amount: usd('5000.00'),
          kind: 'income',
          memo: 'Acme Payroll',
        }),
      );
    });

    for (const label of ['Search', 'Account', 'Movement', 'Direction', 'Status', 'From', 'To']) {
      expect(screen.getByLabelText(label)).toBeDefined();
    }
    expect(screen.getByRole('table')).toBeDefined();
    expect(screen.getByText(/page 1 of 1/)).toBeDefined();

    // One row per transaction. A second, hidden rendering (a table for wide
    // screens plus a card list for narrow ones) would double every node.
    expect(screen.getAllByRole('row')).toHaveLength(3); // header + 2
    expect(screen.getAllByText('Whole Foods')).toHaveLength(1);
    expect(screen.getAllByText('Acme Payroll')).toHaveLength(1);

    // The payee is the row's primary affordance, and it is a real button.
    expect(screen.getByRole('button', { name: 'Edit Whole Foods' })).toBeDefined();
  });

  it('will not render without a Store — there is no fallback instance', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() =>
      render(
        <MemoryRouter>
          <TransactionsPage />
        </MemoryRouter>,
      ),
    ).toThrow(/requires a ready Store/);
    quiet.mockRestore();
  });

  it('says the ledger is empty, whatever the filters say', async () => {
    const user = userEvent.setup();
    await renderPage();
    expect(screen.getByText('No transactions yet')).toBeDefined();

    await user.type(screen.getByLabelText('Search'), 'zzzz');
    expect(screen.getByText('No transactions yet')).toBeDefined();
    expect(screen.queryByText('No transactions match these filters')).toBeNull();
  });

  it('says nothing matches when rows exist but the filter excludes them all', async () => {
    const user = userEvent.setup();
    await renderPage(wholeFoods);
    expect(screen.getByText('Whole Foods')).toBeDefined();

    await user.type(screen.getByLabelText('Search'), 'zzzz');
    expect(await screen.findByText('No transactions match these filters')).toBeDefined();
    expect(screen.queryByText('No transactions yet')).toBeNull();
  });
});

describe('Transactions screen — form behaviour', () => {
  it('announces a field error and marks the control invalid', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('button', { name: 'Add your first transaction' }));
    const form = screen.getByRole('form', { name: 'Add transaction' });
    await user.click(within(form).getByRole('button', { name: 'Add transaction' }));

    const alert = within(form).getByRole('alert');
    expect(alert.textContent).toContain('Enter an amount.');
    expect(within(form).getByLabelText('Amount').getAttribute('aria-invalid')).toBe('true');
  });

  it('moves focus into the editor, to the invalid field on a failed submit, and back to the opener', async () => {
    const user = userEvent.setup();
    await renderPage(wholeFoods);

    const add = screen.getByRole('button', { name: 'Add transaction' });
    await user.click(add);
    const form = screen.getByRole('form', { name: 'Add transaction' });
    await waitFor(() => expect(document.activeElement).toBe(within(form).getByLabelText('Account')));
    await user.click(within(form).getByRole('button', { name: 'Add transaction' }));
    await waitFor(() => expect(document.activeElement).toBe(within(form).getByLabelText('Amount')));
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.activeElement).toBe(add));

    // Editing a row: Cancel returns focus to that row's Edit control.
    const edit = screen.getAllByRole('button', { name: 'Edit' })[0]!;
    await user.click(edit);
    const editForm = screen.getByRole('form', { name: 'Edit transaction' });
    await waitFor(() => expect(document.activeElement).toBe(within(editForm).getByLabelText('Account')));
    await user.click(within(editForm).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.activeElement).toBe(edit));
  });

  it('refuses a transfer between the same account and writes nothing', async () => {
    const user = userEvent.setup();
    const store = await renderPage();

    await user.click(screen.getByRole('button', { name: 'Add your first transaction' }));
    const form = screen.getByRole('form', { name: 'Add transaction' });
    await user.click(within(form).getByRole('button', { name: 'Transfer' }));

    await user.selectOptions(within(form).getByLabelText('From account'), 'acc-checking');
    await user.selectOptions(within(form).getByLabelText('To account'), 'acc-checking');
    await user.type(within(form).getByLabelText('Amount'), '100.00');
    await user.click(within(form).getByRole('button', { name: 'Add transaction' }));

    expect(
      within(form).getByText('Choose a different account for the other side.'),
    ).toBeDefined();
    expect(await store.transactions.list()).toHaveLength(0);
  });

  it("records an amount in the chosen account's currency, not the default", async () => {
    const user = userEvent.setup();
    const store = await renderPage((s) =>
      s.accounts.create(createAccount({ id: 'acc-sgd', name: 'DBS', type: 'checking', currency: 'SGD' })),
    );

    await user.click(screen.getByRole('button', { name: 'Add your first transaction' }));
    const form = screen.getByRole('form', { name: 'Add transaction' });
    await user.selectOptions(within(form).getByLabelText('Account'), 'acc-sgd');
    await user.type(within(form).getByLabelText('Amount'), '12.50');
    await user.click(within(form).getByRole('button', { name: 'Add transaction' }));

    await waitFor(async () => {
      expect(await store.transactions.list()).toHaveLength(1);
    });
    const [stored] = await store.transactions.list();
    expect(stored!.amount.currency).toBe('SGD');
    expect(stored!.amount.minorUnits).toBe(-1250n);
  });

  it('refuses a transfer between accounts in different currencies and writes nothing', async () => {
    const user = userEvent.setup();
    const store = await renderPage((s) =>
      s.accounts.create(createAccount({ id: 'acc-sgd', name: 'DBS', type: 'checking', currency: 'SGD' })),
    );

    await user.click(screen.getByRole('button', { name: 'Add your first transaction' }));
    const form = screen.getByRole('form', { name: 'Add transaction' });
    await user.click(within(form).getByRole('button', { name: 'Transfer' }));
    await user.selectOptions(within(form).getByLabelText('From account'), 'acc-checking');
    await user.selectOptions(within(form).getByLabelText('To account'), 'acc-sgd');
    await user.type(within(form).getByLabelText('Amount'), '100.00');
    await user.click(within(form).getByRole('button', { name: 'Add transaction' }));

    expect(
      within(form).getByText('Choose an account in the same currency; transfers between currencies are not supported.'),
    ).toBeDefined();
    expect(await store.transactions.list()).toHaveLength(0);
  });

  it('deletes only after the user confirms in the dialog', async () => {
    const user = userEvent.setup();
    const store = await renderPage(wholeFoods);
    const confirm = vi.spyOn(window, 'confirm');

    const del = screen.getByRole('button', { name: 'Delete' });
    await user.click(del);
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this transaction?' });
    // Cancel is the default: Enter straight after opening keeps the row.
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(del);
    expect(await store.transactions.list()).toHaveLength(1);

    // Escape also cancels.
    await user.click(del);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await store.transactions.list()).toHaveLength(1);

    await user.click(del);
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete transaction' }),
    );
    await waitFor(async () => {
      expect(await store.transactions.list()).toHaveLength(0);
    });
    // The row is gone, so focus lands on the status that names what was deleted.
    await waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('status'));
    expect(document.activeElement?.textContent).toMatch(/^Deleted transaction “/);
    // The native browser confirm is never used.
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe('Transactions screen — transfers', () => {
  async function renderTransfer(): Promise<Store> {
    return renderPage(async (store) => {
      await addTransfer(store, {
        fromAccountId: 'acc-checking',
        toAccountId: 'acc-savings',
        date: '2026-08-03',
        amount: usd('1000.00'),
        status: 'cleared',
        memo: 'Monthly savings',
      });
    });
  }

  it('shows both legs, each naming the other side of the movement', async () => {
    await renderTransfer();
    expect(screen.getAllByText('Checking → Savings')).toHaveLength(1);
    expect(screen.getAllByText('Savings → Checking')).toHaveLength(1);
    // Both legs are labelled as transfers (scoped: the filter bar has a
    // "Transfer" chip with the same text).
    expect(within(screen.getByRole('table')).getAllByText('Transfer')).toHaveLength(2);
  });

  it('cannot convert a transfer leg into an ordinary transaction', async () => {
    const user = userEvent.setup();
    await renderTransfer();

    await screen.findByText('Savings → Checking');
    const incomingRow = screen.getByText('Savings → Checking').closest('tr')!;
    await user.click(within(incomingRow).getByRole('button', { name: 'Edit Monthly savings' }));

    const form = screen.getByRole('form', { name: 'Edit transfer' });
    // The direction is the movement's, not the clicked leg's.
    expect((within(form).getByLabelText('From account') as HTMLSelectElement).value).toBe(
      'acc-checking',
    );
    expect((within(form).getByLabelText('To account') as HTMLSelectElement).value).toBe(
      'acc-savings',
    );
    // The mode is locked: there is no path from a leg to a single transaction.
    expect((within(form).getByRole('button', { name: 'Single' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('edits one amount into both legs and keeps them exact opposites', async () => {
    const user = userEvent.setup();
    const store = await renderTransfer();

    await screen.findByText('Savings → Checking');
    const outgoingRow = screen.getByText('Checking → Savings').closest('tr')!;
    await user.click(within(outgoingRow).getByRole('button', { name: 'Edit Monthly savings' }));

    const form = screen.getByRole('form', { name: 'Edit transfer' });
    const amount = within(form).getByLabelText('Amount');
    await user.clear(amount);
    await user.type(amount, '1234.56');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));

    await waitFor(async () => {
      const legs = await store.transactions.list();
      expect(legs).toHaveLength(2);
      expect(legs.every((t) => t.kind === 'transfer')).toBe(true);
      expect(new Set(legs.map((t) => t.transferId)).size).toBe(1);
      expect(new Set(legs.map((t) => t.transferId)).has(undefined)).toBe(false);
      expect(legs.every((t) => t.amount.abs().minorUnits === 123456n)).toBe(true);
      // The invariant that must never break.
      expect(legs.reduce((sum, t) => sum + t.amount.minorUnits, 0n)).toBe(0n);
      // Opposite signs, one per leg.
      expect(legs.filter((t) => t.amount.isNegative())).toHaveLength(1);
    });
  });

  it('deletes both legs together, never one', async () => {
    const user = userEvent.setup();
    const store = await renderTransfer();

    const row = screen.getByText('Savings → Checking').closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this transfer?' });
    expect(dialog.textContent).toContain('Both sides of the movement are removed.');
    await user.click(within(dialog).getByRole('button', { name: 'Delete transfer' }));

    await waitFor(async () => {
      expect(await store.transactions.list()).toHaveLength(0);
    });
  });
});

describe('Transactions screen — transaction kinds and sign', () => {
  type User = ReturnType<typeof userEvent.setup>;

  /** Fill and submit the single-transaction form with the given kind. */
  async function addSingle(
    user: User,
    values: { readonly kind: string; readonly amount: string; readonly memo: string },
    open: () => Promise<void>,
  ): Promise<void> {
    await open();
    const form = screen.getByRole('form', { name: 'Add transaction' });
    await user.selectOptions(within(form).getByLabelText('Account'), 'acc-checking');
    await user.selectOptions(within(form).getByLabelText('Type'), values.kind);
    await user.type(within(form).getByLabelText('Amount'), values.amount);
    await user.type(within(form).getByLabelText('Memo'), values.memo);
    await user.click(within(form).getByRole('button', { name: 'Add transaction' }));
  }

  const openEmptyLedgerForm = (user: User) => (): Promise<void> =>
    user.click(screen.getByRole('button', { name: 'Add your first transaction' }));

  const openHeaderForm = (user: User) => (): Promise<void> =>
    user.click(screen.getByRole('button', { name: 'Add transaction' }));

  it('creates a positive opening balance that increases the derived balance', async () => {
    const user = userEvent.setup();
    const store = await renderPage();

    await addSingle(
      user,
      { kind: 'openingBalance', amount: '1200.00', memo: 'Opening' },
      openEmptyLedgerForm(user),
    );

    await waitFor(async () => {
      expect(await store.transactions.list()).toHaveLength(1);
    });

    const [stored] = await store.transactions.list();
    expect(stored!.kind).toBe('openingBalance');
    // An opening balance is the sum already in the account: positive, so it
    // must not reduce the balance it opens.
    expect(stored!.amount.isPositive()).toBe(true);
    expect(stored!.amount.minorUnits).toBe(120000n);

    const ledger = await ledgerOf(store);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(120000n);
    expect(ledger.netWorth().minorUnits).toBe(120000n);
    // Counts toward the balance only — never ordinary income or spending.
    expect(ledger.ordinaryIncome().minorUnits).toBe(0n);
    expect(ledger.ordinarySpending().minorUnits).toBe(0n);
  });

  it('editing an opening balance with a positive amount keeps it positive', async () => {
    const user = userEvent.setup();
    const store = await renderPage(async (s) => {
      await s.transactions.create(
        createTransaction({
          id: 't-open',
          accountId: 'acc-checking',
          date: '2026-01-01',
          amount: usd('1200.00'),
          kind: 'openingBalance',
          memo: 'Opening',
        }),
      );
    });

    const before = await ledgerOf(store);
    expect(before.accountBalance('acc-checking').minorUnits).toBe(120000n);

    await user.click(screen.getByRole('button', { name: 'Edit Opening' }));
    const form = screen.getByRole('form', { name: 'Edit transaction' });
    // The type round-trips, so the opening-balance direction is what applies.
    expect((within(form).getByLabelText('Type') as HTMLSelectElement).value).toBe(
      'openingBalance',
    );

    const amount = within(form).getByLabelText('Amount');
    await user.clear(amount);
    await user.type(amount, '1500.00');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));

    await waitFor(async () => {
      const [stored] = await store.transactions.list();
      expect(stored!.amount.minorUnits).toBe(150000n);
    });

    const [stored] = await store.transactions.list();
    expect(stored!.kind).toBe('openingBalance');
    expect(stored!.amount.isPositive()).toBe(true);

    const after = await ledgerOf(store);
    expect(after.accountBalance('acc-checking').minorUnits).toBe(150000n);
    expect(after.ordinaryIncome().minorUnits).toBe(0n);
  });

  it('maps income and expense to their directions', async () => {
    const user = userEvent.setup();
    const store = await renderPage();

    await addSingle(
      user,
      { kind: 'income', amount: '2000.00', memo: 'Salary' },
      openEmptyLedgerForm(user),
    );
    await waitFor(async () => {
      expect(await store.transactions.list()).toHaveLength(1);
    });

    await addSingle(
      user,
      { kind: 'expense', amount: '300.00', memo: 'Groceries' },
      openHeaderForm(user),
    );
    await waitFor(async () => {
      expect(await store.transactions.list()).toHaveLength(2);
    });

    const stored = await store.transactions.list();
    const income = stored.find((t) => t.kind === 'income')!;
    const expense = stored.find((t) => t.kind === 'expense')!;
    expect(income.amount.minorUnits).toBe(200000n); // money in
    expect(expense.amount.minorUnits).toBe(-30000n); // money out

    const ledger = await ledgerOf(store);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(170000n);
    expect(ledger.ordinaryIncome().minorUnits).toBe(200000n);
    expect(ledger.ordinarySpending().minorUnits).toBe(30000n);
  });
});

describe('Transactions screen — opening-balance sign integrity', () => {
  type User = ReturnType<typeof userEvent.setup>;

  const amountInput = (form: HTMLElement): HTMLInputElement =>
    within(form).getByLabelText('Amount') as HTMLInputElement;

  /** Open the existing opening balance for editing. */
  async function openEditor(user: User): Promise<HTMLElement> {
    await user.click(screen.getByRole('button', { name: 'Edit Opening' }));
    return screen.getByRole('form', { name: 'Edit transaction' });
  }

  /** Fill the Add form for an opening balance on the checking account. */
  async function createOpeningBalance(user: User, value: string): Promise<void> {
    await user.click(screen.getByRole('button', { name: 'Add your first transaction' }));
    const form = screen.getByRole('form', { name: 'Add transaction' });
    await user.selectOptions(within(form).getByLabelText('Account'), 'acc-checking');
    await user.selectOptions(within(form).getByLabelText('Type'), 'openingBalance');
    await user.type(amountInput(form), value);
    await user.click(within(form).getByRole('button', { name: 'Add transaction' }));
  }

  it('creates a negative opening balance for an overdrawn or liability account', async () => {
    const user = userEvent.setup();
    const store = await renderPage();

    await createOpeningBalance(user, '-500.00');
    await waitFor(async () => {
      expect(await store.transactions.list()).toHaveLength(1);
    });

    const [stored] = await store.transactions.list();
    expect(stored!.kind).toBe('openingBalance');
    expect(stored!.amount.isNegative()).toBe(true);
    expect(stored!.amount.minorUnits).toBe(-50000n);

    const ledger = await ledgerOf(store);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(-50000n);
    expect(ledger.netWorth().minorUnits).toBe(-50000n);
  });

  it('re-opens an existing positive opening balance and round-trips it exactly', async () => {
    const user = userEvent.setup();
    const store = await renderPage(openingBalanceOf('1200.00'));

    const form = await openEditor(user);
    // The visible value is the stored value.
    expect(amountInput(form).value).toBe('1200.00');

    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(screen.queryByRole('form', { name: 'Edit transaction' })).toBeNull();
    });

    const [stored] = await store.transactions.list();
    expect(stored!.amount.minorUnits).toBe(120000n);

    const ledger = await ledgerOf(store);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(120000n);
    expect(ledger.netWorth().minorUnits).toBe(120000n);
  });

  it('re-opens an existing negative opening balance without re-signing it', async () => {
    const user = userEvent.setup();
    const store = await renderPage(openingBalanceOf('-500.00'));

    const form = await openEditor(user);
    // The field shows the actual signed domain value, not its magnitude —
    // otherwise simply saving would silently invert the balance.
    expect(amountInput(form).value).toBe('-500.00');

    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(screen.queryByRole('form', { name: 'Edit transaction' })).toBeNull();
    });

    const [stored] = await store.transactions.list();
    expect(stored!.kind).toBe('openingBalance');
    expect(stored!.amount.isNegative()).toBe(true);
    expect(stored!.amount.minorUnits).toBe(-50000n);

    const ledger = await ledgerOf(store);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(-50000n);
    expect(ledger.netWorth().minorUnits).toBe(-50000n);
    expect(ledger.ordinaryIncome().minorUnits).toBe(0n);
    expect(ledger.ordinarySpending().minorUnits).toBe(0n);
  });

  it('edits the magnitude of a negative opening balance and keeps it negative', async () => {
    const user = userEvent.setup();
    const store = await renderPage(openingBalanceOf('-500.00'));

    const form = await openEditor(user);
    const field = amountInput(form);
    await user.clear(field);
    await user.type(field, '-750.00');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));

    await waitFor(async () => {
      const [stored] = await store.transactions.list();
      expect(stored!.amount.minorUnits).toBe(-75000n);
    });

    const [stored] = await store.transactions.list();
    expect(stored!.amount.isNegative()).toBe(true);

    const ledger = await ledgerOf(store);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(-75000n);
    expect(ledger.netWorth().minorUnits).toBe(-75000n);
  });

  it('re-signs an opening balance only when the sign is changed explicitly', async () => {
    const user = userEvent.setup();
    const store = await renderPage(openingBalanceOf('-500.00'));

    const form = await openEditor(user);
    const field = amountInput(form);
    await user.clear(field);
    // Deliberately typed without a sign: the field carries the direction, so
    // this is an explicit correction rather than an implicit one.
    await user.type(field, '500.00');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));

    await waitFor(async () => {
      const [stored] = await store.transactions.list();
      expect(stored!.amount.minorUnits).toBe(50000n);
    });

    const ledger = await ledgerOf(store);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(50000n);
  });

  it('keeps income and expense magnitude-driven even when a sign is typed', async () => {
    const user = userEvent.setup();
    const store = await renderPage();

    // The Type states the direction for these kinds, so a typed minus does not
    // flip them: income stays money in, expense stays money out.
    await user.click(screen.getByRole('button', { name: 'Add your first transaction' }));
    const incomeForm = screen.getByRole('form', { name: 'Add transaction' });
    await user.selectOptions(within(incomeForm).getByLabelText('Account'), 'acc-checking');
    await user.selectOptions(within(incomeForm).getByLabelText('Type'), 'income');
    await user.type(amountInput(incomeForm), '-2000.00');
    await user.click(within(incomeForm).getByRole('button', { name: 'Add transaction' }));
    await waitFor(async () => {
      expect(await store.transactions.list()).toHaveLength(1);
    });

    await user.click(screen.getByRole('button', { name: 'Add transaction' }));
    const expenseForm = screen.getByRole('form', { name: 'Add transaction' });
    await user.selectOptions(within(expenseForm).getByLabelText('Account'), 'acc-checking');
    await user.selectOptions(within(expenseForm).getByLabelText('Type'), 'expense');
    await user.type(amountInput(expenseForm), '-300.00');
    await user.click(within(expenseForm).getByRole('button', { name: 'Add transaction' }));
    await waitFor(async () => {
      expect(await store.transactions.list()).toHaveLength(2);
    });

    const stored = await store.transactions.list();
    expect(stored.find((t) => t.kind === 'income')!.amount.minorUnits).toBe(200000n);
    expect(stored.find((t) => t.kind === 'expense')!.amount.minorUnits).toBe(-30000n);
  });
});

describe('Transactions screen — category applicability', () => {
  type User = ReturnType<typeof userEvent.setup>;

  async function openAddForm(user: User): Promise<HTMLElement> {
    await user.click(screen.getByRole('button', { name: 'Add your first transaction' }));
    const form = screen.getByRole('form', { name: 'Add transaction' });
    await user.selectOptions(within(form).getByLabelText('Account'), 'acc-checking');
    return form;
  }

  it('does not offer or submit a category for an opening balance', async () => {
    const user = userEvent.setup();
    const store = await renderPage();
    const form = await openAddForm(user);

    // A category is chosen while the kind still allows one…
    await user.type(within(form).getByLabelText('Category'), 'cat-groceries');
    await user.selectOptions(within(form).getByLabelText('Type'), 'openingBalance');

    // …and the field is gone once the kind cannot legally hold one.
    expect(within(form).queryByLabelText('Category')).toBeNull();

    await user.type(within(form).getByLabelText('Amount'), '1200.00');
    await user.click(within(form).getByRole('button', { name: 'Add transaction' }));

    // The domain accepted the record (the rejection path was never reached) and
    // nothing was categorised.
    await waitFor(async () => {
      expect(await store.transactions.list()).toHaveLength(1);
    });
    const [stored] = await store.transactions.list();
    expect(stored!.kind).toBe('openingBalance');
    expect(stored!.categoryId).toBeUndefined();
  });

  it('clears a stale category when switching to an opening balance', async () => {
    const user = userEvent.setup();
    await renderPage();
    const form = await openAddForm(user);

    await user.type(within(form).getByLabelText('Category'), 'cat-groceries');
    expect((within(form).getByLabelText('Category') as HTMLInputElement).value).toBe(
      'cat-groceries',
    );

    await user.selectOptions(within(form).getByLabelText('Type'), 'openingBalance');
    expect(within(form).queryByLabelText('Category')).toBeNull();

    // Switching back restores normal category behaviour, with no stale value
    // left to be silently attached to a different kind.
    await user.selectOptions(within(form).getByLabelText('Type'), 'expense');
    expect((within(form).getByLabelText('Category') as HTMLInputElement).value).toBe('');
  });
});

describe('Transactions screen — switching the editor between records', () => {
  const field = (form: HTMLElement, label: string): HTMLInputElement =>
    within(form).getByLabelText(label) as HTMLInputElement;

  const acmePayroll = (store: Store): Promise<void> =>
    store.transactions
      .create(
        createTransaction({
          id: 't-salary',
          accountId: 'acc-savings',
          date: '2026-08-01',
          amount: usd('5000.00'),
          kind: 'income',
          memo: 'Acme Payroll',
        }),
      )
      .then(() => undefined);

  it('switches to the second transaction and saves only that one', async () => {
    const user = userEvent.setup();
    const store = await renderPage(async (s) => {
      await wholeFoods(s);
      await acmePayroll(s);
    });

    // Open A, then open B from its row without closing the editor.
    await user.click(screen.getByRole('button', { name: 'Edit Whole Foods' }));
    await user.click(screen.getByRole('button', { name: 'Edit Acme Payroll' }));

    const form = screen.getByRole('form', { name: 'Edit transaction' });
    expect(field(form, 'Amount').value).toBe('5000.00');
    expect(field(form, 'Memo').value).toBe('Acme Payroll');
    expect(field(form, 'Type').value).toBe('income');
    expect(field(form, 'Account').value).toBe('acc-savings');
    expect(field(form, 'Date').value).toBe('2026-08-01');

    const amount = field(form, 'Amount');
    await user.clear(amount);
    await user.type(amount, '5100.00');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(screen.queryByRole('form', { name: 'Edit transaction' })).toBeNull();
    });

    const stored = await store.transactions.list();
    expect(stored).toHaveLength(2);
    const salary = stored.find((t) => t.id === 't-salary')!;
    expect(salary.kind).toBe('income');
    expect(salary.amount.minorUnits).toBe(510000n);
    expect(salary.memo).toBe('Acme Payroll');
    expect(salary.accountId).toBe('acc-savings');
    expect(String(salary.date)).toBe('2026-08-01');

    // A was only looked at, never saved.
    const groceries = stored.find((t) => t.id === 't-groceries')!;
    expect(groceries.kind).toBe('expense');
    expect(groceries.amount.minorUnits).toBe(-15000n);
    expect(groceries.memo).toBe('Whole Foods');
    expect(groceries.accountId).toBe('acc-checking');
  });

  it('leaves transfer mode behind when switching to an ordinary transaction', async () => {
    const user = userEvent.setup();
    const store = await renderPage(async (s) => {
      await wholeFoods(s);
      await addTransfer(s, {
        fromAccountId: 'acc-checking',
        toAccountId: 'acc-savings',
        date: '2026-08-03',
        amount: usd('1000.00'),
        status: 'cleared',
        memo: 'Monthly savings',
      });
    });

    const outgoingRow = screen.getByText('Checking → Savings').closest('tr')!;
    await user.click(within(outgoingRow).getByRole('button', { name: 'Edit Monthly savings' }));
    expect(screen.getByRole('form', { name: 'Edit transfer' })).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Edit Whole Foods' }));

    const form = screen.getByRole('form', { name: 'Edit transaction' });
    expect(within(form).queryByLabelText('From account')).toBeNull();
    expect(within(form).queryByLabelText('To account')).toBeNull();
    expect(field(form, 'Account').value).toBe('acc-checking');
    expect(field(form, 'Type').value).toBe('expense');
    expect(field(form, 'Amount').value).toBe('150.00');
    expect(
      within(form).getByRole('button', { name: 'Single' }).getAttribute('aria-pressed'),
    ).toBe('true');

    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(screen.queryByRole('form', { name: 'Edit transaction' })).toBeNull();
    });

    // Still one transfer (two legs) and one expense: nothing was duplicated.
    const stored = await store.transactions.list();
    expect(stored).toHaveLength(3);
    const legs = stored.filter((t) => t.kind === 'transfer');
    expect(legs).toHaveLength(2);
    expect(new Set(legs.map((t) => t.transferId)).size).toBe(1);
    expect(legs.every((t) => t.amount.abs().minorUnits === 100000n)).toBe(true);
    expect(legs.reduce((sum, t) => sum + t.amount.minorUnits, 0n)).toBe(0n);

    const groceries = stored.find((t) => t.id === 't-groceries')!;
    expect(groceries.kind).toBe('expense');
    expect(groceries.amount.minorUnits).toBe(-15000n);
    expect(groceries.memo).toBe('Whole Foods');
  });

  it('does not carry an abandoned add form into an existing transaction', async () => {
    const user = userEvent.setup();
    const store = await renderPage(wholeFoods);

    await user.click(screen.getByRole('button', { name: 'Add transaction' }));
    const addForm = screen.getByRole('form', { name: 'Add transaction' });
    await user.selectOptions(within(addForm).getByLabelText('Account'), 'acc-savings');
    await user.selectOptions(within(addForm).getByLabelText('Type'), 'income');
    await user.type(within(addForm).getByLabelText('Amount'), '999.99');
    await user.type(within(addForm).getByLabelText('Memo'), 'Abandoned draft');

    // The draft is abandoned by opening an existing row instead of cancelling.
    await user.click(screen.getByRole('button', { name: 'Edit Whole Foods' }));

    const form = screen.getByRole('form', { name: 'Edit transaction' });
    expect(field(form, 'Amount').value).toBe('150.00');
    expect(field(form, 'Memo').value).toBe('Whole Foods');
    expect(field(form, 'Type').value).toBe('expense');
    expect(field(form, 'Account').value).toBe('acc-checking');
    expect(field(form, 'Date').value).toBe('2026-08-02');

    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(screen.queryByRole('form', { name: 'Edit transaction' })).toBeNull();
    });

    const stored = await store.transactions.list();
    expect(stored).toHaveLength(1);
    expect(stored[0]!.id).toBe('t-groceries');
    expect(stored[0]!.kind).toBe('expense');
    expect(stored[0]!.amount.minorUnits).toBe(-15000n);
    expect(stored[0]!.memo).toBe('Whole Foods');
    expect(stored[0]!.accountId).toBe('acc-checking');
    expect(String(stored[0]!.date)).toBe('2026-08-02');
  });
});
