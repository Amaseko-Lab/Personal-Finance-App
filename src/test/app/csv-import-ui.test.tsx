// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { TransactionsPage } from '../../app/transactions/TransactionsPage';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createAccount } from '../../domain/ledger/account';
import { createMemoryStore, type Store } from '../../store';

let stores: Store[] = [];
afterEach(async () => { cleanup(); sessionStorage.clear(); vi.restoreAllMocks(); await Promise.all(stores.map((s) => s.close())); stores = []; });
async function mount(): Promise<Store> {
  const store = await createMemoryStore(); stores.push(store);
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  render(<StoreProvider boot={() => Promise.resolve(store)}><MemoryRouter><StoreReady loading={null} failed={(e) => e.message}><TransactionsPage /></StoreReady></MemoryRouter></StoreProvider>);
  await screen.findByRole('button', { name: 'Import CSV' });
  await waitFor(() => expect(screen.queryByText('Loading transactions…')).toBeNull());
  return store;
}
const csv = `Date,Description,Amount,Status,ID\n2026-09-01,Coffee,4.50,cleared,a\n2026-09-02,Salary,-1000.00,pending,b\nwrong,Bad,nope,cleared,c\n2026-09-02,Salary,-1000.00,pending,b`;
async function reachReview(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'Import CSV' }));
  const input = screen.getByLabelText('CSV file');
  expect(input.getAttribute('accept')).toBe('.csv,text/csv');
  await user.upload(input, new File([csv], 'bank.csv', { type: 'text/csv' }));
  await user.selectOptions(screen.getByLabelText('Date column'), 'Date');
  await user.selectOptions(screen.getByLabelText('Memo or payee column'), 'Description');
  await user.selectOptions(screen.getByLabelText('Amount column'), 'Amount');
  await user.selectOptions(screen.getByLabelText('Status column'), 'Status');
  await user.selectOptions(screen.getByLabelText('External ID column'), 'ID');
  await user.click(screen.getByLabelText('Positive values are money out; negative values are money in'));
  await user.click(screen.getByRole('button', { name: 'Validate rows' }));
}

describe('CSV import journey', () => {
  it('maps, reviews every exclusion, previews exact values, and commits atomically', async () => {
    const user = userEvent.setup(); const store = await mount();
    await user.click(screen.getByRole('button', { name: 'Import CSV' }));
    await user.upload(screen.getByLabelText('CSV file'), new File([csv], 'bank.csv', { type: 'text/csv' }));
    expect(screen.getByRole('button', { name: 'Validate rows' }).hasAttribute('disabled')).toBe(true);
    expect(await store.transactions.list()).toHaveLength(0);
    await user.selectOptions(screen.getByLabelText('Date column'), 'Date');
    await user.selectOptions(screen.getByLabelText('Memo or payee column'), 'Description');
    await user.selectOptions(screen.getByLabelText('Amount column'), 'Amount');
    await user.selectOptions(screen.getByLabelText('Status column'), 'Status');
    await user.selectOptions(screen.getByLabelText('External ID column'), 'ID');
    await user.click(screen.getByLabelText('Positive values are money out; negative values are money in'));
    await user.click(screen.getByRole('button', { name: 'Validate rows' }));
    expect(await screen.findByText('Accepted 2')).toBeDefined();
    expect(screen.getByText('Invalid 1')).toBeDefined();
    expect(screen.getByText('Duplicate 1')).toBeDefined();
    expect(screen.getByText('Excluded 2')).toBeDefined();
    expect(screen.getByText(/Record 4 · line 4/)).toBeDefined();
    expect(screen.getByText(/invalid calendar date/i)).toBeDefined();
    expect(screen.getByText(/Record 5 · line 5/)).toBeDefined();
    expect(screen.getByText(/same file/i)).toBeDefined();
    expect(await store.transactions.list()).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Preview import' }));
    expect(screen.getByRole('heading', { name: '4. Preview' })).toBeDefined();
    expect(screen.getByText('2 transactions')).toBeDefined();
    expect(screen.getByTestId('import-total').textContent).toContain('$995.50');
    expect(screen.getByText(/uncategorized/i)).toBeDefined();
    expect(screen.getByText(/Excluded rows will not be written/i)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Import 2 transactions' }));
    expect(await screen.findByRole('heading', { name: 'Import complete' })).toBeDefined();
    expect(screen.getByText('2 transactions imported')).toBeDefined();
    expect(screen.getByTestId('result-total').textContent).toContain('$995.50');
    expect(await store.transactions.list()).toHaveLength(2);
    expect(sessionStorage.getItem('meridian.stage6.latestImportBatchId')).not.toBeNull();
  });

  it('recovers the latest result after remount, closes it, and undo removes only the batch', async () => {
    const user = userEvent.setup(); const store = await mount();
    await reachReview(user); await user.click(screen.getByRole('button', { name: 'Preview import' }));
    await user.click(screen.getByRole('button', { name: 'Import 2 transactions' }));
    const batchId = sessionStorage.getItem('meridian.stage6.latestImportBatchId')!;
    cleanup();
    render(<StoreProvider boot={() => Promise.resolve(store)}><MemoryRouter><StoreReady loading={null} failed={(e) => e.message}><TransactionsPage /></StoreReady></MemoryRouter></StoreProvider>);
    expect(await screen.findByRole('heading', { name: 'Import complete' })).toBeDefined();
    // Undo deletes the batch's transactions, so it confirms up-front; Cancel keeps them.
    await user.click(screen.getByRole('button', { name: 'Undo import' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Undo this import?' });
    expect(within(dialog).getByText('2 transactions')).toBeDefined();
    expect(within(dialog).getByText(/not part of this import are not affected/)).toBeDefined();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(await store.transactions.list()).toHaveLength(2);
    expect(await store.importBatches.get(batchId)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Undo import' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Undo import' }));
    expect(await screen.findByText('Import undone')).toBeDefined();
    expect(await store.importBatches.get(batchId)).toBeUndefined();
    expect(await store.transactions.list()).toHaveLength(0);
    expect(sessionStorage.getItem('meridian.stage6.latestImportBatchId')).toBeNull();
  });

  it('keeps the reviewed preview recoverable when commit fails without writing rows', async () => {
    const user = userEvent.setup(); const store = await mount();
    vi.spyOn(store.importBatches, 'commit').mockRejectedValueOnce(new Error('disk full'));
    await reachReview(user); await user.click(screen.getByRole('button', { name: 'Preview import' }));
    await user.click(screen.getByRole('button', { name: 'Import 2 transactions' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Import failed: disk full');
    expect(screen.getByRole('heading', { name: '4. Preview' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Import 2 transactions' }).hasAttribute('disabled')).toBe(false);
    expect(await store.transactions.list()).toHaveLength(0);
    expect(await store.importBatches.list()).toHaveLength(0);
  });

  it('is a named modal dialog: focus starts on the file input, Escape cancels, focus returns to Import CSV', async () => {
    const user = userEvent.setup(); const store = await mount();
    const trigger = screen.getByRole('button', { name: 'Import CSV' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Import transactions' });
    expect(document.activeElement).toBe(within(dialog).getByLabelText('CSV file'));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(await store.transactions.list()).toHaveLength(0);
  });

  it('moves focus to each new step heading as the wizard advances', async () => {
    const user = userEvent.setup(); await mount(); await reachReview(user);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: '3. Validate and review duplicates' })));
    await user.click(screen.getByRole('button', { name: 'Preview import' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: '4. Preview' })));
    await user.click(screen.getByRole('button', { name: 'Import 2 transactions' }));
    // The wizard closed because the import was written: focus lands on the result.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Import complete' })));
  });

  it('close result clears only the bounded affordance', async () => {
    const user = userEvent.setup(); await mount(); await reachReview(user);
    await user.click(screen.getByRole('button', { name: 'Preview import' }));
    await user.click(screen.getByRole('button', { name: 'Import 2 transactions' }));
    await user.click(screen.getByRole('button', { name: 'Close result' }));
    expect(screen.queryByRole('heading', { name: 'Import complete' })).toBeNull();
    expect(sessionStorage.getItem('meridian.stage6.latestImportBatchId')).toBeNull();
  });
});
