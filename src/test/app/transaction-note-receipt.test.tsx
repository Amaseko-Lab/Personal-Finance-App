// @vitest-environment jsdom
/**
 * The separate Note and receipt photo (Meridian board, Add details): entered on
 * Add, shown in Transaction details, changed in the edit form, and found by
 * Activity search. The photo itself is shrunk by a canvas in the browser, so
 * here the shrink step is replaced by fixed bytes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { AddRoute } from '../../app/transactions/AddScreen';
import { TransactionsPage } from '../../app/transactions/TransactionsPage';
import { saveTransaction } from '../../app/transactions/commands';
import { DEFAULT_QUERY, queryTransactions } from '../../app/transactions/query';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { ToastProvider } from '../../components/ui';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { ReceiptFileError } from '../../receipts/file';
import { createMemoryStore, type Store } from '../../store';

const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const OTHER_PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9]);

const shrink = vi.hoisted(() => ({ next: null as null | (() => Promise<unknown>) }));
vi.mock('../../receipts/photo', () => ({
  shrinkReceiptPhoto: () => (shrink.next !== null ? shrink.next() : Promise.resolve({ mime: 'image/jpeg', data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) })),
  receiptPhotoUrl: () => 'blob:receipt-photo',
}));

const sgd = (s: string): Money => Money.fromDecimalString(s, 'SGD');
const picture = (): File => new File([new Uint8Array([1, 2, 3])], 'receipt.jpg', { type: 'image/jpeg' });

let store: Store | undefined;

beforeEach(() => {
  shrink.next = null;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  // jsdom has no object URLs.
  URL.revokeObjectURL = () => undefined;
});
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); await store?.close(); store = undefined; });

function Where(): React.ReactElement {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

async function mountAdd(): Promise<ReturnType<typeof userEvent.setup>> {
  const s = await createMemoryStore();
  store = s;
  await s.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking', currency: 'SGD' }));
  await s.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings', currency: 'SGD' }));
  render(
    <MemoryRouter initialEntries={['/add']}>
      <StoreProvider boot={() => Promise.resolve(s)}>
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
  const user = userEvent.setup();
  await screen.findByLabelText('Amount in SGD');
  await user.click(within(screen.getByRole('group', { name: 'Number pad' })).getByRole('button', { name: '9' }));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  return user;
}

describe('Add: Note and receipt photo', () => {
  it('saves the Note apart from Where, with the photo, and both survive', async () => {
    const user = await mountAdd();
    await user.type(screen.getByLabelText('Where'), 'Kopi Corner');
    await user.type(screen.getByLabelText('Note'), 'Team breakfast');
    await user.click(screen.getByRole('button', { name: 'Add receipt photo' }));
    await user.upload(screen.getByTestId('receipt-photo-input'), picture());
    expect(await screen.findByRole('img', { name: 'Receipt photo' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Change photo' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/transactions'));
    const [saved] = await store!.transactions.list();
    expect(saved!.memo).toBe('Kopi Corner');
    const attachment = await store!.transactionAttachments.get(saved!.id);
    expect(attachment?.note).toBe('Team breakfast');
    expect(attachment?.receipt?.mime).toBe('image/jpeg');
    expect(Array.from(attachment!.receipt!.data)).toEqual(Array.from(PHOTO));
  });

  it('Remove photo takes the photo off before saving; a blank Note keeps nothing', async () => {
    const user = await mountAdd();
    await user.upload(screen.getByTestId('receipt-photo-input'), picture());
    await user.click(await screen.findByRole('button', { name: 'Remove photo' }));
    expect(screen.queryByRole('img', { name: 'Receipt photo' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add receipt photo' })).toBeDefined();
    await user.type(screen.getByLabelText('Note'), '   ');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/transactions'));
    expect(await store!.transactionAttachments.list()).toEqual([]);
  });

  it('says plainly when a photo cannot be used, and keeps the entry', async () => {
    const user = await mountAdd();
    shrink.next = () => Promise.reject(new ReceiptFileError('This photo could not be read here. Try a JPEG or PNG photo, or a screenshot.'));
    await user.upload(screen.getByTestId('receipt-photo-input'), picture());
    expect((await screen.findByRole('alert')).textContent).toBe('This photo could not be read here. Try a JPEG or PNG photo, or a screenshot.');
    expect(screen.getByRole('button', { name: 'Add receipt photo' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 1, name: 'Details' })).toBeDefined();
  });

  it('a transfer keeps its one Note (its memo) and has no receipt photo', async () => {
    const user = await mountAdd();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(within(screen.getByRole('radiogroup', { name: 'Money out or in' })).getByRole('radio', { name: 'Transfer' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getAllByLabelText('Note')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Add receipt photo' })).toBeNull();
  });
});

async function mountActivity(): Promise<ReturnType<typeof userEvent.setup>> {
  const s = await createMemoryStore();
  store = s;
  await s.accounts.create(createAccount({ id: 'chk', name: 'Everyday Checking', type: 'checking', currency: 'SGD' }));
  await s.transactions.create(createTransaction({ id: 'kopi', accountId: 'chk', date: '2026-11-14', amount: sgd('-9.00'), kind: 'expense', memo: 'Kopi Corner' }));
  await s.transactionAttachments.save('kopi', { note: 'Team breakfast', receipt: { mime: 'image/jpeg', data: PHOTO } });
  render(
    <StoreProvider boot={() => Promise.resolve(s)}>
      <MemoryRouter initialEntries={['/transactions']}>
        <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}>
          <ToastProvider><TransactionsPage options={{ now: () => new Date(2026, 10, 14, 12) }} /></ToastProvider>
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  await screen.findByRole('heading', { level: 1 });
  await waitFor(() => expect(screen.queryByText('Loading transactions…')).toBeNull());
  return userEvent.setup();
}

const details = (): HTMLElement => screen.getByRole('dialog', { name: 'Transaction details' });

describe('Transaction details and edit: Note and receipt photo', () => {
  it('details show the Note and the photo, which opens larger', async () => {
    const user = await mountActivity();
    await user.click(screen.getByRole('button', { name: 'Edit Kopi Corner' }));
    expect(await within(details()).findByText('Team breakfast')).toBeDefined();
    const photo = within(details()).getByRole('img', { name: 'Receipt photo' });
    await user.click(within(details()).getByRole('button', { name: 'Show larger' }));
    expect(photo.className).toContain('txn-details__photo--large');
    expect(within(details()).getByRole('button', { name: 'Smaller' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('Edit opens in place: it changes the Note and keeps the photo; removing the photo keeps the Note', async () => {
    const user = await mountActivity();
    await user.click(screen.getByRole('button', { name: 'Edit Kopi Corner' }));
    await within(details()).findByText('Team breakfast');
    await user.click(within(details()).getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit transaction' });
    const note = within(form).getByLabelText('Note');
    await waitFor(() => expect(note).toHaveProperty('value', 'Team breakfast'));
    await user.clear(note);
    await user.type(note, 'Breakfast with Sam');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    // Back on the details, in the same sheet.
    expect(await within(details()).findByText('Breakfast with Sam')).toBeDefined();
    let stored = await store!.transactionAttachments.get('kopi');
    expect(stored?.note).toBe('Breakfast with Sam');
    expect(Array.from(stored!.receipt!.data)).toEqual(Array.from(PHOTO));

    await user.click(within(details()).getByRole('button', { name: 'Edit' }));
    const again = screen.getByRole('form', { name: 'Edit transaction' });
    await user.click(await within(again).findByRole('button', { name: 'Remove photo' }));
    await user.click(within(again).getByRole('button', { name: 'Save changes' }));
    await within(details()).findByText('Changes saved.');
    stored = await store!.transactionAttachments.get('kopi');
    expect(stored).toEqual({ transactionId: 'kopi', note: 'Breakfast with Sam' });
  });

  it('an edit that touches neither leaves both as stored, even when Edit opens before they are read', async () => {
    const user = await mountActivity();
    await user.click(screen.getByRole('button', { name: 'Edit Kopi Corner' }));
    await user.click(within(details()).getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit transaction' });
    await user.type(within(form).getByLabelText('Where'), '!');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));
    await within(details()).findByText('Changes saved.');
    const stored = await store!.transactionAttachments.get('kopi');
    expect(stored?.note).toBe('Team breakfast');
    expect(Array.from(stored!.receipt!.data)).toEqual(Array.from(PHOTO));
    expect((await store!.transactions.get('kopi'))?.memo).toBe('Kopi Corner!');
  });

  it('Add a note saves only the Note, from the details', async () => {
    const user = await mountActivity();
    await user.click(screen.getByRole('button', { name: 'Edit Kopi Corner' }));
    await within(details()).findByText('Team breakfast');
    await user.click(within(details()).getByRole('button', { name: 'Edit note' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit note' });
    const box = within(sheet).getByLabelText('Note');
    expect(box).toHaveProperty('value', 'Team breakfast');
    await user.clear(box);
    await user.type(box, 'Paid for two');
    await user.click(within(sheet).getByRole('button', { name: 'Save note' }));
    expect(await within(details()).findByText('Paid for two')).toBeDefined();
    const stored = await store!.transactionAttachments.get('kopi');
    expect(stored?.note).toBe('Paid for two');
    expect(Array.from(stored!.receipt!.data)).toEqual(Array.from(PHOTO));
  });
});

describe('saveTransaction: Note and photo fields', () => {
  it('a field left out keeps what is stored; null clears it', async () => {
    const s = await createMemoryStore();
    store = s;
    await s.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking', currency: 'SGD' }));
    const base = { accountId: 'chk', date: '2026-11-14', amount: sgd('-5'), kind: 'expense' as const, status: 'cleared' as const };
    const row = await saveTransaction(s, null, { ...base, attachment: { note: 'First', receipt: { mime: 'image/jpeg', data: PHOTO } } });
    await saveTransaction(s, row.id, { ...base, attachment: { receipt: { mime: 'image/jpeg', data: OTHER_PHOTO } } });
    let stored = await s.transactionAttachments.get(row.id);
    expect(stored?.note).toBe('First');
    expect(Array.from(stored!.receipt!.data)).toEqual(Array.from(OTHER_PHOTO));
    await saveTransaction(s, row.id, { ...base, attachment: { note: null } });
    stored = await s.transactionAttachments.get(row.id);
    expect(stored?.note).toBeUndefined();
    expect(stored?.receipt).toBeDefined();
    await saveTransaction(s, row.id, { ...base, attachment: { receipt: null } });
    expect(await s.transactionAttachments.get(row.id)).toBeUndefined();
  });
});

describe('Activity search', () => {
  it('finds an entry by its Note', () => {
    const account = createAccount({ id: 'chk', name: 'Checking', type: 'checking', currency: 'SGD' });
    const t = createTransaction({ id: 'kopi', accountId: 'chk', date: '2026-11-14', amount: sgd('-9.00'), kind: 'expense', memo: 'Kopi Corner' });
    const search = { ...DEFAULT_QUERY, search: 'breakfast' };
    expect(queryTransactions([t], [account], search).total).toBe(0);
    expect(queryTransactions([t], [account], search, new Map([['kopi', 'Team breakfast']])).total).toBe(1);
  });
});
