// @vitest-environment jsdom
/**
 * Transactions screen over a real (in-memory) Store.
 *
 * These are the component-level guarantees the browser suite would only catch
 * slowly: exactly one row per transaction, labelled controls, announced field
 * errors, a delete that happens at once and can be undone (bulk deletes confirm
 * first), keyboard shortcuts that never fire while typing or in a dialog, and a
 * transfer whose two legs are edited, deleted and restored as one — and which
 * can never be converted into an ordinary row.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, within, cleanup, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { TransactionsPage } from '../../app/transactions/TransactionsPage';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { addTransfer } from '../../app/transactions/commands';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createCategory } from '../../domain/categorization/category';
import { Ledger } from '../../domain/ledger/ledger';
import { Money } from '../../domain/money/money';
import { ToastProvider } from '../../components/ui';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

/**
 * The row of a transfer's outgoing (−) or incoming (+) leg. Both legs read the
 * true route "Checking → Savings" (the money moves from the source to the
 * destination), so the sign of the amount tells them apart.
 */
const transferLeg = (leg: 'out' | 'in', route = 'Checking → Savings'): HTMLElement =>
  screen.getAllByText(route).map((el) => el.closest('tr')!).find((tr) => tr.textContent!.includes(leg === 'out' ? '−$' : '+$'))!;

describe('ledger header actions', () => {
  afterEach(() => localStorage.clear());

  it('chooses either importer by keyboard and returns focus to Import on Escape', async () => {
    await renderPage();
    const user = userEvent.setup();
    const trigger = screen.getByRole('button', { name: 'Import' });
    expect(screen.queryByRole('button', { name: 'Import CSV' })).toBeNull();
    for (const [choice, title, field] of [
      ['CSV', 'Import transactions from CSV', 'CSV file'],
      ['Bank statement (OFX, QFX or QIF)', 'Import a bank statement', 'Statement file (OFX, QFX or QIF)'],
    ] as const) {
      trigger.focus();
      await user.keyboard('{Enter}');
      const chooser = screen.getByRole('dialog', { name: 'Import transactions' });
      const button = within(chooser).getByRole('button', { name: choice });
      button.focus();
      await user.keyboard('{Enter}');
      const importer = screen.getByRole('dialog', { name: title });
      expect(document.activeElement).toBe(within(importer).getByLabelText(field));
      await user.keyboard('{Escape}');
      expect(document.activeElement).toBe(trigger);
    }
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(trigger);
  });

  it('discloses Export and Shortcuts in More and restores focus after each dialog', async () => {
    await renderPage();
    const user = userEvent.setup();
    const trigger = screen.getByRole('button', { name: 'More' });
    expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Shortcuts' })).toBeNull();
    await user.click(trigger);
    expect(within(screen.getByRole('dialog', { name: 'More actions' })).getByRole('button', { name: 'Export CSV' })).toBeDefined();
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(trigger);
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'Shortcuts' }));
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeDefined();
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(trigger);
  });

  it('opens Suggest categories from More and from the bulk bar, returning focus to each', async () => {
    await renderPage(async (store) => {
      await store.categories.create(createCategory({ id: 'cat-food', name: 'Food' }));
      await wholeFoods(store);
    });
    const user = userEvent.setup();
    const more = screen.getByRole('button', { name: 'More' });
    await user.click(more);
    await user.click(screen.getByRole('button', { name: 'Suggest categories for uncategorized rows' }));
    expect(screen.getByRole('dialog', { name: 'Suggest categories' })).toBeDefined();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Suggest categories' })).toBeNull();
    expect(document.activeElement).toBe(more);

    await user.click(screen.getByRole('checkbox', { name: /^Select Whole Foods/ }));
    const suggest = within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Suggest categories' });
    await user.click(suggest);
    expect(screen.getByRole('dialog', { name: 'Suggest categories' })).toBeDefined();
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(suggest);
  });

  it('keeps row Delete named for the mouse but out of the Tab order (two stops per row)', async () => {
    await renderPage(wholeFoods);
    const user = userEvent.setup();
    const del = screen.getByRole('button', { name: 'Delete Whole Foods Aug 2, 2026' });
    expect(del.tabIndex).toBe(-1);
    screen.getByRole('checkbox', { name: /^Select Whole Foods/ }).focus();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Whole Foods' }));
    await user.tab();
    expect(document.activeElement).not.toBe(del);
  });

  it('Delete on a focused row deletes it with Undo, even with single-key shortcuts off', async () => {
    localStorage.setItem('meridian.ledger.singleKeyShortcuts.v1', 'off');
    const user = userEvent.setup();
    const store = await renderPage(wholeFoods);
    screen.getByRole('button', { name: 'Edit Whole Foods' }).focus();
    await user.keyboard('{Delete}');
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(0));
    expect(toastText()).toBe('Deleted “Whole Foods” (Aug 2, 2026).');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(1));
  });

  it('ignores Delete while typing, with a dialog open, or with no row focused', async () => {
    const user = userEvent.setup();
    const store = await renderPage(wholeFoods);
    await user.click(screen.getByLabelText('Search'));
    await user.keyboard('{Delete}');
    await user.click(document.body);
    await user.keyboard('{Delete}');
    screen.getByRole('button', { name: 'Edit Whole Foods' }).focus();
    await user.keyboard('?');
    await user.keyboard('{Delete}');
    expect(await store.transactions.list()).toHaveLength(1);
  });

  it('ignores Delete on a row checkbox and a held (auto-repeating) Delete', async () => {
    const store = await renderPage(wholeFoods);
    const checkbox = screen.getByRole('checkbox', { name: /^Select Whole Foods/ });
    checkbox.focus();
    fireEvent.keyDown(checkbox, { key: 'Delete' });
    const payee = screen.getByRole('button', { name: 'Edit Whole Foods' });
    payee.focus();
    fireEvent.keyDown(payee, { key: 'Delete', repeat: true });
    expect(await store.transactions.list()).toHaveLength(1);
  });

  it('deletes from the edit form through the same path, with Undo', async () => {
    const user = userEvent.setup();
    const store = await renderPage(wholeFoods);
    await user.click(screen.getByRole('button', { name: 'Add transaction' }));
    expect(within(screen.getByRole('form')).queryByRole('button', { name: 'Delete' })).toBeNull();
    await user.click(within(screen.getByRole('form')).getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: 'Edit Whole Foods' }));
    await user.click(within(screen.getByRole('form')).getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(0));
    expect(screen.queryByRole('form')).toBeNull();
    expect(toastText()).toBe('Deleted “Whole Foods” (Aug 2, 2026).');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(1));
  });

  it('on a phone, checkboxes and the bulk bar appear only in Select mode; Done and Escape leave it', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
    try {
      const user = userEvent.setup();
      await renderPage(wholeFoods);
      expect(screen.queryByRole('checkbox')).toBeNull();
      expect(screen.queryByRole('button', { name: /^Delete Whole Foods/ })).toBeNull();

      await user.click(screen.getByRole('button', { name: 'Select' }));
      await user.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
      expect(screen.getByRole('region', { name: 'Bulk actions' }).textContent).toContain('1 selected');
      await user.click(screen.getByRole('button', { name: 'Done' }));
      expect(screen.queryByRole('checkbox')).toBeNull();
      expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();

      await user.click(screen.getByRole('button', { name: 'Select' }));
      await user.click(screen.getByRole('checkbox', { name: /^Select Whole Foods/ }));
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('checkbox')).toBeNull();
      expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
      // Leaving Select mode cleared the selection.
      await user.click(screen.getByRole('button', { name: 'Select' }));
      expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

/** The toast's live region (always present under a ToastProvider). */
const toastText = (): string => document.querySelector('[data-testid="toast-message"]')?.textContent ?? '';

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
          <ToastProvider>
            <TransactionsPage />
          </ToastProvider>
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  // A phone keeps search behind the header's Search button (board: Activity).
  await screen.findByRole('heading', { level: 1 });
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

    // Editing a row: Cancel returns focus to that row's Edit control (the payee).
    const edit = screen.getByRole('button', { name: 'Edit Whole Foods' });
    await user.click(edit);
    const editForm = screen.getByRole('form', { name: 'Edit transaction' });
    expect(screen.queryByRole('button', { name: 'Scan a receipt instead' })).toBeNull();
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

  it('deletes one row at once, offers Undo, and keeps focus on the ledger', async () => {
    const user = userEvent.setup();
    const store = await renderPage(async (s) => {
      await wholeFoods(s);
      await s.transactions.create(
        createTransaction({ id: 't-salary', accountId: 'acc-checking', date: '2026-08-01', amount: usd('5000.00'), kind: 'income', memo: 'Acme Payroll' }),
      );
    });
    const confirm = vi.spyOn(window, 'confirm');

    await user.click(screen.getByRole('button', { name: 'Delete Whole Foods Aug 2, 2026' }));
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(1));
    // No confirmation: Undo is the safety net (UX_RULES §4).
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
    // The row is gone, so focus moves to the next row.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Acme Payroll' })));
    expect(toastText()).toBe('Deleted “Whole Foods” (Aug 2, 2026).');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(2));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Whole Foods' })));
    expect(toastText()).toBe('Restored 1 record.');
    const restored = await store.transactions.get('t-groceries');
    expect(restored?.amount.minorUnits).toBe(-15000n);
  });

  it('Ctrl+Z undoes the last delete; a second delete makes the first one final', async () => {
    const user = userEvent.setup();
    const store = await renderPage(async (s) => {
      await wholeFoods(s);
      await s.transactions.create(
        createTransaction({ id: 't-salary', accountId: 'acc-checking', date: '2026-08-01', amount: usd('5000.00'), kind: 'income', memo: 'Acme Payroll' }),
      );
    });

    await user.click(screen.getByRole('button', { name: 'Delete Whole Foods Aug 2, 2026' }));
    await waitFor(() => expect(toastText()).toContain('Whole Foods'));
    await user.click(screen.getByRole('button', { name: 'Delete Acme Payroll Aug 1, 2026' }));
    await waitFor(() => expect(toastText()).toContain('Acme Payroll'));
    expect(await store.transactions.list()).toHaveLength(0);
    // Focus fell back to main (no rows left); Ctrl+Z restores only the latest.
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(async () => expect((await store.transactions.list()).map((t) => t.id)).toEqual(['t-salary']));
    await user.keyboard('{Control>}z{/Control}');
    expect((await store.transactions.list()).map((t) => t.id)).toEqual(['t-salary']);
  });

  it('keeps a pending Undo when a later, non-delete message takes the toast', async () => {
    const user = userEvent.setup();
    const store = await renderPage(async (s) => {
      await s.categories.create(createCategory({ id: 'cat-food', name: 'Food' }));
      await wholeFoods(s);
      await s.transactions.create(
        createTransaction({ id: 't-salary', accountId: 'acc-checking', date: '2026-08-01', amount: usd('5000.00'), kind: 'income', memo: 'Acme Payroll' }),
      );
    });

    await user.click(screen.getByRole('button', { name: 'Delete Whole Foods Aug 2, 2026' }));
    await waitFor(() => expect(toastText()).toContain('Deleted “Whole Foods”'));

    // A bulk categorize replaces the toast message, but the Undo must survive.
    await user.click(screen.getByRole('checkbox', { name: /^Select Acme Payroll/ }));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    await user.selectOptions(within(bar).getByLabelText('Set category'), 'cat-food');
    await user.click(within(bar).getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(toastText()).toContain('Categorized 1'));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(2));
    expect(toastText()).toBe('Restored 1 record.');
  });

  it('keeps the snapshot when an Undo fails, so Undo and Ctrl+Z can retry', async () => {
    const user = userEvent.setup();
    const store = await renderPage(wholeFoods);
    const restore = vi.spyOn(store.transactions, 'restoreEntries').mockRejectedValueOnce(new Error('store busy'));

    await user.click(screen.getByRole('button', { name: 'Delete Whole Foods Aug 2, 2026' }));
    await waitFor(() => expect(toastText()).toContain('Deleted'));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(toastText()).toContain('Undo didn’t go through'));
    expect(await store.transactions.list()).toHaveLength(0);
    // The Undo is still offered, and Ctrl+Z retries it.
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDefined();
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(1));
    expect(restore).toHaveBeenCalledTimes(2);
    expect(toastText()).toBe('Restored 1 record.');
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
    // The route is the direction the money moved, on both legs: the source is the outgoing leg.
    expect(screen.getAllByText('Checking → Savings')).toHaveLength(2);
    expect(screen.queryByText('Savings → Checking')).toBeNull();
    expect(within(transferLeg('out')).getByText('−$1,000.00')).toBeDefined();
    expect(within(transferLeg('in')).getByText('+$1,000.00')).toBeDefined();
    // Both legs say Transfer in the Category column (scoped: the filter bar has a
    // "Transfer" chip with the same text), and there is no Type column or badge.
    expect(within(screen.getByRole('table')).getAllByText('Transfer')).toHaveLength(2);
    expect(within(screen.getByRole('table')).queryByRole('columnheader', { name: 'Type' })).toBeNull();
    for (const leg of ['out', 'in'] as const) expect(transferLeg(leg).querySelector('.meridian-badge')).toBeNull();
  });

  it('cannot convert a transfer leg into an ordinary transaction', async () => {
    const user = userEvent.setup();
    await renderTransfer();

    await screen.findAllByText('Checking → Savings');
    const incomingRow = transferLeg('in');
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

    await screen.findAllByText('Checking → Savings');
    const outgoingRow = transferLeg('out');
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

  it('deletes both legs together, never one — and Undo brings both back exactly', async () => {
    const user = userEvent.setup();
    const store = await renderTransfer();
    const before = await store.transactions.list();

    const row = transferLeg('in');
    await user.click(within(row).getByRole('button', { name: /^Delete Monthly savings/ }));
    await waitFor(async () => {
      expect(await store.transactions.list()).toHaveLength(0);
    });
    expect(toastText()).toBe('Deleted transfer “Monthly savings” (Aug 3, 2026), both sides.');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(2));
    const legs = await store.transactions.list();
    expect(legs.map((t) => t.id).sort()).toEqual(before.map((t) => t.id).sort());
    expect(legs.reduce((sum, t) => sum + t.amount.minorUnits, 0n)).toBe(0n);
    expect(new Set(legs.map((t) => t.transferId)).size).toBe(1);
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
    const store = await renderPage(async (s) => {
      await s.categories.create(createCategory({ id: 'cat-groceries', name: 'Groceries' }));
    });
    const form = await openAddForm(user);

    // A category is chosen while the kind still allows one…
    await user.selectOptions(within(form).getByLabelText('Category'), 'cat-groceries');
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
    await renderPage(async (s) => {
      await s.categories.create(createCategory({ id: 'cat-groceries', name: 'Groceries' }));
    });
    const form = await openAddForm(user);

    await user.selectOptions(within(form).getByLabelText('Category'), 'cat-groceries');
    expect((within(form).getByLabelText('Category') as HTMLSelectElement).value).toBe(
      'cat-groceries',
    );

    await user.selectOptions(within(form).getByLabelText('Type'), 'openingBalance');
    expect(within(form).queryByLabelText('Category')).toBeNull();

    // Switching back restores normal category behaviour, with no stale value
    // left to be silently attached to a different kind.
    await user.selectOptions(within(form).getByLabelText('Type'), 'expense');
    expect((within(form).getByLabelText('Category') as HTMLSelectElement).value).toBe('');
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

    const outgoingRow = transferLeg('out');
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

/** Three plain rows (newest first: Corner Cafe, Whole Foods, Acme Payroll). */
const threeRows = async (store: Store): Promise<void> => {
  await wholeFoods(store);
  await store.transactions.create(
    createTransaction({ id: 't-salary', accountId: 'acc-checking', date: '2026-08-01', amount: usd('5000.00'), kind: 'income', memo: 'Acme Payroll' }),
  );
  await store.transactions.create(
    createTransaction({ id: 't-cafe', accountId: 'acc-checking', date: '2026-08-05', amount: usd('-4.50'), kind: 'expense', memo: 'Corner Cafe' }),
  );
};

describe('Transactions screen — keyboard shortcuts', () => {
  afterEach(() => localStorage.clear());

  it('moves between rows with j/k, selects with x and clears with Escape', async () => {
    const user = userEvent.setup();
    await renderPage(threeRows);

    await user.keyboard('j');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Corner Cafe' }));
    await user.keyboard('j');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Whole Foods' }));
    await user.keyboard('jj');
    // Clamped at the last row.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Acme Payroll' }));
    await user.keyboard('k');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Whole Foods' }));

    await user.keyboard('x');
    const box = screen.getByRole('checkbox', { name: 'Select Whole Foods, Aug 2, 2026, −$150.00' }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    expect(bar.textContent).toContain('1 selected');
    expect(bar.textContent).toContain('−$150.00');
    // The header checkbox reports a partial page selection.
    expect((screen.getByRole('checkbox', { name: 'Select all on this page' }) as HTMLInputElement).indeterminate).toBe(true);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Whole Foods' }));
  });

  it('n opens the editor, / focuses search, e edits the focused row', async () => {
    const user = userEvent.setup();
    await renderPage(threeRows);

    await user.keyboard('/');
    expect(document.activeElement).toBe(screen.getByLabelText('Search'));
    // Typing in a field is typing, never a shortcut.
    await user.keyboard('nj');
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('nj');
    expect(screen.queryByRole('form')).toBeNull();
    await user.clear(screen.getByLabelText('Search'));

    screen.getByRole('button', { name: 'Edit Whole Foods' }).focus();
    await user.keyboard('e');
    expect(screen.getByRole('form', { name: 'Edit transaction' })).toBeDefined();
    // With the editor open, single keys do nothing.
    await user.click(within(screen.getByRole('form')).getByRole('button', { name: 'Cancel' }));

    await user.keyboard('n');
    expect(screen.getByRole('form', { name: 'Add transaction' })).toBeDefined();
  });

  it('does nothing while a dialog is open, and the sheet can turn single keys off', async () => {
    const user = userEvent.setup();
    await renderPage(threeRows);

    await user.keyboard('?');
    const sheet = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await user.keyboard('n');
    expect(screen.queryByRole('form')).toBeNull();

    await user.click(within(sheet).getByRole('checkbox', { name: 'Single-key shortcuts' }));
    expect(localStorage.getItem('meridian.ledger.singleKeyShortcuts.v1')).toBe('off');
    await user.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.keyboard('nj?');
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();

    // Escape is not a character key: it still clears a selection.
    await user.click(screen.getByRole('checkbox', { name: /^Select Corner Cafe/ }));
    expect(screen.getByRole('region', { name: 'Bulk actions' })).toBeDefined();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
  });

  it('remembers the off switch across visits', async () => {
    localStorage.setItem('meridian.ledger.singleKeyShortcuts.v1', 'off');
    const user = userEvent.setup();
    await renderPage(threeRows);
    await user.keyboard('n');
    expect(screen.queryByRole('form')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('button', { name: 'Shortcuts' }));
    expect((screen.getByRole('checkbox', { name: 'Single-key shortcuts' }) as HTMLInputElement).checked).toBe(false);
  });
});

describe('Transactions screen — selection and bulk actions', () => {
  it('bulk-deletes after a confirmation, then Undo restores every row', async () => {
    const user = userEvent.setup();
    const store = await renderPage(async (s) => {
      await threeRows(s);
      await addTransfer(s, {
        fromAccountId: 'acc-checking', toAccountId: 'acc-savings', date: '2026-08-03', amount: usd('1000.00'), status: 'cleared', memo: 'Monthly savings',
      });
    });

    await user.click(screen.getByRole('checkbox', { name: /^Select Whole Foods/ }));
    // Either leg selects the whole transfer: both legs read as selected.
    await user.click(screen.getByRole('checkbox', { name: 'Select Monthly savings, Aug 3, 2026, +$1,000.00' }));
    expect((screen.getByRole('checkbox', { name: 'Select Monthly savings, Aug 3, 2026, −$1,000.00' }) as HTMLInputElement).checked).toBe(true);
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    expect(bar.textContent).toContain('2 selected');
    // The transfer nets to zero, so the selection's net is the expense alone.
    expect(bar.textContent).toContain('net −$150.00');

    await user.click(within(bar).getByRole('button', { name: 'Delete 2' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete 3 records?' });
    expect(dialog.textContent).toContain('1 transaction and 1 transfer (both sides of each)');
    // Cancel keeps everything.
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(await store.transactions.list()).toHaveLength(5);

    await user.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Delete 2' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete 3 records' }));
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(2));
    expect(toastText()).toBe('Deleted 3 records.');
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
    // Focus lands on the row that took the first deleted row's place.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Acme Payroll' })));

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(5));
    expect(toastText()).toBe('Restored 3 records.');
  });

  it('words a transfers-only bulk delete without a "0 transactions" clause', async () => {
    const user = userEvent.setup();
    await renderPage(async (s) => {
      await addTransfer(s, { fromAccountId: 'acc-checking', toAccountId: 'acc-savings', date: '2026-08-03', amount: usd('1000.00'), status: 'cleared', memo: 'Monthly savings' });
      await addTransfer(s, { fromAccountId: 'acc-checking', toAccountId: 'acc-savings', date: '2026-08-04', amount: usd('20.00'), status: 'cleared', memo: 'Top-up' });
    });

    await user.click(screen.getByRole('checkbox', { name: /^Select Monthly savings.*\+/ }));
    await user.click(screen.getByRole('checkbox', { name: /^Select Top-up.*\+/ }));
    await user.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Delete 2' }));
    const text = screen.getByRole('alertdialog').textContent ?? '';
    expect(text).toContain('2 transfers (both sides of each)');
    expect(text).not.toContain('0 transactions');
  });

  it('bulk-categorizes in one write and reports what it skipped', async () => {
    const user = userEvent.setup();
    const store = await renderPage(async (s) => {
      await s.categories.create(createCategory({ id: 'cat-food', name: 'Food' }));
      await threeRows(s);
      await addTransfer(s, {
        fromAccountId: 'acc-checking', toAccountId: 'acc-savings', date: '2026-08-03', amount: usd('1000.00'), status: 'cleared', memo: 'Monthly savings',
      });
    });

    await user.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    expect(bar.textContent).toContain('4 selected');
    await user.selectOptions(within(bar).getByLabelText('Set category'), 'cat-food');
    await user.click(within(bar).getByRole('button', { name: 'Apply' }));

    await waitFor(() => expect(toastText()).toBe('Categorized 3; skipped 1 transfer.'));
    const stored = await store.transactions.list();
    expect(stored.filter((t) => t.categoryId === 'cat-food').map((t) => t.id).sort()).toEqual(['t-cafe', 't-groceries', 't-salary']);
    expect(stored.filter((t) => t.kind === 'transfer').every((t) => t.categoryId === undefined)).toBe(true);
    expect((await store.categorizationProvenance.list()).every((p) => p.origin === 'manual')).toBe(true);
    // The Category column shows the result.
    expect(within(screen.getByRole('table')).getAllByText('Food')).toHaveLength(3);
  });

  it('reloads the open editor when a bulk categorize touches its row, keeping the category and provenance', async () => {
    const user = userEvent.setup();
    const store = await renderPage(async (s) => {
      await s.categories.create(createCategory({ id: 'cat-food', name: 'Food' }));
      await wholeFoods(s);
    });

    await user.click(screen.getByRole('button', { name: 'Edit Whole Foods' }));
    const form = screen.getByRole('form', { name: 'Edit transaction' });
    expect((within(form).getByLabelText('Category') as HTMLSelectElement).value).toBe('');

    await user.click(screen.getByRole('checkbox', { name: /^Select Whole Foods/ }));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    await user.selectOptions(within(bar).getByLabelText('Set category'), 'cat-food');
    await user.click(within(bar).getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(toastText()).toContain('Categorized 1'));
    expect(toastText()).toContain('reloaded');

    // The form now shows the stored row, so saving cannot undo the category.
    const reopened = screen.getByRole('form', { name: 'Edit transaction' });
    await waitFor(() =>
      expect((within(reopened).getByLabelText('Category') as HTMLSelectElement).value).toBe('cat-food'),
    );
    await user.click(within(reopened).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Edit transaction' })).toBeNull());

    const stored = (await store.transactions.list()).find((t) => t.id === 't-groceries')!;
    expect(stored.categoryId).toBe('cat-food');
    const provenance = await store.categorizationProvenance.get('t-groceries');
    expect(provenance?.origin).toBe('manual');
    expect(provenance?.categoryId).toBe('cat-food');
  });

  it('prunes a deleted row from the selection, and a filter change clears it', async () => {
    const user = userEvent.setup();
    await renderPage(threeRows);

    await user.click(screen.getByRole('checkbox', { name: /^Select Whole Foods/ }));
    await user.click(screen.getByRole('checkbox', { name: /^Select Corner Cafe/ }));
    expect(screen.getByRole('region', { name: 'Bulk actions' }).textContent).toContain('2 selected');
    await user.click(screen.getByRole('button', { name: 'Delete Whole Foods Aug 2, 2026' }));
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'Bulk actions' }).textContent).toContain('1 selected'),
    );

    await user.type(screen.getByLabelText('Search'), 'a');
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
  });
});

describe('Transactions screen — columns, filters and quick entry', () => {
  it('shows a Category column: name, split count, "Transfer" for transfers, "Needs a category"', async () => {
    await renderPage(async (s) => {
      await s.categories.create(createCategory({ id: 'cat-food', name: 'Food' }));
      await s.transactions.create(
        createTransaction({ id: 't-a', accountId: 'acc-checking', date: '2026-08-02', amount: usd('-10.00'), kind: 'expense', categoryId: 'cat-food', memo: 'Lunch' }),
      );
      await s.transactions.create(
        createTransaction({
          id: 't-b', accountId: 'acc-checking', date: '2026-08-03', amount: usd('-30.00'), kind: 'expense', memo: 'Market',
          splits: [
            { categoryId: 'cat-food', amount: usd('-10.00') },
            { categoryId: 'cat-food', amount: usd('-15.00') },
            { categoryId: 'cat-food', amount: usd('-5.00') },
          ],
        }),
      );
      await s.transactions.create(
        createTransaction({ id: 't-c', accountId: 'acc-checking', date: '2026-08-04', amount: usd('-1.00'), kind: 'expense', memo: 'Gum' }),
      );
      await addTransfer(s, { fromAccountId: 'acc-checking', toAccountId: 'acc-savings', date: '2026-08-05', amount: usd('5.00'), status: 'cleared', memo: 'Move' });
    });
    const row = (memo: string): HTMLElement => screen.getAllByRole('button', { name: `Edit ${memo}` })[0]!.closest('tr')!;
    const cell = (memo: string): string => row(memo).querySelector('.txn-cell--category')!.textContent ?? '';
    expect(cell('Lunch')).toBe('Food');
    expect(cell('Market')).toBe('Split (3)');
    expect(cell('Gum')).toBe('Needs a category');
    expect(cell('Move')).toBe('Transfer');
    // Amounts are signed both ways: outflows −, inflows an explicit +.
    expect(row('Lunch').textContent).toContain('−$10.00');
    expect(transferLeg('out').textContent).toContain('−$5.00');
    expect(transferLeg('in').textContent).toContain('+$5.00');
  });

  it('collapses filters behind a disclosure and shows removable chips', async () => {
    const user = userEvent.setup();
    await renderPage(threeRows);

    const toggle = screen.getByRole('button', { name: 'Filters' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await user.selectOptions(screen.getByLabelText('Status'), 'pending');
    await user.selectOptions(screen.getByLabelText('Account'), 'acc-checking');
    expect(screen.getByRole('button', { name: 'Filters (2)' })).toBeDefined();

    const chips = screen.getByRole('group', { name: 'Active filters' });
    await user.click(within(chips).getByRole('button', { name: 'Remove filter Account: Checking' }));
    // Focus moves to the next chip…
    await waitFor(() => expect(document.activeElement).toBe(within(chips).getByRole('button', { name: 'Remove filter Status: Pending' })));
    await user.click(within(chips).getByRole('button', { name: 'Remove filter Status: Pending' }));
    // …and with none left, back to the Filters button.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Filters' })));
  });

  it('pages at 25 by default and offers 50 and 100 rows per page', async () => {
    const user = userEvent.setup();
    await renderPage(async (s) => {
      const rows = Array.from({ length: 30 }, (_, i) =>
        createTransaction({ id: `t-${String(i).padStart(2, '0')}`, accountId: 'acc-checking', date: '2026-08-01', amount: usd('-1.00'), kind: 'expense', memo: `Row ${i}` }),
      );
      await s.transactions.saveMany(rows);
    });
    expect(screen.getByText(/page 1 of 2/)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText(/page 2 of 2/)).toBeDefined();
    await user.selectOptions(screen.getByLabelText('Rows per page'), '50');
    // A page-size change goes back to page 1.
    expect(screen.getByText(/page 1 of 1/)).toBeDefined();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(31);
  });

  it('"Save and add another" keeps account, date, type and status and starts on Amount', async () => {
    const user = userEvent.setup();
    const store = await renderPage(wholeFoods);

    await user.click(screen.getByRole('button', { name: 'Add transaction' }));
    let form = screen.getByRole('form', { name: 'Add transaction' });
    await user.selectOptions(within(form).getByLabelText('Account'), 'acc-savings');
    await user.clear(within(form).getByLabelText('Date'));
    await user.type(within(form).getByLabelText('Date'), '2026-07-15');
    await user.selectOptions(within(form).getByLabelText('Type'), 'income');
    await user.selectOptions(within(form).getByLabelText('Status'), 'pending');
    await user.type(within(form).getByLabelText('Amount'), '12.00');
    await user.type(within(form).getByLabelText('Memo'), 'First');
    await user.click(within(form).getByRole('button', { name: 'Save and add another' }));

    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(2));
    form = screen.getByRole('form', { name: 'Add transaction' });
    await waitFor(() => expect(document.activeElement).toBe(within(form).getByLabelText('Amount')));
    expect((within(form).getByLabelText('Account') as HTMLSelectElement).value).toBe('acc-savings');
    expect((within(form).getByLabelText('Date') as HTMLInputElement).value).toBe('2026-07-15');
    expect((within(form).getByLabelText('Type') as HTMLSelectElement).value).toBe('income');
    expect((within(form).getByLabelText('Status') as HTMLSelectElement).value).toBe('pending');
    expect((within(form).getByLabelText('Amount') as HTMLInputElement).value).toBe('');
    expect((within(form).getByLabelText('Memo') as HTMLTextAreaElement).value).toBe('');
    expect(toastText()).toBe('Added “First”. Ready for the next one.');

    await user.type(within(form).getByLabelText('Amount'), '3.00');
    await user.click(within(form).getByRole('button', { name: 'Add transaction' }));
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
    const added = (await store.transactions.list()).filter((t) => t.accountId === 'acc-savings');
    expect(added.map((t) => t.amount.minorUnits).sort((a, b) => (a < b ? -1 : 1))).toEqual([300n, 1200n]);
    expect(added.every((t) => t.status === 'pending' && String(t.date) === '2026-07-15')).toBe(true);
  });
});

describe('Transactions screen — desktop ledger rows', () => {
  it('has no Type column and no kind badges; the columns are Date, Payee / memo, Category, Account, Amount', async () => {
    await renderPage(async (s) => {
      await s.categories.create(createCategory({ id: 'cat-food', name: 'Food' }));
      await s.transactions.create(createTransaction({ id: 'x', accountId: 'acc-checking', date: '2026-08-02', amount: usd('-5.00'), kind: 'expense', categoryId: 'cat-food', memo: 'Lunch' }));
      await s.transactions.create(createTransaction({ id: 'i', accountId: 'acc-checking', date: '2026-08-03', amount: usd('900.00'), kind: 'income', memo: 'Pay' }));
      await addTransfer(s, { fromAccountId: 'acc-checking', toAccountId: 'acc-savings', date: '2026-08-04', amount: usd('10.00'), status: 'cleared', memo: 'Move' });
    });
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent?.trim()).filter(Boolean)).toEqual([
      'Date', 'Payee / memo', 'Category', 'Account', 'Amount', 'Actions',
    ]);
    expect(within(table).queryByRole('columnheader', { name: 'Type' })).toBeNull();
    expect(table.querySelector('.meridian-badge')).toBeNull();
    for (const word of ['Expense', 'Income', 'Opening']) expect(within(table).queryByText(word)).toBeNull();
    // Amount tones: income positive, transfer muted, expense neutral.
    const amount = (memo: string): HTMLElement =>
      screen.getAllByRole('button', { name: `Edit ${memo}` })[0]!.closest('tr')!.querySelector<HTMLElement>('.txn-cell--amount [style]')!;
    expect(amount('Pay').style.color).toBe('var(--c-positive)');
    expect(amount('Move').style.color).toBe('var(--c-text-muted)');
    expect(amount('Lunch').style.color).toBe('');
  });

  it('says "Needs a category" for an uncategorized expense or income, and "Opening balance" for an opening row', async () => {
    await renderPage(async (s) => {
      await s.transactions.create(createTransaction({ id: 'g', accountId: 'acc-checking', date: '2026-08-02', amount: usd('-1.00'), kind: 'expense', memo: 'Gum' }));
      await s.transactions.create(createTransaction({ id: 'o', accountId: 'acc-checking', date: '2026-08-01', amount: usd('100.00'), kind: 'openingBalance', memo: 'Start' }));
    });
    const row = (memo: string): HTMLElement => screen.getByRole('button', { name: `Edit ${memo}` }).closest('tr')!;
    const needs = within(row('Gum')).getByText('Needs a category');
    expect(needs.className).toContain('txn-needs');
    expect(needs.querySelector('.txn-dot')).not.toBeNull();
    expect(within(row('Start')).getByText('Opening balance')).toBeDefined();
    expect(within(row('Start')).queryByText('Needs a category')).toBeNull();
  });

  it('shows Pending as text after the payee, not as a badge', async () => {
    await renderPage(async (s) => {
      await s.transactions.create(createTransaction({ id: 'p', accountId: 'acc-checking', date: '2026-08-02', amount: usd('-9.00'), kind: 'expense', status: 'pending', memo: 'Cafe' }));
      await s.transactions.create(createTransaction({ id: 'c', accountId: 'acc-checking', date: '2026-08-01', amount: usd('-8.00'), kind: 'expense', memo: 'Bakery' }));
    });
    const pending = within(screen.getByRole('button', { name: 'Edit Cafe' }).closest('tr')!).getByText('Pending');
    expect(pending.className).toContain('txn-pending');
    expect(pending.closest('.meridian-badge')).toBeNull();
    expect(within(screen.getByRole('button', { name: 'Edit Bakery' }).closest('tr')!).queryByText('Pending')).toBeNull();
  });

  it('keeps Import, Scan receipt and More quiet and Add transaction the one primary button', async () => {
    await renderPage();
    for (const name of ['Import', 'Scan receipt', 'More']) {
      expect(screen.getByRole('button', { name }).className).toContain('meridian-btn--ghost');
    }
    expect(screen.getByRole('button', { name: 'Add transaction' }).className).toContain('meridian-btn--primary');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Transactions');
  });
});
