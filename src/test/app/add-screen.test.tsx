// @vitest-environment jsdom
// Issue 138: the phone Add screen (`/add`).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { handleBack } from '../../components/ui/overlayBack';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { AddRoute, LAST_ADD_ACCOUNT_KEY, acceptAmount, currencyDecimals, dateButtonLabel } from '../../app/transactions/AddScreen';
import { saveTransaction } from '../../app/transactions/commands';
import { todayIso } from '../../app/transactions/TransactionForm';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { ToastProvider } from '../../components/ui';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';

describe('dateButtonLabel', () => {
  it('says Today and Yesterday, else the day and month, with the year only when it differs', () => {
    expect(dateButtonLabel('2026-11-15', '2026-11-15')).toBe('Today');
    expect(dateButtonLabel('2026-11-14', '2026-11-15')).toBe('Yesterday');
    expect(dateButtonLabel('2026-10-12', '2026-11-15')).toBe('12 Oct');
    expect(dateButtonLabel('2025-10-12', '2026-11-15')).toBe('12 Oct 2025');
    expect(dateButtonLabel('2026-03-01', '2026-03-02')).toBe('Yesterday');
    expect(dateButtonLabel('2025-12-31', '2026-01-01')).toBe('Yesterday');
    expect(dateButtonLabel('', '2026-11-15')).toBe('Choose a date');
  });
});

describe('acceptAmount', () => {
  it('keeps whole digits and at most the currency’s decimals, never a sign or grouping', () => {
    expect(acceptAmount('12.5', 2)).toBe('12.5');
    expect(acceptAmount('12.50', 2)).toBe('12.50');
    expect(acceptAmount('12.505', 2)).toBeNull();
    expect(acceptAmount('.', 2)).toBe('0.');
    expect(acceptAmount('007', 2)).toBe('7');
    expect(acceptAmount('0.5', 2)).toBe('0.5');
    expect(acceptAmount('', 2)).toBe('');
    expect(acceptAmount('12.', 0)).toBeNull();
    expect(acceptAmount('-5', 2)).toBeNull();
    expect(acceptAmount('1,000', 2)).toBeNull();
    expect(acceptAmount('123456789', 2)).toBe('123456789');
    expect(acceptAmount('1234567890', 2)).toBeNull();
  });

  it('reads the decimals from the currency, capped at the ledger’s two', () => {
    expect(currencyDecimals('SGD')).toBe(2);
    expect(currencyDecimals('JPY')).toBe(0);
    expect(currencyDecimals('KWD')).toBe(2);
  });
});

let store: Store;

function Where(): React.ReactElement {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}:{JSON.stringify(location.state)}</p>;
}

async function mount(seed?: (s: Store) => Promise<void>, entries: (string | { pathname: string; state: unknown })[] = ['/add']): Promise<void> {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking', currency: 'SGD' }));
  await seed?.(store);
  render(
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <StoreProvider boot={() => Promise.resolve(store)}>
        <StoreReady loading={<p>Loading</p>} failed={(e) => <p>{e.message}</p>}>
          <ToastProvider>
            <Routes>
              <Route path="/add" element={<AddRoute />} />
              <Route path="*" element={<Where />} />
            </Routes>
          </ToastProvider>
        </StoreReady>
      </StoreProvider>
    </MemoryRouter>,
  );
}

function pad(): HTMLElement {
  return screen.getByRole('group', { name: 'Number pad' });
}

async function press(user: ReturnType<typeof userEvent.setup>, ...keys: string[]): Promise<void> {
  for (const key of keys) await user.click(within(pad()).getByRole('button', { name: key }));
}

function spend(categoryId: string, kind: 'expense' | 'income' = 'expense') {
  return (s: Store) => saveTransaction(s, null, {
    accountId: 'checking', date: '2026-11-01', kind, status: 'cleared', categoryId,
    amount: kind === 'expense' ? Money.fromDecimalString('-1', 'SGD') : Money.fromDecimalString('1', 'SGD'),
  }).then(() => undefined);
}

afterEach(async () => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); await store?.close(); });

describe('on a phone', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  });

  it('types on the pad, saves an exact expense, then clears for the next one', async () => {
    const user = userEvent.setup();
    await mount((s) => s.categories.create(createCategory({ id: 'food', name: 'Food' })).then(() => undefined));
    const amount = await screen.findByLabelText('Amount in SGD');
    await waitFor(() => expect(document.activeElement).toBe(amount));
    await press(user, '1', '2', 'Decimal point', '5', '0', '9');
    // A third decimal is refused, not rounded.
    expect(amount).toHaveProperty('value', '12.50');
    await press(user, 'Delete last digit');
    expect(amount).toHaveProperty('value', '12.5');
    await user.click(within(screen.getByRole('group', { name: 'Category' })).getByRole('button', { name: 'Food' }));
    expect(screen.getByRole('button', { name: 'Add a note' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByLabelText('Note')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add a note' }));
    // Opening the note focuses it.
    expect(document.activeElement).toBe(screen.getByLabelText('Note'));
    await user.type(screen.getByLabelText('Note'), 'Lunch');
    expect(screen.getByRole('button', { name: 'Lunch' }).getAttribute('aria-expanded')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Save expense' }));

    expect(await screen.findByText('Added SGD 12.50 · Food')).toBeDefined();
    const [saved, ...rest] = await store.transactions.list();
    expect(rest).toEqual([]);
    expect(saved!.amount.minorUnits).toBe(-1250n);
    expect(saved!.amount.currency).toBe('SGD');
    expect(saved).toMatchObject({ accountId: 'checking', kind: 'expense', status: 'cleared', categoryId: 'food', memo: 'Lunch' });
    expect(saved!.date).toBe(todayIso());
    expect(amount).toHaveProperty('value', '');
    expect(screen.getByLabelText('Note')).toHaveProperty('value', '');
    expect(screen.getByRole('button', { name: 'Add a note' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Food' }).getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(amount);
    expect(localStorage.getItem(LAST_ADD_ACCOUNT_KEY)).toBe('checking');
  });

  it('saves income as money in, shown with a plus, with nothing uncategorised added to it', async () => {
    const user = userEvent.setup();
    await mount();
    const amount = await screen.findByLabelText('Amount in SGD');
    expect(document.querySelector('.add-screen__plus')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Income' }));
    expect(screen.getByRole('button', { name: 'Income' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Expense' }).getAttribute('aria-pressed')).toBe('false');
    // The plus is decoration; the input keeps its own name.
    const plus = document.querySelector('.add-screen__plus');
    expect(plus?.textContent).toBe('+');
    expect(plus?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByLabelText('Amount in SGD')).toBe(amount);
    await press(user, '3', '0');
    await user.click(screen.getByRole('button', { name: 'Save income' }));
    await screen.findByText('Added SGD 30.00');
    const [saved, ...rest] = await store.transactions.list();
    expect(rest).toEqual([]);
    expect(saved!.amount.minorUnits).toBe(3000n);
    expect(saved).toMatchObject({ accountId: 'checking', kind: 'income', status: 'cleared', date: todayIso() });
    expect(saved!.categoryId).toBeUndefined();
    expect(saved!.memo).toBeUndefined();
  });

  it('offers Expense, Income and Transfer, and Save says which one it saves', async () => {
    const user = userEvent.setup();
    await mount((s) => s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' })).then(() => undefined));
    await screen.findByLabelText('Amount in SGD');
    const type = screen.getByRole('group', { name: 'Type' });
    expect(within(type).getAllByRole('button').map((b) => b.textContent)).toEqual(['Expense', 'Income', 'Transfer']);
    expect(screen.getByRole('button', { name: 'Save expense' })).toBeDefined();
    for (const [name, save] of [['Income', 'Save income'], ['Transfer', 'Save transfer'], ['Expense', 'Save expense']] as const) {
      await user.click(within(type).getByRole('button', { name }));
      expect(within(type).getByRole('button', { name }).getAttribute('aria-pressed')).toBe('true');
      expect(within(type).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
      expect(screen.getByRole('button', { name: save })).toBeDefined();
    }
  });

  it('puts the amount on a card, and the category, date, account and note together on another', async () => {
    await mount((s) => s.categories.create(createCategory({ id: 'food', name: 'Food' })).then(() => undefined));
    const amount = await screen.findByLabelText(/^Amount in /);
    const amountCard = amount.closest('.m-card')!;
    expect(amountCard).not.toBeNull();
    const details = screen.getByRole('group', { name: 'Category' }).closest('.m-card')!;
    expect(details).not.toBeNull();
    expect(details).not.toBe(amountCard);
    expect(within(details as HTMLElement).getByRole('button', { name: 'Add a note' })).toBeDefined();
    // The pad and Save stay outside the cards.
    expect(screen.getByRole('group', { name: 'Number pad' }).closest('.m-card')).toBeNull();
  });

  it('hides Transfer when there is only one account to move between', async () => {
    await mount();
    await screen.findByLabelText('Amount in SGD');
    const type = screen.getByRole('group', { name: 'Type' });
    expect(within(type).getAllByRole('button').map((b) => b.textContent)).toEqual(['Expense', 'Income']);
    // One account: shown as plain text, not a button.
    expect(screen.queryByRole('button', { name: 'Checking' })).toBeNull();
    expect(screen.getByText('Checking')).toBeDefined();
  });

  it('asks for an amount instead of saving zero or nothing', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await user.click(screen.getByRole('button', { name: 'Save expense' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter an amount.');
    await press(user, '0', 'Decimal point', '0');
    await user.click(screen.getByRole('button', { name: 'Save expense' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter an amount.');
    expect(await store.transactions.list()).toEqual([]);
    expect(screen.getByLabelText('Amount in SGD').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(screen.getByLabelText('Amount in SGD'));
  });

  it('shows every active category in one row, most used for the type first, the pick marked by more than colour', async () => {
    const user = userEvent.setup();
    await mount(async (s) => {
      for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) await s.categories.create(createCategory({ id: `c${n}`, name: `C${n}` }));
      await s.categories.create(createCategory({ id: 'old', name: 'Old', archived: true }));
      await spend('c8')(s); await spend('c8')(s); await spend('c7')(s);
      await spend('c5', 'income')(s);
    });
    await screen.findByLabelText('Amount in SGD');
    const row = (): HTMLElement => screen.getByRole('group', { name: 'Category' });
    const chips = (): string[] => within(row()).getAllByRole('button').map((b) => b.textContent ?? '');
    expect(chips()).toEqual(['C8', 'C7', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6']);
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fewer' })).toBeNull();

    const c6 = within(row()).getByRole('button', { name: 'C6' });
    expect(c6.querySelector('svg')).toBeNull();
    await user.click(c6);
    expect(c6.getAttribute('aria-pressed')).toBe('true');
    expect(c6.querySelector('svg')).not.toBeNull();
    expect(chips()).toEqual(['C8', 'C7', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6']);
    expect(within(row()).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
    // Tapping the pick again unselects it.
    await user.click(c6);
    expect(c6.getAttribute('aria-pressed')).toBe('false');
    expect(c6.querySelector('svg')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Income' }));
    expect(chips()[0]).toBe('C5');
  });

  it('Split… in the category row opens the full form on Transactions', async () => {
    const user = userEvent.setup();
    await mount((s) => s.categories.create(createCategory({ id: 'food', name: 'Food' })).then(() => undefined));
    const link = await screen.findByRole('link', { name: 'Split across categories' });
    expect(link.textContent).toBe('Split…');
    expect(link.getAttribute('href')).toBe('/transactions');
    expect(within(screen.getByRole('group', { name: 'Category' })).getAllByRole('link')).toEqual([link]);
    expect(screen.queryByRole('link', { name: 'Transfer or split' })).toBeNull();
    await user.click(link);
    expect(screen.getByTestId('where').textContent).toBe('/transactions:{"addTransaction":true}');
  });

  it('starts on the last account used', async () => {
    const user = userEvent.setup();
    localStorage.setItem(LAST_ADD_ACCOUNT_KEY, 'savings');
    await mount((s) => s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' })).then(() => undefined));
    const button = await screen.findByRole('button', { name: 'Savings' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    await user.click(button);
    expect(screen.getByLabelText('Account')).toHaveProperty('value', 'savings');
  });

  it('Date, Account and Note each open their own field, one at a time, and change what is saved', async () => {
    const user = userEvent.setup();
    await mount((s) => s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' })).then(() => undefined));
    await screen.findByLabelText('Amount in SGD');
    const dateBtn = screen.getByRole('button', { name: 'Today' });
    const accountBtn = screen.getByRole('button', { name: 'Checking' });
    const noteBtn = screen.getByRole('button', { name: 'Add a note' });
    for (const b of [dateBtn, accountBtn, noteBtn]) {
      expect(b.getAttribute('aria-expanded')).toBe('false');
      expect(document.getElementById(b.getAttribute('aria-controls')!)).not.toBeNull();
    }

    await user.click(dateBtn);
    expect(dateBtn.getAttribute('aria-expanded')).toBe('true');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2020-03-05' } });
    expect(screen.getByRole('button', { name: '5 Mar 2020' })).toBe(dateBtn);

    await user.click(accountBtn);
    expect(dateBtn.getAttribute('aria-expanded')).toBe('false');
    expect(accountBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByLabelText('Date')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Account'), 'savings');
    expect(screen.getByRole('button', { name: 'Savings' })).toBe(accountBtn);

    await user.click(noteBtn);
    expect(accountBtn.getAttribute('aria-expanded')).toBe('false');
    await user.type(screen.getByLabelText('Note'), '  Rent share ');

    await press(user, '9');
    await user.click(screen.getByRole('button', { name: 'Save expense' }));
    await screen.findByText('Added SGD 9.00');
    const [saved] = await store.transactions.list();
    expect(saved).toMatchObject({ accountId: 'savings', date: '2020-03-05', kind: 'expense', memo: 'Rent share' });
    expect(saved!.amount.minorUnits).toBe(-900n);
    expect(localStorage.getItem(LAST_ADD_ACCOUNT_KEY)).toBe('savings');
    // The type, account and date stay for the next entry.
    expect(screen.getByRole('button', { name: '5 Mar 2020' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Savings' })).toBeDefined();
  });

  it('a bad date opens the Date field with the error and saves nothing', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await user.click(screen.getByRole('button', { name: 'Today' }));
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: 'Choose a date' }));
    expect(screen.queryByLabelText('Date')).toBeNull();
    await press(user, '5');
    await user.click(screen.getByRole('button', { name: 'Save expense' }));
    expect(screen.getByRole('alert').textContent).toBe('Choose a date.');
    expect(screen.getByRole('button', { name: 'Choose a date' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText('Date')).toBeDefined();
    expect(await store.transactions.list()).toEqual([]);
  });

  describe('Transfer in place', () => {
    const accounts = async (s: Store): Promise<void> => {
      await s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' }));
      await s.accounts.create(createAccount({ id: 'usd', name: 'Dollar account', type: 'checking', currency: 'USD' }));
    };

    it('swaps the categories for the To account and saves both legs through the transfer path', async () => {
      const user = userEvent.setup();
      await mount(async (s) => {
        await s.categories.create(createCategory({ id: 'food', name: 'Food' }));
        await s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' }));
      });
      await screen.findByLabelText('Amount in SGD');
      await user.click(screen.getByRole('button', { name: 'Transfer' }));
      expect(screen.queryByRole('group', { name: 'Category' })).toBeNull();
      expect(screen.queryByRole('link', { name: 'Split across categories' })).toBeNull();
      const to = screen.getByRole('group', { name: 'To account' });
      // Only the accounts other than the From account.
      expect(within(to).getAllByRole('button').map((b) => b.textContent)).toEqual(['Savings']);
      expect(screen.getByRole('button', { name: 'From Checking' })).toBeDefined();
      await press(user, '2', '5');
      await user.click(within(to).getByRole('button', { name: 'Savings' }));
      expect(within(to).getByRole('button', { name: 'Savings' }).getAttribute('aria-pressed')).toBe('true');
      expect(within(to).getByRole('button', { name: 'Savings' }).querySelector('svg')).not.toBeNull();
      await user.click(screen.getByRole('button', { name: 'Add a note' }));
      await user.type(screen.getByLabelText('Note'), 'Top up');
      await user.click(screen.getByRole('button', { name: 'Save transfer' }));

      expect(await screen.findByText('Added SGD 25.00 · Checking → Savings')).toBeDefined();
      const legs = await store.transactions.list();
      expect(legs).toHaveLength(2);
      const out = legs.find((t) => t.accountId === 'checking')!;
      const into = legs.find((t) => t.accountId === 'savings')!;
      expect(out.amount.minorUnits).toBe(-2500n);
      expect(into.amount.minorUnits).toBe(2500n);
      expect(out.transferId).toBeDefined();
      expect(into.transferId).toBe(out.transferId);
      expect(out).toMatchObject({ kind: 'transfer', status: 'cleared', date: todayIso(), memo: 'Top up' });
      expect(into).toMatchObject({ kind: 'transfer', status: 'cleared', date: todayIso(), memo: 'Top up' });
      expect(out.categoryId).toBeUndefined();
      // Cleared for the next one; the type stays Transfer.
      expect(screen.getByLabelText('Amount in SGD')).toHaveProperty('value', '');
      expect(screen.getByRole('button', { name: 'Save transfer' })).toBeDefined();
    });

    it('needs a To account, and not the From account itself', async () => {
      const user = userEvent.setup();
      await mount(accounts);
      await screen.findByLabelText('Amount in SGD');
      await user.click(screen.getByRole('button', { name: 'Transfer' }));
      await press(user, '4');
      await user.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(screen.getByRole('alert').textContent).toBe('Choose the account the money goes to.');
      expect(await store.transactions.list()).toEqual([]);
      // Choosing it clears the error; making it the From account empties the choice again.
      await user.click(within(screen.getByRole('group', { name: 'To account' })).getByRole('button', { name: 'Savings' }));
      expect(screen.queryByRole('alert')).toBeNull();
      await user.click(screen.getByRole('button', { name: 'From Checking' }));
      await user.selectOptions(screen.getByLabelText('From account'), 'savings');
      const to = screen.getByRole('group', { name: 'To account' });
      expect(within(to).getAllByRole('button').map((b) => b.textContent)).toEqual(['Checking', 'Dollar account']);
      expect(within(to).getAllByRole('button').every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);
      await user.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(screen.getByRole('alert').textContent).toBe('Choose the account the money goes to.');
      expect(await store.transactions.list()).toEqual([]);
    });

    it('refuses a To account in another currency', async () => {
      const user = userEvent.setup();
      await mount(accounts);
      await screen.findByLabelText('Amount in SGD');
      await user.click(screen.getByRole('button', { name: 'Transfer' }));
      await press(user, '4');
      await user.click(within(screen.getByRole('group', { name: 'To account' })).getByRole('button', { name: 'Dollar account' }));
      await user.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(screen.getByRole('alert').textContent).toBe('Choose an account in the same currency; transfers between currencies are not supported.');
      expect(await store.transactions.list()).toEqual([]);
    });
  });

  it('Close goes back, or home when the screen was opened directly', async () => {
    const user = userEvent.setup();
    await mount(undefined, ['/transactions', '/add']);
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    expect(screen.getByTestId('where').textContent).toBe('/transactions:null');
    cleanup(); await store.close();
    await mount();
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    expect(screen.getByTestId('where').textContent).toBe('/:null');
  });

  it('opens on Transfer, or with the scanner open, when Home\'s quick actions ask for it', async () => {
    await mount(async (s) => {
      await s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' }));
    }, [{ pathname: '/add', state: { mode: 'transfer' } }]);
    await screen.findByLabelText('Amount in SGD');
    expect(screen.getByRole('button', { name: 'Transfer' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Save transfer' })).toBeDefined();
    cleanup();
    await store.close();
    await mount(undefined, [{ pathname: '/add', state: { scan: true } }]);
    expect(await screen.findByRole('dialog', { name: 'Scan a receipt' })).toBeDefined();
  });

  it('ignores a starting state it does not know', async () => {
    await mount(undefined, [{ pathname: '/add', state: { mode: 'refund', scan: 'yes' } }]);
    await screen.findByLabelText('Amount in SGD');
    expect(screen.getByRole('button', { name: 'Expense' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('dialog', { name: 'Scan a receipt' })).toBeNull();
  });

  it('Scan opens the receipt scanner, and Type comes back to the screen', async () => {
    const user = userEvent.setup();
    await mount();
    const scan = await screen.findByRole('button', { name: 'Scan a receipt instead' });
    await user.click(scan);
    const scanner = screen.getByRole('dialog', { name: 'Scan a receipt' });
    await user.click(within(scanner).getByRole('button', { name: 'Type instead' }));
    expect(screen.queryByRole('dialog', { name: 'Scan a receipt' })).toBeNull();
    expect(document.activeElement).toBe(scan);
  });

  it('a submit inside the scanner never saves the half-typed entry', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await press(user, '5');
    await user.click(screen.getByRole('button', { name: 'Scan a receipt instead' }));
    const scanner = screen.getByRole('dialog', { name: 'Scan a receipt' });
    expect(screen.getByRole('form', { name: 'Add transaction' }).contains(scanner)).toBe(false);
    // The receipt review form's submit bubbles; it must not reach the capture form.
    fireEvent.submit(within(scanner).getByRole('button', { name: 'Type instead' }));
    expect(await store.transactions.list()).toEqual([]);
  });
});

describe('Android Back on the Add screen (audit A01)', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  });
  const back = (): boolean => { let handled = false; act(() => { handled = handleBack(); }); return handled; };

  it('closes the scan sheet first and keeps the typed entry', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await press(user, '7');
    await user.click(screen.getByRole('button', { name: 'Scan a receipt instead' }));
    expect(screen.getByRole('dialog', { name: 'Scan a receipt' })).toBeDefined();
    expect(back()).toBe(true);
    expect(screen.queryByRole('dialog', { name: 'Scan a receipt' })).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByLabelText('Amount in SGD')).toHaveProperty('value', '7');
  });

  it('with nothing typed, Back is left to the shell (route history)', async () => {
    await mount();
    await screen.findByLabelText('Amount in SGD');
    expect(handleBack()).toBe(false);
  });

  it('with an entry typed, Back asks first; Keep editing keeps it, Discard leaves', async () => {
    const user = userEvent.setup();
    await mount(undefined, ['/transactions', '/add']);
    await screen.findByLabelText('Amount in SGD');
    await press(user, '7');
    expect(back()).toBe(true);
    expect(screen.getByRole('alertdialog', { name: 'Discard this entry?' })).toBeDefined();
    // Back again answers the question with "keep".
    expect(back()).toBe(true);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByLabelText('Amount in SGD')).toHaveProperty('value', '7');
    expect(back()).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Amount in SGD')).toHaveProperty('value', '7');
    expect(back()).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Discard entry' }));
    expect(screen.getByTestId('where').textContent).toBe('/transactions:null');
  });

  it('no longer guards once the entry is saved', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await press(user, '4');
    await user.click(screen.getByRole('button', { name: 'Save expense' }));
    await screen.findByText('Added SGD 4.00');
    expect(handleBack()).toBe(false);
  });
});

it('on desktop, /add opens the add form on Transactions', async () => {
  await mount();
  expect((await screen.findByTestId('where')).textContent).toBe('/transactions:{"addTransaction":true}');
});
