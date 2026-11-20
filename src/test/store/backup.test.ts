import { describe, it, expect } from 'vitest';
import { createMemoryStore, validateBackup, BACKUP_FORMAT_VERSION, BackupError, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Ledger } from '../../domain/ledger/ledger';
import { SCHEMA_VERSION } from '../../persistence/migrations';
import { Budget } from '../../domain/budget/budget';
import { calculateGoal } from '../../domain/goals';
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
      expect(b.created).toBe('2026-08-01T00:00:00Z');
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
      expect(await restored.accounts.list()).toHaveLength(0);
      expect(await restored.transactions.list()).toHaveLength(0);
      expect(await restored.budgetAssignments.list()).toHaveLength(0);
      await restored.backup.restoreJSON(backup);
      const [accounts, transactions, assignments] = await Promise.all([
        restored.accounts.list(),
        restored.transactions.list(),
        restored.budgetAssignments.list(),
      ]);
      const afterLedger = Ledger.from(accounts, transactions);
      expect(accounts).toHaveLength(2);
      expect(transactions).toHaveLength(5);
      expect(assignments).toHaveLength(3);
      for (const t of seed.transactions) {
        expect(transactions.find((r) => r.id === t.id)?.amount.equals(t.amount)).toBe(true);
      }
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

function singleCurrencyBackup(formatVersion = BACKUP_FORMAT_VERSION) {
  return {
    formatVersion,
    schemaVersion: SCHEMA_VERSION,
    currency: 'EUR',
    accounts: [
      { id: 'checking', name: 'Checking', type: 'checking', currency: 'EUR', archived: false },
      { id: 'savings', name: 'Savings', type: 'savings', currency: 'EUR', archived: false },
    ],
    transactions: [
      { id: 'out', accountId: 'checking', date: '2026-08-01', kind: 'transfer', status: 'cleared', transferId: 'transfer', amount: { minorUnits: '-10000', currency: 'EUR' } },
      { id: 'in', accountId: 'savings', date: '2026-08-01', kind: 'transfer', status: 'cleared', transferId: 'transfer', amount: { minorUnits: '10000', currency: 'EUR' } },
      {
        id: 'split', accountId: 'checking', date: '2026-08-02', kind: 'expense', status: 'cleared',
        amount: { minorUnits: '-100', currency: 'EUR' },
        splits: [
          { categoryId: 'food', amount: { minorUnits: '-60', currency: 'EUR' } },
          { categoryId: 'other', amount: { minorUnits: '-40', currency: 'EUR' } },
        ],
      },
    ],
    budgetAssignments: [],
    goals: [{ id: 'trip', name: 'Trip', target: { minorUnits: '50000', currency: 'EUR' } }],
    goalContributions: [{ id: 'contribution', goalId: 'trip', date: '2026-08-01', amount: { minorUnits: '10000', currency: 'EUR' } }],
    ...(formatVersion >= 2 ? { importBatches: [], importRows: [] } : {}),
    ...(formatVersion >= 3 ? { holdings: [], holdingPrices: [] } : {}),
    ...(formatVersion >= 4 ? { planScenarios: [] } : {}),
    ...(formatVersion >= 6 ? { recurringItems: [] } : {}),
  };
}

describe.each([1, BACKUP_FORMAT_VERSION])('backup currency validation (format %i)', (formatVersion) => {
  it.each([
    ['mixed account currencies', (b: ReturnType<typeof singleCurrencyBackup>) => { b.accounts[1]!.currency = 'USD'; }, 'All accounts in a backup must use the same currency.'],
    ['mixed archived account currencies', (b: ReturnType<typeof singleCurrencyBackup>) => { b.accounts[1]!.currency = 'USD'; b.accounts[1]!.archived = true; }, 'All accounts in a backup must use the same currency.'],
    ['mixed split currencies', (b: ReturnType<typeof singleCurrencyBackup>) => { b.transactions[2]!.splits![1]!.amount.currency = 'USD'; }, "The split amounts for transaction 'split' must use the same currency as the transaction."],
    ['mixed transfer currencies', (b: ReturnType<typeof singleCurrencyBackup>) => { b.transactions[1]!.amount.currency = 'USD'; }, "Both sides of transfer 'transfer' must use the same currency."],
    // The contribution still matches the ledger currency, but not its own goal.
    ['contribution currency differs from its goal', (b: ReturnType<typeof singleCurrencyBackup>) => { b.goals[0]!.target.currency = 'USD'; }, "Contribution 'contribution' must use the same currency as goal 'trip'."],
  ])('rejects %s before writing', async (_name, mutate, message) => {
    const s = await freshStore();
    try {
      // Keep goals and contributions in the existing data too.
      const existing = singleCurrencyBackup();
      existing.accounts[0]!.name = 'Existing checking';
      existing.goalContributions[0]!.amount.minorUnits = '12345';
      await s.backup.restore(existing);
      const metadata = { created: '2026-10-11T00:00:00Z' };
      const before = await s.backup.export(metadata);
      const invalid = singleCurrencyBackup(formatVersion);
      mutate(invalid);

      expect(() => validateBackup(invalid)).toThrow(BackupError);
      expect(() => validateBackup(invalid)).toThrow(message);
      await expect(s.backup.restore(invalid)).rejects.toBeInstanceOf(BackupError);
      await expect(s.backup.restoreJSON(JSON.stringify(invalid))).rejects.toThrow(message);
      expect(await s.backup.export(metadata)).toEqual(before);
    } finally {
      await s.close();
    }
  });

  it('restores a valid single-currency backup with transfers, splits and goal contributions', async () => {
    const s = await freshStore();
    try {
      await seedStore(s, acceptanceSeed());
      await s.backup.restoreJSON(JSON.stringify(singleCurrencyBackup(formatVersion)));
      const ledger = Ledger.from(await s.accounts.list(), await s.transactions.list());
      expect(ledger.accountBalance('checking').toJSON()).toEqual({ minorUnits: '-10100', currency: 'EUR' });
      expect(ledger.accountBalance('savings').toJSON()).toEqual({ minorUnits: '10000', currency: 'EUR' });
      expect(ledger.netWorth().toJSON()).toEqual({ minorUnits: '-100', currency: 'EUR' });
      const goal = (await s.goals.list())[0]!;
      const { progress } = calculateGoal(goal, await s.goalContributions.list(), month('2026-08'));
      expect(progress.saved.toJSON()).toEqual({ minorUnits: '10000', currency: 'EUR' });
      const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
      expect([...(await s.backup.export()).transactions].sort(byId)).toEqual(singleCurrencyBackup(formatVersion).transactions.sort(byId));
    } finally {
      await s.close();
    }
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

  it('accepts a batch whose saved count and total are stale (rows deleted or re-amounted later)', async () => {
    const backup = validImportBackup() as any;
    backup.importBatches[0].acceptedCount = 3;
    backup.importBatches[0].acceptedTotalCents = '-9999';
    expect(() => validateBackup(backup)).not.toThrow();

    const s = await freshStore();
    try {
      await s.backup.restore(backup);
      expect(await s.importBatches.get('batch')).toMatchObject({ acceptedCount: 1, acceptedTotalCents: -50n });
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
