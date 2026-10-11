// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ImportCsvPanel } from '../../app/transactions/ImportCsvPanel';
import { createAccount } from '../../domain/ledger/account';
import { createMemoryStore, type Store } from '../../store';

let store: Store | undefined;
afterEach(async () => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  await store?.close();
  store = undefined;
});

describe('CSV currency mismatch preview', () => {
  it.each([['€', 'EUR'], ['£', 'GBP']])('shows a clear error for %s in a USD account and writes nothing', async (symbol, currency) => {
    const user = userEvent.setup();
    store = await createMemoryStore();
    const account = createAccount({ id: 'checking', name: 'Checking', type: 'checking', currency: 'USD' });
    await store.accounts.create(account);
    render(<ImportCsvPanel store={store} accounts={[account]} reload={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Import CSV' }));
    await user.upload(screen.getByLabelText('CSV file'), new File([
      `Date,Memo,Amount\n2026-01-01,Valid,1.00\n2026-01-02,Foreign,${symbol}12.34\n`,
    ], 'bank.csv', { type: 'text/csv' }));
    await user.selectOptions(await screen.findByLabelText('Date column'), 'Date');
    await user.selectOptions(screen.getByLabelText('Memo or payee column'), 'Memo');
    await user.selectOptions(screen.getByLabelText('Amount column'), 'Amount');
    await user.selectOptions(screen.getByLabelText('Amount format'), 'us-grouped');
    await user.click(screen.getByRole('button', { name: 'Validate rows' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(new RegExp(`${currency}.*account.*USD.*never converted`));
    expect(screen.queryByRole('button', { name: 'Preview import' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Import \d+ transactions/ })).toBeNull();
    expect(await store.transactions.list()).toEqual([]);
    expect(await store.importBatches.list()).toEqual([]);
  });
});
