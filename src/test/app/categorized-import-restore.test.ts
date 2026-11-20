import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { createCategorizationRule } from '../../domain/categorization/rule';
import { parseQif } from '../../import';
import { applyCategorizationRules, categorizeTransaction } from '../../app/transactions/categorization-commands';
import { commitImport, createQifImportPreview, undoImport } from '../../app/transactions/import-commands';
import { createMemoryStore, type Store } from '../../store';

let counter = 0;
const providers = { id: () => `id-${++counter}`, now: () => 1_700_000_000_000 + counter };

let store: Store;
beforeEach(async () => {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
});
afterEach(async () => { await store.close(); });

async function importOne(): Promise<{ batchId: string; transactionId: string }> {
  const preview = await createQifImportPreview(store, {
    parsed: parseQif('!Type:Bank\nD01/05/2026\nT-12.50\nPGrocer\n^\n'),
    accountId: 'checking',
    dateOrder: 'month-first',
  });
  const batch = await commitImport(store, preview, 'r.qif', providers);
  const [row] = await store.importBatches.listRows(batch.id);
  return { batchId: batch.id, transactionId: row!.transactionId };
}

describe('backups of categorized imported transactions', () => {
  it('restores a hand-categorized imported row with its category, and the batch still undoes', async () => {
    const { batchId, transactionId } = await importOne();
    const imported = (await store.transactions.get(transactionId))!;
    await categorizeTransaction(store, imported, 'food');

    const json = await store.backup.exportJSON();
    await store.backup.restoreJSON(json);

    const restored = (await store.transactions.get(transactionId))!;
    expect(restored.categoryId).toBe('food');
    expect(await store.importBatches.listRows(batchId)).toHaveLength(1);
    await undoImport(store, batchId);
    expect(await store.transactions.list()).toHaveLength(0);
  });

  it('restores a rule-categorized imported row', async () => {
    const { batchId, transactionId } = await importOne();
    const rule = createCategorizationRule({ id: 'r1', payeePattern: 'grocer', categoryId: 'food', order: 1 });
    await store.categorizationRules.create(rule);
    const result = await applyCategorizationRules(store, [rule], await store.transactions.list());
    expect(result.proposals).toHaveLength(1);

    await store.backup.restoreJSON(await store.backup.exportJSON());

    expect((await store.transactions.get(transactionId))!.categoryId).toBe('food');
    await undoImport(store, batchId);
    expect(await store.transactions.list()).toHaveLength(0);
  });

  it('still rejects a backup that moves an imported row to another account', async () => {
    const { transactionId } = await importOne();
    await store.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings' }));
    const backup = JSON.parse(await store.backup.exportJSON()) as { transactions: Array<Record<string, unknown>> };
    backup.transactions.find((t) => t.id === transactionId)!.accountId = 'savings';
    await expect(store.backup.restoreJSON(JSON.stringify(backup))).rejects.toThrow(/not import-owned/);
    expect((await store.transactions.get(transactionId))!.accountId).toBe('checking');
  });

  it('still rejects a categorized imported row that is also a transfer leg', async () => {
    const { transactionId } = await importOne();
    const imported = (await store.transactions.get(transactionId))!;
    await categorizeTransaction(store, imported, 'food');
    await store.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings' }));
    const backup = JSON.parse(await store.backup.exportJSON()) as { transactions: Array<Record<string, unknown>> };
    const leg = backup.transactions.find((t) => t.id === transactionId)!;
    leg.kind = 'transfer';
    leg.transferId = 'tr-1';
    backup.transactions.push({ id: 'tr-in', accountId: 'savings', date: leg.date, amount: { minorUnits: '1250', currency: 'USD' }, status: 'cleared', kind: 'transfer', transferId: 'tr-1' });
    await expect(store.backup.restoreJSON(JSON.stringify(backup))).rejects.toThrow(/not import-owned/);
  });
});
