// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { TransactionsPage } from '../../app/transactions/TransactionsPage';
import { SettingsPage } from '../../app/sections/SettingsPage';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { CSV_MAPPINGS_KEY } from '../../app/transactions/import-preferences';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money';
import { createMemoryStore, type Store } from '../../store';

const ofx = readFileSync(resolve('src/test/fixtures/import/statement.ofx'), 'utf8');
let stores: Store[] = [];
afterEach(async () => {
  cleanup(); sessionStorage.clear(); localStorage.clear(); vi.restoreAllMocks();
  await Promise.all(stores.map((s) => s.close())); stores = [];
});

async function mount(withAccount = true): Promise<Store> {
  const store = await createMemoryStore(); stores.push(store);
  if (withAccount) await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  render(<StoreProvider boot={() => Promise.resolve(store)}><MemoryRouter><StoreReady loading={null} failed={(e) => e.message}><TransactionsPage /></StoreReady></MemoryRouter></StoreProvider>);
  await screen.findByRole('button', { name: 'Import' });
  await waitFor(() => expect(screen.queryByText('Loading transactions…')).toBeNull());
  return store;
}

describe('statement import journey', () => {
  it('imports an OFX file into a new account, reconciles with the bank balance, and undoes', async () => {
    const user = userEvent.setup(); const store = await mount();
    await user.click(screen.getByRole('button', { name: 'Import' }));
    await user.click(screen.getByRole('button', { name: 'Bank statement (OFX, QFX or QIF)' }));
    const panel = screen.getByRole('dialog', { name: 'Import a bank statement' });
    await user.upload(within(panel).getByLabelText('Statement file (OFX, QFX or QIF)'), new File([ofx], 'august.ofx', { type: 'application/x-ofx' }));
    const facts = await screen.findByTestId('statement-facts');
    expect(facts.textContent).toContain('••••4321');
    expect(facts.textContent).toContain('Example Bank');
    expect(facts.textContent).not.toContain('000123454321');
    await user.selectOptions(screen.getByLabelText('Destination account'), '__new__');
    const name = screen.getByLabelText('New account name') as HTMLInputElement;
    expect(name.value).toBe('Example Bank checking ••••4321');
    await user.click(screen.getByRole('button', { name: 'Validate statement' }));
    expect(await screen.findByText('Accepted 4')).toBeDefined();
    expect(screen.getByText('Invalid 1')).toBeDefined();
    expect(screen.getByText('Duplicate 1')).toBeDefined();
    expect(screen.getByText(/marked this as a transfer/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Download excluded rows (CSV)' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Preview statement import' }));
    expect(screen.getByTestId('statement-import-total').textContent).toContain('+$2,074.88');
    await user.click(screen.getByRole('button', { name: 'Import 4 statement transactions' }));
    expect(await screen.findByRole('heading', { name: 'Statement imported' })).toBeDefined();
    expect((await screen.findByTestId('statement-reconciliation')).textContent).toMatch(/^Reconciled/);
    const accounts = await store.accounts.list();
    expect(accounts.map((a) => a.name)).toContain('Example Bank checking ••••4321');
    expect(await store.transactions.list()).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: 'Undo statement import' }));
    expect(await screen.findByText('Statement import undone')).toBeDefined();
    expect(await store.transactions.list()).toHaveLength(0);
  });

  it('flags a matching manual transaction and imports it only when the user includes it', async () => {
    const user = userEvent.setup(); const store = await mount();
    await store.transactions.create(createTransaction({ id: 'manual', accountId: 'checking', date: '2026-08-03', amount: Money.fromDecimalString('-45.12', 'USD'), kind: 'expense' }));
    await user.click(screen.getByRole('button', { name: 'Import' }));
    await user.click(screen.getByRole('button', { name: 'Bank statement (OFX, QFX or QIF)' }));
    await user.upload(screen.getByLabelText('Statement file (OFX, QFX or QIF)'), new File([ofx], 'august.ofx'));
    await user.click(await screen.findByRole('button', { name: 'Validate statement' }));
    expect(await screen.findByText('Possible duplicate 1')).toBeDefined();
    expect(screen.getByText('Accepted 3')).toBeDefined();
    expect(screen.getByText('Possible duplicate — excluded')).toBeDefined();
    await user.click(screen.getByLabelText('Import record 2 anyway'));
    expect(await screen.findByText('Accepted 4')).toBeDefined();
    expect(screen.getByText('Possible duplicate — included')).toBeDefined();
  });

  it('rejects a file that is not a statement without writing anything', async () => {
    const user = userEvent.setup(); const store = await mount();
    await user.click(screen.getByRole('button', { name: 'Import' }));
    await user.click(screen.getByRole('button', { name: 'Bank statement (OFX, QFX or QIF)' }));
    await user.upload(screen.getByLabelText('Statement file (OFX, QFX or QIF)'), new File(['Date,Amount\n'], 'x.ofx'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/not an OFX, QFX or QIF statement/);
    expect(await store.accounts.list()).toHaveLength(1);
  });

  it('imports a QIF register with an explicit day-first date order', async () => {
    const user = userEvent.setup(); const store = await mount();
    await user.click(screen.getByRole('button', { name: 'Import' }));
    await user.click(screen.getByRole('button', { name: 'Bank statement (OFX, QFX or QIF)' }));
    await user.upload(screen.getByLabelText('Statement file (OFX, QFX or QIF)'), new File(['!Type:Bank\nD02/01/2026\nT-9.00\nPBakery\n^\n'], 'r.qif'));
    await user.click(await screen.findByLabelText('Day first (DD/MM/YYYY)'));
    await user.click(screen.getByRole('button', { name: 'Validate statement' }));
    await user.click(await screen.findByRole('button', { name: 'Preview statement import' }));
    await user.click(screen.getByRole('button', { name: 'Import 1 statement transactions' }));
    await screen.findByRole('heading', { name: 'Statement imported' });
    const [tx] = await store.transactions.list();
    expect(String(tx!.date)).toBe('2026-01-02');
  });
});

describe('CSV saved mappings', () => {
  const csv = 'When;What;Out;In\n2026-03-01;Rent;900,00;\n2026-03-02;Refund;;12,50\n';

  it('remembers column names (never contents) and offers them for the next file with the same headers', async () => {
    const user = userEvent.setup(); await mount();
    await user.click(screen.getByRole('button', { name: 'Import' }));
    await user.click(screen.getByRole('button', { name: 'CSV' }));
    await user.selectOptions(screen.getByLabelText('Column separator'), ';');
    await user.upload(screen.getByLabelText('CSV file'), new File([csv], 'eu.csv', { type: 'text/csv' }));
    await user.click(await screen.findByLabelText('Amounts are in separate debit and credit columns'));
    await user.selectOptions(screen.getByLabelText('Date column'), 'When');
    await user.selectOptions(screen.getByLabelText('Memo or payee column'), 'What');
    await user.selectOptions(screen.getByLabelText('Debit (money out) column'), 'Out');
    await user.selectOptions(screen.getByLabelText('Credit (money in) column'), 'In');
    await user.selectOptions(screen.getByLabelText('Amount format'), 'eu-grouped');
    await user.click(screen.getByRole('button', { name: 'Validate rows' }));
    expect(await screen.findByText('Accepted 2')).toBeDefined();
    const stored = localStorage.getItem(CSV_MAPPINGS_KEY)!;
    expect(stored).toContain('"debit":"Out"');
    // `savedAt` is a clock time whose digits can include "900", so leave it out of the content check.
    const withoutTimestamp = stored.replace(/"savedAt":\d+/g, '');
    expect(withoutTimestamp).not.toContain('Rent');
    expect(withoutTimestamp).not.toContain('Refund');
    expect(withoutTimestamp).not.toContain('900');
    expect(withoutTimestamp).not.toContain('12,50');
    await user.click(screen.getByRole('button', { name: 'Preview import' }));
    expect(screen.getByTestId('import-total').textContent).toContain('−$887.50');
    // Each preview row carries memo + amount (line 1) and date, status, record/line (line 2, muted on phone).
    const rent = screen.getByText('Rent').closest('tr')!;
    expect(rent.className).toContain('csv-import__preview-row');
    expect(['memo', 'amount', 'date', 'status', 'source'].map((k) => rent.querySelector(`.csv-import__cell-${k}`)?.textContent))
      .toEqual(['Rent', expect.stringContaining('900.00'), expect.stringContaining('2026'), 'Cleared', 'Record 2 · line 2']);

    await user.click(screen.getByRole('button', { name: 'Cancel import' }));
    await user.click(screen.getByRole('button', { name: 'Import' }));
    await user.click(screen.getByRole('button', { name: 'CSV' }));
    await user.upload(screen.getByLabelText('CSV file'), new File([csv], 'eu-april.csv', { type: 'text/csv' }));
    expect(screen.getByRole('button', { name: 'Validate rows' }).hasAttribute('disabled')).toBe(true);
    await user.click(await screen.findByRole('button', { name: 'Use saved mapping' }));
    expect((screen.getByLabelText('Debit (money out) column') as HTMLSelectElement).value).toBe('Out');
    expect(screen.getByRole('button', { name: 'Validate rows' }).hasAttribute('disabled')).toBe(false);
  });

  it('hints at a different separator when only one column is found', async () => {
    const user = userEvent.setup(); await mount();
    await user.click(screen.getByRole('button', { name: 'Import' }));
    await user.click(screen.getByRole('button', { name: 'CSV' }));
    await user.upload(screen.getByLabelText('CSV file'), new File([csv], 'eu.csv', { type: 'text/csv' }));
    expect((await screen.findByText(/may be separated by semicolons/)).closest('[role="status"]')).not.toBeNull();
    await user.selectOptions(screen.getByLabelText('Column separator'), ';');
    expect(screen.queryByText(/may be separated by semicolons/)).toBeNull();
  });
});

describe('import history in Settings', () => {
  it('lists committed batches and undoes one after an explicit confirmation', async () => {
    const user = userEvent.setup();
    const store = await createMemoryStore(); stores.push(store);
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    const { createOfxImportPreview, commitImport } = await import('../../app/transactions/import-commands');
    const { parseOfx } = await import('../../import');
    const preview = await createOfxImportPreview(store, { statement: parseOfx(ofx).statements[0]!, accountId: 'checking' });
    await commitImport(store, preview, 'august.ofx');
    render(<StoreProvider boot={() => Promise.resolve(store)}><MemoryRouter initialEntries={['/settings/data']}><Routes><Route path="/settings/:section?" element={<StoreReady loading={null} failed={(e) => e.message}><SettingsPage /></StoreReady>} /></Routes></MemoryRouter></StoreProvider>);
    const section = await screen.findByRole('region', { name: 'Import history' });
    expect(await within(section).findByText('august.ofx')).toBeDefined();
    expect(within(section).getByText('OFX/QFX')).toBeDefined();
    await user.click(within(section).getByRole('button', { name: 'Undo import of august.ofx' }));
    await user.click(within(section).getByRole('button', { name: 'Remove 4 transactions' }));
    expect(await within(section).findByText(/Removed the 4 transactions imported from august.ofx/)).toBeDefined();
    expect(await within(section).findByText(/No imports yet/)).toBeDefined();
    expect(await store.transactions.list()).toHaveLength(0);
  });
});
