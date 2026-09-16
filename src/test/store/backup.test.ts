import { describe, it, expect } from 'vitest';
import { createMemoryStore, validateBackup, BACKUP_FORMAT_VERSION, BackupError, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Ledger } from '../../domain/ledger/ledger';
import { SCHEMA_VERSION } from '../../persistence/migrations';
import { Budget } from '../../domain/budget/budget';
import { month } from '../../domain/budget/month';
import { acceptanceSeed, seedStore, money } from './fixtures';

async function freshStore(): Promise<Store> {
  return createMemoryStore();
}

describe('backup export / restore (production Store)', () => {
  it('exports versioned metadata and serializes Money losslessly', async () => {
    const s = await freshStore();
    try {
      await seedStore(s, acceptanceSeed());
      const b = await s.backup.export({ created: '2026-08-01T00:00:00Z' });
      expect(b.formatVersion).toBe(BACKUP_FORMAT_VERSION);
      expect(b.schemaVersion).toBe(SCHEMA_VERSION);
      expect(b.currency).toBe('USD');
      const salary = b.transactions.find((t) => t.id === 't-salary')!;
      expect(salary.amount).toEqual({ minorUnits: '500000', currency: 'USD' });
      expect(b.transactions.find((t) => t.id === 't-transfer-out')!.transferId).toBe('tr-1');
      expect(b.transactions.find((t) => t.id === 't-split')!.splits).toEqual([
        { categoryId: 'cat-dining', amount: { minorUnits: '-6000', currency: 'USD' } },
        { categoryId: 'cat-entertainment', amount: { minorUnits: '-4000', currency: 'USD' } },
      ]);
    } finally {
      await s.close();
    }
  });

  it('restore replaces contents and rebuilds identical Ledger/Budget', async () => {
    const seed = acceptanceSeed();
    const beforeLedger = Ledger.from(seed.accounts, seed.transactions);
    const beforeBudget = Budget.from(seed.assignments, beforeLedger);

    const original = await freshStore();
    await seedStore(original, seed);
    const backup = await original.backup.exportJSON();
    await original.close();

    const restored = await freshStore();
    try {
      await restored.backup.restoreJSON(backup);
      const [accounts, transactions, assignments] = await Promise.all([
        restored.accounts.list(),
        restored.transactions.list(),
        restored.budgetAssignments.list(),
      ]);
      const afterLedger = Ledger.from(accounts, transactions);
      const afterBudget = Budget.from(assignments, afterLedger);

      expect(afterLedger.accountBalance('acc-checking').minorUnits).toBe(375000n);
      expect(afterLedger.netWorth().minorUnits).toBe(475000n);
      expect(afterLedger.ordinaryIncome().minorUnits).toBe(500000n);
      expect(afterLedger.ordinarySpending().minorUnits).toBe(25000n);
      expect(afterLedger.transferOutflow().minorUnits).toBe(100000n);
      expect(afterLedger.transferInflow().minorUnits).toBe(100000n);
      for (const cat of ['cat-groceries', 'cat-dining', 'cat-entertainment', 'cat-salary']) {
        const b = beforeBudget.categoryForMonth(cat, month('2026-08'));
        const a = afterBudget.categoryForMonth(cat, month('2026-08'));
        expect(a.spent.minorUnits).toBe(b.spent.minorUnits);
        expect(a.remaining.minorUnits).toBe(b.remaining.minorUnits);
      }
    } finally {
      await restored.close();
    }
  });

  it('malformed inputs and future versions are rejected without touching data', async () => {
    const s = await freshStore();
    try {
      await seedStore(s, acceptanceSeed());
      await expect(s.backup.restoreJSON('{not json')).rejects.toBeInstanceOf(BackupError);
      await expect(
        s.backup.restore({ formatVersion: 999, transactions: [], budgetAssignments: [], accounts: [] }),
      ).rejects.toBeInstanceOf(BackupError);
      // Existing data must be intact after rejected restores.
      expect((await s.transactions.list()).length).toBe(5);
    } finally {
      await s.close();
    }
  });

  it('restore validates references, splits reconciliation and transfer pairing', async () => {
    const s = await freshStore();
    try {
      // orphan transaction referencing an unknown account
      await expect(
        s.backup.restore({
          formatVersion: 1, schemaVersion: 2, currency: 'USD', accounts: [],
          transactions: [{ id: 'x', accountId: 'ghost', date: '2026-01-01', amount: { minorUnits: '-100', currency: 'USD' }, status: 'cleared', kind: 'expense' }],
          budgetAssignments: [],
        }),
      ).rejects.toBeInstanceOf(BackupError);

      // mis-reconciled split
      await expect(
        s.backup.restore({
          formatVersion: 1, schemaVersion: 2, currency: 'USD', accounts: [{ id: 'a', name: 'A', type: 'checking', currency: 'USD' }],
          transactions: [{ id: 'x', accountId: 'a', date: '2026-01-01', amount: { minorUnits: '-100', currency: 'USD' }, status: 'cleared', kind: 'expense', splits: [{ categoryId: 'd', amount: { minorUnits: '-30', currency: 'USD' } }] }],
          budgetAssignments: [],
        }),
      ).rejects.toBeInstanceOf(BackupError);

      // broken transfer (single leg)
      await expect(
        s.backup.restore({
          formatVersion: 1, schemaVersion: 2, currency: 'USD', accounts: [{ id: 'a', name: 'A', type: 'checking', currency: 'USD' }],
          transactions: [{ id: 'x', accountId: 'a', date: '2026-01-01', amount: { minorUnits: '-100', currency: 'USD' }, status: 'cleared', kind: 'transfer', transferId: 't1' }],
          budgetAssignments: [],
        }),
      ).rejects.toBeInstanceOf(BackupError);
    } finally {
      await s.close();
    }
  });

  it('validateBackup is a standalone pure validator', () => {
    expect(validateBackup({
      formatVersion: 1, schemaVersion: 2, currency: 'USD',
      accounts: [{ id: 'a', name: 'A', type: 'checking', currency: 'USD' }],
      transactions: [],
      budgetAssignments: [],
    })).toBeTruthy();
    // future/unknown format version
    expect(() => validateBackup({ formatVersion: 3, schemaVersion: 2, transactions: [], budgetAssignments: [], accounts: [] })).toThrow(BackupError);
    // invalid account enum
    expect(() => validateBackup({ formatVersion: 1, schemaVersion: 2, transactions: [], budgetAssignments: [], accounts: [{ id: 'a', name: 'A', type: 'nope', currency: 'USD' }] })).toThrow(BackupError);
  });
});

describe('restore is the replace path (production Store)', () => {
  it('replaces an already-populated store', async () => {
    const s = await freshStore();
    try {
      await s.accounts.create(createAccount({ id: 'a1', name: 'Checking', type: 'checking' }));
      await s.transactions.create(createTransaction({ id: 'old', accountId: 'a1', date: '2026-01-01', amount: money('-1.00'), kind: 'expense', categoryId: 'c' }));
      const backup = await s.backup.exportJSON();
      await s.transactions.create(createTransaction({ id: 'later', accountId: 'a1', date: '2026-02-01', amount: money('-2.00'), kind: 'expense', categoryId: 'c' }));
      await s.backup.restoreJSON(backup);
      const txs = await s.transactions.list();
      expect(txs.map((t) => t.id)).toEqual(['old']);
    } finally {
      await s.close();
    }
  });
});

function validImportBackup(): Record<string, unknown> {
  return {
    formatVersion: 2,
    schemaVersion: 4,
    currency: 'USD',
    accounts: [
      { id: 'a', name: 'A', type: 'checking', currency: 'USD' },
      { id: 'other', name: 'Other', type: 'checking', currency: 'USD' },
    ],
    transactions: [{
      id: 'imported',
      accountId: 'a',
      date: '2026-09-01',
      amount: { minorUnits: '-50', currency: 'USD' },
      status: 'pending',
      kind: 'expense',
    }],
    budgetAssignments: [],
    importBatches: [{
      id: 'batch',
      accountId: 'a',
      sourceName: 'bank.csv',
      adapterVersion: 'bank-v1',
      importedAt: 123,
      acceptedCount: 1,
      acceptedTotalCents: '-50',
      currency: 'USD',
    }],
    importRows: [{
      batchId: 'batch',
      transactionId: 'imported',
      sourceRecord: 1,
      sourceLine: 2,
      dedupeKey: 'key',
    }],
  };
}

describe('backup v2 import provenance validation', () => {
  it('round-trips pending imported transactions and provenance', async () => {
    const s = await freshStore();
    try {
      await s.backup.restore(validImportBackup());

      expect((await s.transactions.get('imported'))?.status).toBe('pending');
      expect(await s.importBatches.listRows('batch')).toEqual([{
        batchId: 'batch',
        transactionId: 'imported',
        sourceRecord: 1,
        sourceLine: 2,
        dedupeKey: 'key',
        externalId: undefined,
      }]);
    } finally {
      await s.close();
    }
  });

  it.each([
    ['batch account mismatch', (backup: any) => { backup.importBatches[0].accountId = 'other'; }],
    ['batch currency mismatch', (backup: any) => { backup.importBatches[0].currency = 'EUR'; }],
    ['transaction account mismatch', (backup: any) => { backup.transactions[0].accountId = 'other'; }],
    ['transaction currency mismatch', (backup: any) => { backup.transactions[0].amount.currency = 'EUR'; }],
    ['expense sign mismatch', (backup: any) => {
      backup.transactions[0].amount.minorUnits = '50';
      backup.importBatches[0].acceptedTotalCents = '50';
    }],
    ['empty external id', (backup: any) => { backup.importRows[0].externalId = ''; }],
    ['non-string external id', (backup: any) => { backup.importRows[0].externalId = 7; }],
    ['batch total outside signed i64', (backup: any) => {
      backup.transactions[0].amount.minorUnits = '-9223372036854775809';
      backup.importBatches[0].acceptedTotalCents = '-9223372036854775809';
    }],
  ])('rejects %s before mutation', (_name, mutate) => {
    const backup = validImportBackup();
    mutate(backup);

    expect(() => validateBackup(backup)).toThrow(BackupError);
  });
});
