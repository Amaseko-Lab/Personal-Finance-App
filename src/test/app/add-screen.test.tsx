// @vitest-environment jsdom
// Issue 138: the phone Add screen (`/add`).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { AddRoute, LAST_ADD_ACCOUNT_KEY, acceptAmount, currencyDecimals } from '../../app/transactions/AddScreen';
import { saveTransaction } from '../../app/transactions/commands';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { ToastProvider } from '../../components/ui';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';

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

async function mount(seed?: (s: Store) => Promise<void>, entries: string[] = ['/add']): Promise<void> {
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
    await user.type(screen.getByLabelText('Note'), 'Lunch');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Added SGD 12.50 · Food')).toBeDefined();
    const [saved, ...rest] = await store.transactions.list();
    expect(rest).toEqual([]);
    expect(saved!.amount.minorUnits).toBe(-1250n);
    expect(saved!.amount.currency).toBe('SGD');
    expect(saved).toMatchObject({ accountId: 'checking', kind: 'expense', status: 'cleared', categoryId: 'food', memo: 'Lunch' });
    expect(amount).toHaveProperty('value', '');
    expect(screen.getByLabelText('Note')).toHaveProperty('value', '');
    expect(screen.getByRole('button', { name: 'Food' }).getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(amount);
    expect(localStorage.getItem(LAST_ADD_ACCOUNT_KEY)).toBe('checking');
  });

  it('saves income as money in, with nothing uncategorised added to it', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await user.click(screen.getByRole('button', { name: 'Income' }));
    expect(screen.getByRole('button', { name: 'Income' }).getAttribute('aria-pressed')).toBe('true');
    await press(user, '3', '0');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Added SGD 30.00');
    const [saved] = await store.transactions.list();
    expect(saved!.amount.minorUnits).toBe(3000n);
    expect(saved!.kind).toBe('income');
    expect(saved!.categoryId).toBeUndefined();
    expect(saved!.memo).toBeUndefined();
  });

  it('asks for an amount instead of saving zero or nothing', async () => {
    const user = userEvent.setup();
    await mount();
    await screen.findByLabelText('Amount in SGD');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter an amount.');
    await press(user, '0', 'Decimal point', '0');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter an amount.');
    expect(await store.transactions.list()).toEqual([]);
    expect(screen.getByLabelText('Amount in SGD').getAttribute('aria-invalid')).toBe('true');
  });

  it('puts the most used categories for the type first and keeps the rest behind More', async () => {
    const user = userEvent.setup();
    await mount(async (s) => {
      for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) await s.categories.create(createCategory({ id: `c${n}`, name: `C${n}` }));
      await spend('c8')(s); await spend('c8')(s); await spend('c7')(s);
      await spend('c5', 'income')(s);
    });
    await screen.findByLabelText('Amount in SGD');
    const chips = (): string[] => within(screen.getByRole('group', { name: 'Category' })).getAllByRole('button').map((b) => b.textContent ?? '');
    expect(chips()).toEqual(['C8', 'C7', 'C1', 'C2', 'C3', 'C4', 'More']);
    await user.click(screen.getByRole('button', { name: 'More' }));
    expect(chips()).toEqual(['C8', 'C7', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'Fewer']);
    // A category picked from the full list stays visible when the list folds.
    await user.click(screen.getByRole('button', { name: 'C6' }));
    await user.click(screen.getByRole('button', { name: 'Fewer' }));
    expect(chips()).toEqual(['C8', 'C7', 'C1', 'C2', 'C3', 'C4', 'C6', 'More']);
    await user.click(screen.getByRole('button', { name: 'Income' }));
    expect(chips()[0]).toBe('C5');
  });

  it('starts on the last account used', async () => {
    localStorage.setItem(LAST_ADD_ACCOUNT_KEY, 'savings');
    await mount((s) => s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' })).then(() => undefined));
    expect(await screen.findByLabelText('Account')).toHaveProperty('value', 'savings');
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

  it('Scan opens the receipt scanner, and Type comes back to the screen', async () => {
    const user = userEvent.setup();
    await mount();
    const scan = await screen.findByRole('button', { name: 'Scan a receipt' });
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
    await user.click(screen.getByRole('button', { name: 'Scan a receipt' }));
    const scanner = screen.getByRole('dialog', { name: 'Scan a receipt' });
    expect(screen.getByRole('form', { name: 'Add transaction' }).contains(scanner)).toBe(false);
    // The receipt review form's submit bubbles; it must not reach the capture form.
    fireEvent.submit(within(scanner).getByRole('button', { name: 'Type instead' }));
    expect(await store.transactions.list()).toEqual([]);
  });

  it('Transfer or split opens the full form on Transactions', async () => {
    const user = userEvent.setup();
    await mount();
    await user.click(await screen.findByRole('link', { name: 'Transfer or split' }));
    expect(screen.getByTestId('where').textContent).toBe('/transactions:{"addTransaction":true}');
  });
});

it('on desktop, /add opens the add form on Transactions', async () => {
  await mount();
  expect((await screen.findByTestId('where')).textContent).toBe('/transactions:{"addTransaction":true}');
});
