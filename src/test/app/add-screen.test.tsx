// @vitest-environment jsdom
// Issue 138: the phone Add screen (`/add`), rebuilt to the Meridian board (Add A1–A3).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { handleBack } from '../../components/ui/overlayBack';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { AddRoute, LAST_ADD_ACCOUNT_KEY, acceptAmount, amountLabel, currencyDecimals, dateButtonLabel } from '../../app/transactions/AddScreen';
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

describe('amountLabel', () => {
  it('groups thousands and fills the decimals, as the board shows the figure', () => {
    expect(amountLabel('1250', 2)).toBe('1,250.00');
    expect(amountLabel('12.5', 2)).toBe('12.50');
    expect(amountLabel('0.', 2)).toBe('0.00');
    expect(amountLabel('', 2)).toBe('0.00');
    expect(amountLabel('1234567', 0)).toBe('1,234,567');
  });
});

let store: Store;

function Where(): React.ReactElement {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}:{JSON.stringify(location.state)}</p>;
}

/** A toast surface per page, keyed like the shell's, so a route change drops it as in the app. */
function PageToasts({ children }: { readonly children: React.ReactNode }): React.ReactElement {
  const location = useLocation();
  return <ToastProvider key={location.pathname}>{children}</ToastProvider>;
}

async function mount(seed?: (s: Store) => Promise<void>, entries: (string | { pathname: string; state: unknown })[] = ['/add']): Promise<void> {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking', currency: 'SGD' }));
  await seed?.(store);
  render(
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <StoreProvider boot={() => Promise.resolve(store)}>
        <StoreReady loading={<p>Loading</p>} failed={(e) => <p>{e.message}</p>}>
          <PageToasts>
            <Routes>
              <Route path="/add" element={<AddRoute />} />
              <Route path="*" element={<Where />} />
            </Routes>
          </PageToasts>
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

  type User = ReturnType<typeof userEvent.setup>;
  const radio = (name: string): HTMLElement => within(screen.getByRole('radiogroup', { name: 'Money out or in' })).getByRole('radio', { name });
  const next = (user: User): Promise<void> => user.click(screen.getByRole('button', { name: 'Next' }));
  const save = (user: User): Promise<void> => user.click(screen.getByRole('button', { name: 'Save' }));

  it('Amount: types on the pad, then Next opens Details; Save records the exact expense and opens Activity', async () => {
    const user = userEvent.setup();
    await mount((s) => s.categories.create(createCategory({ id: 'food', name: 'Food' })).then(() => undefined));
    expect(await screen.findByRole('heading', { level: 1, name: 'New transaction' })).toBeDefined();
    const amount = screen.getByLabelText('Amount in SGD');
    await waitFor(() => expect(document.activeElement).toBe(amount));
    await press(user, '1', '2', 'Decimal point', '5', '0', '9');
    // A third decimal is refused, not rounded.
    expect(amount).toHaveProperty('value', '12.50');
    await press(user, 'Delete last digit');
    expect(amount).toHaveProperty('value', '12.5');
    expect(screen.getByText('From Checking')).toBeDefined();
    await next(user);

    expect(screen.getByRole('heading', { level: 1, name: 'Details' })).toBeDefined();
    expect(screen.queryByRole('group', { name: 'Number pad' })).toBeNull();
    expect(document.querySelector('.add-flow__pill')?.textContent).toBe('SGD−12.50');
    await user.type(screen.getByLabelText('Where'), 'Kopi & Toast');
    await user.click(within(screen.getByRole('group', { name: 'Category' })).getByRole('button', { name: 'Food' }));
    await save(user);

    expect(screen.getByTestId('where').textContent).toBe('/transactions:null');
    expect(await screen.findByText('Saved · Kopi & Toast')).toBeDefined();
    const [saved, ...rest] = await store.transactions.list();
    expect(rest).toEqual([]);
    expect(saved!.amount.minorUnits).toBe(-1250n);
    expect(saved!.amount.currency).toBe('SGD');
    expect(saved).toMatchObject({ accountId: 'checking', kind: 'expense', status: 'cleared', categoryId: 'food', memo: 'Kopi & Toast' });
    expect(saved!.date).toBe(todayIso());
    expect(localStorage.getItem(LAST_ADD_ACCOUNT_KEY)).toBe('checking');
  });

  it('Undo on the Saved toast removes the entry, and Put back brings it back', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await press(user, '8');
    await next(user);
    await save(user);
    expect(await screen.findByText('Saved · SGD 8.00')).toBeDefined();
    expect(await store.transactions.list()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Removed')).toBeDefined();
    expect(await store.transactions.list()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Put back' }));
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(1));
  });

  it('saves Money in as income, with nothing uncategorised added to it', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    expect(radio('− Money out').getAttribute('aria-checked')).toBe('true');
    await user.click(radio('+ Money in'));
    expect(radio('+ Money in').getAttribute('aria-checked')).toBe('true');
    expect(radio('− Money out').getAttribute('aria-checked')).toBe('false');
    await press(user, '3', '0');
    await next(user);
    expect(document.querySelector('.add-flow__pill')?.textContent).toBe('SGD+30.00');
    await save(user);
    await screen.findByText('Saved · SGD 30.00');
    const [saved, ...rest] = await store.transactions.list();
    expect(rest).toEqual([]);
    expect(saved!.amount.minorUnits).toBe(3000n);
    expect(saved).toMatchObject({ accountId: 'checking', kind: 'income', status: 'cleared', date: todayIso() });
    expect(saved!.categoryId).toBeUndefined();
    expect(saved!.memo).toBeUndefined();
  });

  it('offers Money out, Money in and Transfer, one chosen at a time', async () => {
    const user = userEvent.setup();
    await mount((s) => s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' })).then(() => undefined));
    await screen.findByLabelText('Amount in SGD');
    const group = screen.getByRole('radiogroup', { name: 'Money out or in' });
    expect(within(group).getAllByRole('radio').map((b) => b.textContent)).toEqual(['− Money out', '+ Money in', 'Transfer']);
    // The line under the amount names the account, and which way the money goes.
    const account: Record<string, string> = { '+ Money in': 'Into Checking', Transfer: 'From Checking', '− Money out': 'From Checking' };
    for (const name of ['+ Money in', 'Transfer', '− Money out']) {
      await user.click(radio(name));
      expect(within(group).getAllByRole('radio').filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.textContent)).toEqual([name]);
      expect(screen.getByText(account[name]!)).toBeDefined();
    }
  });

  it('hides Transfer when there is only one account to move between', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    expect(within(screen.getByRole('radiogroup', { name: 'Money out or in' })).getAllByRole('radio').map((b) => b.textContent))
      .toEqual(['− Money out', '+ Money in']);
    await press(user, '1');
    await next(user);
    // One account: shown as plain text, not a choice.
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText('Checking')).toBeDefined();
  });

  it('asks for an amount instead of going on with zero or nothing', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await next(user);
    expect(screen.getByRole('alert').textContent).toBe('Enter an amount.');
    await press(user, '0', 'Decimal point', '0');
    await next(user);
    expect(screen.getByRole('alert').textContent).toBe('Enter an amount.');
    expect(screen.getByRole('heading', { level: 1, name: 'New transaction' })).toBeDefined();
    expect(screen.getByLabelText('Amount in SGD').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(screen.getByLabelText('Amount in SGD'));
    expect(await store.transactions.list()).toEqual([]);
  });

  it('Back on Details keeps the amount', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await press(user, '4', '2');
    await next(user);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Amount in SGD')).toHaveProperty('value', '42');
  });

  it('shows the five most used categories for the type, then More; the pick is marked by more than colour', async () => {
    const user = userEvent.setup();
    await mount(async (s) => {
      for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) await s.categories.create(createCategory({ id: `c${n}`, name: `C${n}` }));
      await s.categories.create(createCategory({ id: 'old', name: 'Old', archived: true }));
      await spend('c8')(s); await spend('c8')(s); await spend('c7')(s);
      await spend('c5', 'income')(s);
    });
    await screen.findByLabelText('Amount in SGD');
    await press(user, '1');
    await next(user);
    const row = (): HTMLElement => screen.getByRole('group', { name: 'Category' });
    const chips = (): string[] => within(row()).getAllByRole('button').map((b) => b.textContent ?? '');
    expect(chips()).toEqual(['C8', 'C7', 'C1', 'C2', 'C3', 'More…']);
    await user.click(within(row()).getByRole('button', { name: 'More…' }));
    expect(chips()).toEqual(['C8', 'C7', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'Fewer']);

    const c6 = within(row()).getByRole('button', { name: 'C6' });
    expect(c6.querySelector('svg')).toBeNull();
    await user.click(c6);
    expect(c6.getAttribute('aria-pressed')).toBe('true');
    expect(c6.querySelector('svg')).not.toBeNull();
    // Fewer keeps the pick in view.
    await user.click(within(row()).getByRole('button', { name: 'Fewer' }));
    expect(chips()).toEqual(['C8', 'C7', 'C1', 'C2', 'C3', 'C6', 'More…']);
    // Tapping the pick again unselects it.
    await user.click(within(row()).getByRole('button', { name: 'C6' }));
    expect(chips()).toEqual(['C8', 'C7', 'C1', 'C2', 'C3', 'More…']);

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(radio('+ Money in'));
    await next(user);
    expect(chips()[0]).toBe('C5');
  });

  it('suggests the category last used with the same Where, until one is tapped', async () => {
    const user = userEvent.setup();
    await mount(async (s) => {
      await s.categories.create(createCategory({ id: 'food', name: 'Food' }));
      await s.categories.create(createCategory({ id: 'fun', name: 'Fun' }));
      await saveTransaction(s, null, {
        accountId: 'checking', date: '2026-11-01', kind: 'expense', status: 'cleared', categoryId: 'food', memo: 'Kopi & Toast',
        amount: Money.fromDecimalString('-3', 'SGD'),
      });
    });
    await screen.findByLabelText('Amount in SGD');
    await press(user, '5');
    await next(user);
    expect(screen.queryByText('· suggested')).toBeNull();
    await user.type(screen.getByLabelText('Where'), 'kopi & toast');
    expect(screen.getByText('· suggested')).toBeDefined();
    expect(within(screen.getByRole('group', { name: /^Category/ })).getByRole('button', { name: 'Food' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(within(screen.getByRole('group', { name: /^Category/ })).getByRole('button', { name: 'Fun' }));
    expect(screen.queryByText('· suggested')).toBeNull();
    await user.type(screen.getByLabelText('Where'), '!');
    expect(within(screen.getByRole('group', { name: /^Category/ })).getByRole('button', { name: 'Fun' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('Split… in the category row opens the full form on Transactions', async () => {
    const user = userEvent.setup();
    await mount((s) => s.categories.create(createCategory({ id: 'food', name: 'Food' })).then(() => undefined));
    await screen.findByLabelText('Amount in SGD');
    await press(user, '1');
    await next(user);
    const link = screen.getByRole('link', { name: 'Split across categories' });
    expect(link.textContent).toBe('Split…');
    expect(link.getAttribute('href')).toBe('/transactions');
    await user.click(link);
    expect(screen.getByTestId('where').textContent).toBe('/transactions:{"addTransaction":true}');
  });

  it('starts on the last account used', async () => {
    const user = userEvent.setup();
    localStorage.setItem(LAST_ADD_ACCOUNT_KEY, 'savings');
    await mount((s) => s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' })).then(() => undefined));
    await screen.findByLabelText('Amount in SGD');
    expect(screen.getByText('From Savings')).toBeDefined();
    await press(user, '1');
    await next(user);
    expect(screen.getByLabelText('Account')).toHaveProperty('value', 'savings');
  });

  it('Account and Date on Details change what is saved', async () => {
    const user = userEvent.setup();
    await mount((s) => s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' })).then(() => undefined));
    await screen.findByLabelText('Amount in SGD');
    await press(user, '9');
    await next(user);
    const dateBtn = screen.getByRole('button', { name: 'Date Today' });
    expect(dateBtn.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById(dateBtn.getAttribute('aria-controls')!)).not.toBeNull();
    await user.click(dateBtn);
    expect(dateBtn.getAttribute('aria-expanded')).toBe('true');
    fireEvent.change(screen.getByLabelText('Pick a date'), { target: { value: '2020-03-05' } });
    expect(screen.getByRole('button', { name: 'Date 5 Mar 2020' })).toBe(dateBtn);
    await user.selectOptions(screen.getByLabelText('Account'), 'savings');
    await user.type(screen.getByLabelText('Where'), '  Rent share ');
    await save(user);
    await screen.findByText('Saved · Rent share');
    const [saved] = await store.transactions.list();
    expect(saved).toMatchObject({ accountId: 'savings', date: '2020-03-05', kind: 'expense', memo: 'Rent share' });
    expect(saved!.amount.minorUnits).toBe(-900n);
    expect(localStorage.getItem(LAST_ADD_ACCOUNT_KEY)).toBe('savings');
  });

  it('a bad date opens the Date field with the error and saves nothing', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await press(user, '5');
    await next(user);
    await user.click(screen.getByRole('button', { name: 'Date Today' }));
    fireEvent.change(screen.getByLabelText('Pick a date'), { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: 'Date Choose a date' }));
    expect(screen.queryByLabelText('Pick a date')).toBeNull();
    await save(user);
    expect(screen.getByText('Choose a date.')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Date Choose a date' }).getAttribute('aria-expanded')).toBe('true');
    expect(await store.transactions.list()).toEqual([]);
  });

  describe('Transfer', () => {
    const accounts = async (s: Store): Promise<void> => {
      await s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' }));
      await s.accounts.create(createAccount({ id: 'usd', name: 'Dollar account', type: 'checking', currency: 'USD' }));
    };

    it('asks for the To account instead of a category and saves both legs through the transfer path', async () => {
      const user = userEvent.setup();
      await mount(async (s) => {
        await s.categories.create(createCategory({ id: 'food', name: 'Food' }));
        await s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' }));
      });
      await screen.findByLabelText('Amount in SGD');
      await user.click(radio('Transfer'));
      expect(screen.getByText('From Checking')).toBeDefined();
      await press(user, '2', '5');
      await next(user);
      expect(screen.queryByRole('group', { name: /^Category/ })).toBeNull();
      expect(screen.queryByLabelText('Where')).toBeNull();
      expect(screen.queryByRole('link', { name: 'Split across categories' })).toBeNull();
      const to = screen.getByRole('group', { name: 'To account' });
      // Only the accounts other than the From account.
      expect(within(to).getAllByRole('button').map((b) => b.textContent)).toEqual(['Savings']);
      await user.click(within(to).getByRole('button', { name: 'Savings' }));
      expect(within(to).getByRole('button', { name: 'Savings' }).getAttribute('aria-pressed')).toBe('true');
      expect(within(to).getByRole('button', { name: 'Savings' }).querySelector('svg')).not.toBeNull();
      await user.type(screen.getByLabelText('Note'), 'Top up');
      await save(user);

      expect(await screen.findByText('Saved · Checking → Savings')).toBeDefined();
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
      // Undo removes both legs.
      await user.click(screen.getByRole('button', { name: 'Undo' }));
      await screen.findByText('Removed');
      expect(await store.transactions.list()).toEqual([]);
    });

    it('needs a To account, and not the From account itself', async () => {
      const user = userEvent.setup();
      await mount(accounts);
      await screen.findByLabelText('Amount in SGD');
      await user.click(radio('Transfer'));
      await press(user, '4');
      await next(user);
      await save(user);
      expect(screen.getByRole('alert').textContent).toBe('Choose the account the money goes to.');
      expect(await store.transactions.list()).toEqual([]);
      // Choosing it clears the error; making it the From account empties the choice again.
      await user.click(within(screen.getByRole('group', { name: 'To account' })).getByRole('button', { name: 'Savings' }));
      expect(screen.queryByRole('alert')).toBeNull();
      await user.selectOptions(screen.getByLabelText('From account'), 'savings');
      const to = screen.getByRole('group', { name: 'To account' });
      expect(within(to).getAllByRole('button').map((b) => b.textContent)).toEqual(['Checking', 'Dollar account']);
      expect(within(to).getAllByRole('button').every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);
      await save(user);
      expect(screen.getByRole('alert').textContent).toBe('Choose the account the money goes to.');
      expect(await store.transactions.list()).toEqual([]);
    });

    it('refuses a To account in another currency', async () => {
      const user = userEvent.setup();
      await mount(accounts);
      await screen.findByLabelText('Amount in SGD');
      await user.click(radio('Transfer'));
      await press(user, '4');
      await next(user);
      await user.click(within(screen.getByRole('group', { name: 'To account' })).getByRole('button', { name: 'Dollar account' }));
      await save(user);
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
    expect(radio('Transfer').getAttribute('aria-checked')).toBe('true');
    cleanup();
    await store.close();
    await mount(undefined, [{ pathname: '/add', state: { scan: true } }]);
    expect(await screen.findByRole('dialog', { name: 'Scan a receipt' })).toBeDefined();
  });

  it('ignores a starting state it does not know', async () => {
    await mount(undefined, [{ pathname: '/add', state: { mode: 'refund', scan: 'yes' } }]);
    await screen.findByLabelText('Amount in SGD');
    expect(radio('− Money out').getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('dialog', { name: 'Scan a receipt' })).toBeNull();
  });

  it('Other ways to add: Scan receipt opens the scanner and Type comes back; Import statement opens the import on Activity', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    const ways = screen.getByRole('navigation', { name: 'Other ways to add' });
    const scan = within(ways).getByRole('button', { name: 'Scan receipt' });
    await user.click(scan);
    const scanner = screen.getByRole('dialog', { name: 'Scan a receipt' });
    await user.click(within(scanner).getByRole('button', { name: 'Type instead' }));
    expect(screen.queryByRole('dialog', { name: 'Scan a receipt' })).toBeNull();
    expect(document.activeElement).toBe(scan);
    await user.click(within(ways).getByRole('link', { name: 'Import statement' }));
    expect(screen.getByTestId('where').textContent).toBe('/transactions:{"importTransactions":true}');
  });

  it('a submit inside the scanner never saves the half-typed entry', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await press(user, '5');
    await user.click(screen.getByRole('button', { name: 'Scan receipt' }));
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
    await user.click(screen.getByRole('button', { name: 'Scan receipt' }));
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

  it('on Details, Back goes back to the amount', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await press(user, '3');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(back()).toBe(true);
    expect(screen.getByLabelText('Amount in SGD')).toHaveProperty('value', '3');
    expect(screen.queryByRole('alertdialog')).toBeNull();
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
});

it('on desktop, /add opens the add form on Transactions', async () => {
  await mount();
  expect((await screen.findByTestId('where')).textContent).toBe('/transactions:{"addTransaction":true}');
});
