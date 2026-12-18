import { describe, it, expect } from 'vitest';
import {
  createMemoryStore,
  type Store,
  type BackupData,
} from '../../store';
import { BACKUP_FORMAT_VERSION } from '../../store';
import {
  exportBackupForDownload,
  readValidatedBackup,
  restoreValidatedBackup,
} from '../../app/settings/data-commands';
import {
  acceptanceSeed,
  seedStore,
  money,
  essentialTypesSeed,
} from './fixtures';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import {
  createGoal,
  createGoalContribution,
} from '../../domain/goals';
import {
  createCategory,
} from '../../domain/categorization';
import {
  createCategorizationRule,
  provenanceForManualDecision,
  provenanceForRuleApplication,
} from '../../domain/categorization';

async function freshStore(): Promise<Store> {
  return createMemoryStore();
}

/** Snapshot the complete authoritative dataset for byte-identity comparisons. */
async function snapshot(s: Store): Promise<BackupData> {
  return s.backup.export();
}

/**
 * Populate a store with a rich, current-format dataset spanning every supported
 * fact surface: essential transaction kinds (opening/pending/cleared/transfer/
 * split), budget assignments, savings goals + signed contributions, categories,
 * a categorization rule and a rule-origin provenance record with `previous`,
 * and an import batch + provenance rows.
 */
async function populateRichStore(s: Store): Promise<void> {
  await seedStore(s, essentialTypesSeed());

  for (const c of [
    createCategory({ id: 'cat-groceries', name: 'Groceries' }),
    createCategory({ id: 'cat-dining', name: 'Dining' }),
    createCategory({ id: 'cat-entertainment', name: 'Entertainment' }),
    createCategory({ id: 'cat-salary', name: 'Salary' }),
    createCategory({ id: 'cat-uncategorized', name: 'Uncategorized' }),
  ]) {
    await s.categories.create(c);
  }

  await s.categorizationRules.create(
    createCategorizationRule({ id: 'r-gro', payeePattern: 'whole foods', categoryId: 'cat-groceries', order: 1 }),
  );
  // Manual decision then a rule-application that replaces it (keeps `previous`).
  const manual = provenanceForManualDecision({ transactionId: 'exp-cleared', categoryId: 'cat-uncategorized' });
  await s.categorizationProvenance.upsert(manual);
  await s.categorizationProvenance.upsert(
    provenanceForRuleApplication({
      proposal: { transactionId: 'exp-cleared', categoryId: 'cat-groceries', ruleId: 'r-gro' },
      existing: manual,
    }),
  );

  await s.goals.upsert(createGoal({ id: 'g-emergency', name: 'Emergency', target: money('1000.00'), targetMonth: '2026-06', accountId: 'acc-savings' }));
  await s.goals.upsert(createGoal({ id: 'g-vacation', name: 'Vacation', target: money('500.00'), targetMonth: '2026-08', categoryId: 'cat-dining' }));
  await s.goalContributions.upsert(createGoalContribution({ id: 'gc-1', goalId: 'g-emergency', date: '2026-01-15', amount: money('200.00') }));
  await s.goalContributions.upsert(createGoalContribution({ id: 'gc-2', goalId: 'g-emergency', date: '2026-02-15', amount: money('-50.00') }));
  await s.goalContributions.upsert(createGoalContribution({ id: 'gc-3', goalId: 'g-vacation', date: '2026-03-01', amount: money('75.00') }));

  await s.importBatches.commit({
    batch: {
      id: 'batch-1', accountId: 'acc-checking', sourceName: 'bank.csv',
      adapterVersion: 'bank-v1', importedAt: 123, acceptedCount: 1,
      acceptedTotalCents: -2500n, currency: 'USD',
    },
    rows: [{
      transaction: createTransaction({ id: 'imp-x', accountId: 'acc-checking', date: '2026-01-09', amount: money('-25.00'), kind: 'expense', status: 'pending' }),
      provenance: { sourceRecord: 1, sourceLine: 2, dedupeKey: 'd1', externalId: 'e1' },
    }],
  });
}

describe('Stage 11: legacy format v1 restore into a populated current store', () => {
  it('replaces the whole dataset with the v1 payload; newer collections restore empty', async () => {
    const s = await freshStore();
    try {
      await populateRichStore(s);
      // Confirm the current store is genuinely populated (non-empty everywhere).
      expect((await s.transactions.list()).length).toBeGreaterThan(0);
      expect((await s.goals.list()).length).toBe(2);
      expect((await s.categories.list()).length).toBe(5);
      expect((await s.importBatches.list()).length).toBe(1);
      expect((await s.categorizationProvenance.list()).length).toBe(1);

      // The expected domain values after restore.
      const expectedAccounts = [createAccount({ id: 'legacy-a', name: 'Legacy', type: 'checking' })];
      const expectedTxns = [
        createTransaction({ id: 'legacy-t', accountId: 'legacy-a', date: '2026-01-01', amount: money('100.00'), kind: 'income', categoryId: 'legacy-cat' }),
      ];
      const expectedAssignments = [
        createBudgetAssignment({ categoryId: 'legacy-cat', month: '2026-01', assigned: money('50.00'), rollover: 'none' }),
      ];

      // A legacy v1 payload — raw backup-format literals (a v1 backup never
      // carries a `splits` field on its transactions) covering only the fact
      // surfaces format v1 understood: accounts, transactions, assignments.
      // No goals, import provenance or categorization sections (all optional).
      const v1 = {
        formatVersion: 1,
        schemaVersion: 2,
        currency: 'USD',
        accounts: [{ id: 'legacy-a', name: 'Legacy', type: 'checking', currency: 'USD' }],
        transactions: [{
          id: 'legacy-t', accountId: 'legacy-a', date: '2026-01-01',
          amount: { minorUnits: '10000', currency: 'USD' }, status: 'cleared',
          kind: 'income', categoryId: 'legacy-cat',
        }],
        budgetAssignments: [{
          categoryId: 'legacy-cat', month: '2026-01',
          assigned: { minorUnits: '5000', currency: 'USD' }, rollover: 'none',
        }],
      };

      const validated = readValidatedBackup(s, JSON.stringify(v1));
      await restoreValidatedBackup(s, validated);

      // The restore represents the COMPLETE backed-up dataset: the legacy facts
      // are present and every newer/stale collection is now empty.
      expect(await s.accounts.list()).toEqual(expectedAccounts);
      expect(await s.transactions.list()).toEqual(expectedTxns);
      expect(await s.budgetAssignments.list()).toEqual(expectedAssignments);

      expect(await s.goals.list()).toEqual([]);
      expect(await s.goalContributions.list()).toEqual([]);
      expect(await s.categories.list()).toEqual([]);
      expect(await s.categorizationRules.list()).toEqual([]);
      expect(await s.categorizationProvenance.list()).toEqual([]);
      expect(await s.importBatches.list()).toEqual([]);
      expect(await s.importBatches.listRows('batch-1')).toEqual([]);
    } finally {
      await s.close();
    }
  });
});

describe('Stage 11: full application-path round trip preserves every fact', () => {
  it('export→validate→restore into a second store is deep-equal and idempotent', async () => {
    const a = await freshStore();
    let downloaded: { filename: string; text: string } | undefined;
    try {
      await populateRichStore(a);
      const before = await a.backup.export();

      // Application command path with an injected download spy.
      let calls = 0;
      await exportBackupForDownload(a, {
        download: (filename, text) => { downloaded = { filename, text }; calls += 1; },
        now: () => new Date('2026-09-20T12:00:00Z'),
      });
      expect(calls).toBe(1);
      expect(downloaded).toBeDefined();
      expect(downloaded!.filename).toMatch(/\.json$/);

      // The downloaded payload is a valid, parsed backup the read path accepts.
      const parsed = JSON.parse(downloaded!.text) as BackupData;
      expect(parsed.formatVersion).toBe(BACKUP_FORMAT_VERSION);
      // Every supported fact surface is present in the downloaded text.
      expect(parsed.transactions.find((t) => t.id === 'tr-out')!.transferId).toBe('tr-x');
      expect(parsed.transactions.find((t) => t.id === 'tr-in')!.transferId).toBe('tr-x');
      const split = parsed.transactions.find((t) => t.id === 'sp-split')!;
      expect(split.splits).toEqual([
        { categoryId: 'cat-dining', amount: { minorUnits: '-6000', currency: 'USD' } },
        { categoryId: 'cat-entertainment', amount: { minorUnits: '-4000', currency: 'USD' } },
      ]);
      expect(parsed.transactions.find((t) => t.id === 'inc-pending')!.status).toBe('pending');
      expect(parsed.transactions.find((t) => t.id === 'ob-open')!.kind).toBe('openingBalance');
      expect(parsed.categories!.map((c) => c.id)).toContain('cat-groceries');
      expect(parsed.categorizationRules!.map((r) => r.id)).toEqual(['r-gro']);
      const prov = parsed.categorizationProvenance!.find((p) => p.transactionId === 'exp-cleared')!;
      expect(prov.origin).toBe('rule');
      expect(prov.ruleId).toBe('r-gro');
      expect(prov.previous).toEqual({ categoryId: 'cat-uncategorized', origin: 'manual' });
      expect(parsed.goals!.map((g) => g.id)).toEqual(['g-emergency', 'g-vacation']);
      expect(parsed.goalContributions!.map((c) => c.id)).toEqual(['gc-1', 'gc-2', 'gc-3']);
      expect(parsed.importBatches!.map((b) => b.id)).toEqual(['batch-1']);
      expect(parsed.importRows).toEqual([
        { batchId: 'batch-1', transactionId: 'imp-x', sourceRecord: 1, sourceLine: 2, dedupeKey: 'd1', externalId: 'e1' },
      ]);

      const b = await freshStore();
      try {
        const validated = readValidatedBackup(b, downloaded!.text);
        await restoreValidatedBackup(b, validated);

        // Restored store's export is deep-equal to the source's.
        expect(await b.backup.export()).toEqual(before);

        // Idempotent: restoring the same payload again yields byte-identical state.
        await restoreValidatedBackup(b, readValidatedBackup(b, downloaded!.text));
        expect(await b.backup.export()).toEqual(before);
      } finally {
        await b.close();
      }
    } finally {
      await a.close();
    }
  });
});

describe('Stage 11: failed validation leaves the live store byte-identical', () => {
  it('rejects each malformed payload with a specific message and never mutates the store', async () => {
    const s = await freshStore();
    try {
      // Low-volume fixture so the dataset is small but real.
      await seedStore(s, acceptanceSeed());
      const before = await snapshot(s);

      const cases: { label: string; text: string; message: string }[] = [
        {
          label: 'future format version',
          text: JSON.stringify({ formatVersion: 999, schemaVersion: 2, accounts: [], transactions: [], budgetAssignments: [] }),
          message: `unsupported backup format version 999; this build supports ${BACKUP_FORMAT_VERSION}`,
        },
        {
          label: 'transaction referencing a missing account',
          text: JSON.stringify({
            formatVersion: 1, schemaVersion: 2, currency: 'USD', accounts: [],
            transactions: [{ id: 'x', accountId: 'ghost', date: '2026-01-01', amount: { minorUnits: '-100', currency: 'USD' }, status: 'cleared', kind: 'expense' }],
            budgetAssignments: [],
          }),
          message: "transaction 'x' references unknown account 'ghost'",
        },
        {
          label: 'unreconciled split',
          text: JSON.stringify({
            formatVersion: 1, schemaVersion: 2, currency: 'USD',
            accounts: [{ id: 'a', name: 'A', type: 'checking', currency: 'USD' }],
            transactions: [{ id: 'x', accountId: 'a', date: '2026-01-01', amount: { minorUnits: '-100', currency: 'USD' }, status: 'cleared', kind: 'expense', splits: [{ categoryId: 'd', amount: { minorUnits: '-30', currency: 'USD' } }] }],
            budgetAssignments: [],
          }),
          message: "transaction 'x' splits do not reconcile to its amount",
        },
        {
          label: 'unpaired transfer leg',
          text: JSON.stringify({
            formatVersion: 1, schemaVersion: 2, currency: 'USD',
            accounts: [{ id: 'a', name: 'A', type: 'checking', currency: 'USD' }],
            transactions: [{ id: 'x', accountId: 'a', date: '2026-01-01', amount: { minorUnits: '-100', currency: 'USD' }, status: 'cleared', kind: 'transfer', transferId: 't1' }],
            budgetAssignments: [],
          }),
          message: "transfer 't1' must have exactly two linked legs (found 1)",
        },
        {
          label: 'duplicate transaction id',
          text: JSON.stringify({
            formatVersion: 1, schemaVersion: 2, currency: 'USD',
            accounts: [{ id: 'a', name: 'A', type: 'checking', currency: 'USD' }],
            transactions: [
              { id: 'x', accountId: 'a', date: '2026-01-01', amount: { minorUnits: '-10', currency: 'USD' }, status: 'cleared', kind: 'expense' },
              { id: 'x', accountId: 'a', date: '2026-01-02', amount: { minorUnits: '-20', currency: 'USD' }, status: 'cleared', kind: 'expense' },
            ],
            budgetAssignments: [],
          }),
          message: "duplicate transaction id 'x'",
        },
        {
          label: 'empty object payload',
          text: '{}',
          message: `unsupported backup format version undefined; this build supports ${BACKUP_FORMAT_VERSION}`,
        },
        {
          label: 'non-backup JSON (array, not an object)',
          text: JSON.stringify([1, 2, 3]),
          message: 'backup must be a JSON object',
        },
      ];

      for (const c of cases) {
        // readValidatedBackup throws synchronously on malformed input.
        let threw = '';
        try {
          readValidatedBackup(s, c.text);
        } catch (err) {
          threw = err instanceof Error ? err.message : String(err);
        }
        expect(threw, c.label).toBe(c.message);
        // The live store is untouched after every rejection.
        expect(await snapshot(s), c.label).toEqual(before);
      }

      // Invalid JSON text is a distinct BackupError from the read path.
      expect(() => readValidatedBackup(s, '{not json')).toThrow('backup JSON is not valid JSON');
      expect(await snapshot(s)).toEqual(before);
    } finally {
      await s.close();
    }
  });
});

describe('Stage 11: a restore that fails MID-WRITE is atomic', () => {
  it('rolls back a write-time FK failure and leaves the populated store byte-identical', async () => {
    // validateBackup checks rule/category/account references but does NOT require
    // a categorization-provenance transactionId to exist in the backup's own
    // transactions. A payload whose provenance names a transaction absent from
    // `transactions` therefore passes validation yet violates the real
    // categorization_provenance→transactions FK on INSERT — a genuine write-time
    // failure reachable through the production Store, no fake SQL.
    const s = await freshStore();
    try {
      await populateRichStore(s);
      const before = await snapshot(s);
      expect((before.categorizationProvenance ?? []).length).toBe(1); // preconditions sane

      const dangling = {
        formatVersion: BACKUP_FORMAT_VERSION,
        schemaVersion: 2,
        currency: 'USD',
        accounts: [{ id: 'a', name: 'A', type: 'checking', currency: 'USD' }],
        transactions: [], // does NOT include 'exp-cleared'
        budgetAssignments: [],
        importBatches: [],
        importRows: [],
        categories: [{ id: 'cat-groceries', name: 'Groceries', archived: false }],
        categorizationRules: [],
        categorizationProvenance: [{ transactionId: 'exp-cleared', categoryId: 'cat-groceries', origin: 'manual' }],
        holdings: [],
        holdingPrices: [],
        planScenarios: [],
        recurringItems: [],
        attachments: [],
        owedItems: [],
      };

      // Validation passes (this is a *write*-time failure, not a validation one).
      const validated = readValidatedBackup(s, JSON.stringify(dangling));
      expect(validated.categorizationProvenance).toHaveLength(1);

      await expect(restoreValidatedBackup(s, validated)).rejects.toThrow();

      // The failed restore rolled back: the populated store is byte-identical.
      expect(await snapshot(s)).toEqual(before);
      // The prior provenance record survives the rollback too.
      expect((await s.categorizationProvenance.get('exp-cleared'))?.origin).toBe('rule');
    } finally {
      await s.close();
    }
  });
});

describe('Stage 11: empty-store export and restore', () => {
  it('exports a format-2 payload with empty collections and restores it without error', async () => {
    const empty = await freshStore();
    try {
      const payload = await empty.backup.export();
      expect(payload.formatVersion).toBe(BACKUP_FORMAT_VERSION);
      expect(payload.accounts).toEqual([]);
      expect(payload.transactions).toEqual([]);
      expect(payload.budgetAssignments).toEqual([]);
      expect(payload.goals).toEqual([]);
      expect(payload.goalContributions).toEqual([]);
      expect(payload.categories).toEqual([]);
      expect(payload.categorizationRules).toEqual([]);
      expect(payload.categorizationProvenance).toEqual([]);
      expect(payload.importBatches).toEqual([]);
      expect(payload.importRows).toEqual([]);

      // Empty payload through the full application path, into a populated store,
      // empties it without error.
      const populated = await freshStore();
      try {
        await populateRichStore(populated);
        expect((await populated.transactions.list()).length).toBeGreaterThan(0);
        const text = await empty.backup.exportJSON();
        await restoreValidatedBackup(populated, readValidatedBackup(populated, text));
        expect(await populated.accounts.list()).toEqual([]);
        expect(await populated.transactions.list()).toEqual([]);
        expect(await populated.budgetAssignments.list()).toEqual([]);
        expect(await populated.goals.list()).toEqual([]);
        expect(await populated.categories.list()).toEqual([]);
        expect(await populated.importBatches.list()).toEqual([]);
      } finally {
        await populated.close();
      }
    } finally {
      await empty.close();
    }
  });
});

describe('Stage 11: durability and integrity surfaces the UI consumes', () => {
  it('reports a clean integrity() and a memory durability status with a capability object', async () => {
    const s = await freshStore();
    try {
      await seedStore(s, acceptanceSeed());
      expect(await s.integrity()).toBe('');

      const status = await s.status();
      expect(status.backend).toBe('memory');
      expect(['durable', 'best_effort', 'unavailable', 'unknown']).toContain(status.durability);
      // The durability/capability surface the Stage 11 UI reads from.
      expect(typeof status.durability).toBe('string');
      expect(status.capability).toBeDefined();
      expect(typeof status.capability.opfsSupported).toBe('boolean');
      expect(typeof status.capability.persistentGranted === 'boolean' || status.capability.persistentGranted === null).toBe(true);
      expect(typeof status.capability.persistRequestAvailable).toBe('boolean');
      expect(typeof status.privateModeRisk).toBe('string');
    } finally {
      await s.close();
    }
  });
});