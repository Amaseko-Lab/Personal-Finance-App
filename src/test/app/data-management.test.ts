// @vitest-environment jsdom
/**
 * Stage 11 — application-layer data-management seam.
 *
 * Covers (pure + deterministic hook-level) the four frozen modules:
 *   - src/app/settings/backup-summary.ts   (backupFilename, describeBackup, formatByteSize)
 *   - src/app/settings/data-commands.ts    (parseBackupText, exportBackupForDownload,
 *                                          readValidatedBackup, restoreValidatedBackup, errorText)
 *   - src/app/settings/useDataManagement.ts (RESTORE_CONFIRMATION_WORD, canRestore gate,
 *                                          stale-async guard, persist-never-on-mount)
 *   - src/app/settings/download.ts         (DownloadAction boundary)
 *
 * jsdom is required only for the hook-level tests (tiny render probe). Memory
 * stores, exports and TextEncoder all work under jsdom (verified), so the file
 * lives in a single environment as instructed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import {
  BACKUP_FORMAT_VERSION,
  BackupError,
  createMemoryStore,
  type BackupData,
  type Store,
} from '../../store';
import {
  backupFilename,
  describeBackup,
  formatByteSize,
  LEGACY_FORMAT_VERSION,
} from '../../app/settings/backup-summary';
import {
  errorText,
  exportBackupForDownload,
  parseBackupText,
  readValidatedBackup,
  restoreValidatedBackup,
} from '../../app/settings/data-commands';
import {
  RESTORE_CONFIRMATION_WORD,
  useDataManagement,
  type DataManagementData,
  type UseDataManagementOptions,
} from '../../app/settings/useDataManagement';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { createGoal, createGoalContribution } from '../../domain/goals';
import { createCategory } from '../../domain/categorization/category';
import { createCategorizationRule } from '../../domain/categorization/rule';
import { Money } from '../../domain/money/money';

const money = (s: string): Money => Money.fromDecimalString(s, 'USD');
const CREATED = '2026-09-20T05:34:03.000Z';
const NOW = () => new Date('2026-09-20T05:34:03Z');

let openStores: Store[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await Promise.all(openStores.map((store) => store.close().catch(() => undefined)));
  openStores = [];
});

/** A minimal valid current-format payload (validators' happy base for mutation). */
function minimalV2(schemaVersion: number, overrides: Record<string, unknown> = {}): object {
  return {
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion,
    currency: 'USD',
    created: CREATED,
    accounts: [{ id: 'a1', name: 'Checking', type: 'checking', currency: 'USD' }],
    transactions: [],
    budgetAssignments: [],
    goals: [],
    goalContributions: [],
    importBatches: [],
    importRows: [],
    categories: [],
    categorizationRules: [],
    categorizationProvenance: [],
    holdings: [],
    holdingPrices: [],
    planScenarios: [],
    recurringItems: [],
    attachments: [],
    owedItems: [],
    ...overrides,
  };
}

/** A store populated across accounts, transactions, budgets, goals and categories. */
async function populatedStore(): Promise<Store> {
  const store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'a-check', name: 'Checking', type: 'checking' }));
  await store.accounts.create(createAccount({ id: 'a-save', name: 'Savings', type: 'savings' }));
  await store.transactions.saveMany([
    createTransaction({
      id: 't-pay', accountId: 'a-check', date: '2026-09-01', amount: money('5000.00'),
      kind: 'income', categoryId: 'cat-food',
    }),
    createTransaction({
      id: 't-txn', accountId: 'a-check', date: '2026-09-02', amount: money('-100.00'),
      kind: 'expense', categoryId: 'cat-food',
    }),
    createTransaction({
      id: 't-tr-out', accountId: 'a-check', date: '2026-09-03', amount: money('-1000.00'),
      kind: 'transfer', transferId: 'tr-1',
    }),
    createTransaction({
      id: 't-tr-in', accountId: 'a-save', date: '2026-09-03', amount: money('1000.00'),
      kind: 'transfer', transferId: 'tr-1',
    }),
    createTransaction({
      id: 't-split', accountId: 'a-check', date: '2026-09-04', amount: money('-100.00'),
      kind: 'expense', splits: [
        { categoryId: 'cat-food', amount: money('-60.00') },
        { categoryId: 'cat-fun', amount: money('-40.00') },
      ],
    }),
  ]);
  await store.budgetAssignments.upsert(
    createBudgetAssignment({ categoryId: 'cat-food', month: '2026-09', assigned: money('500.00'), rollover: 'full' }),
  );
  await store.budgetAssignments.upsert(
    createBudgetAssignment({ categoryId: 'cat-fun', month: '2026-09', assigned: money('50.00'), rollover: 'none' }),
  );
  await store.goals.upsert(createGoal({ id: 'g-emerg', name: 'Emergency', target: money('10000.00') }));
  await store.goalContributions.upsert(
    createGoalContribution({ id: 'gc-1', goalId: 'g-emerg', date: '2026-09-01', amount: money('500.00') }),
  );
  await store.categories.create(createCategory({ id: 'cat-food', name: 'Food' }));
  await store.categories.create(createCategory({ id: 'cat-fun', name: 'Fun' }));
  await store.categorizationRules.upsert(
    createCategorizationRule({ id: 'r-grocery', payeePattern: 'walmart', categoryId: 'cat-food', order: 1 }),
  );
  return store;
}

/** Renders the hook through a tiny probe that exposes the latest data object. */
function renderHook(
  store: Store,
  options: UseDataManagementOptions = {},
): { get: () => DataManagementData } {
  let data: DataManagementData;
  const Probe = () => {
    data = useDataManagement(store, options);
    return createElement('div');
  };
  render(createElement(Probe));
  return { get: () => data };
}

/** Capture the full dataset as a string so "unchanged" is a provable identity. */
async function datasetSnapshot(store: Store): Promise<string> {
  return JSON.stringify(await store.backup.export());
}

// ---------------------------------------------------------------------------
// 1. deterministic filename + downloaded text === the store's own payload
// ---------------------------------------------------------------------------

describe('exportBackupForDownload', () => {
  it('derives a deterministic filename from the injected clock and downloads exactly the payload', async () => {
    const store = await createMemoryStore();
    openStores.push(store);
    await store.accounts.create(createAccount({ id: 'a1', name: 'Checking', type: 'checking' }));
    await store.transactions.saveMany([
      createTransaction({
        id: 't1', accountId: 'a1', date: '2026-09-01', amount: money('5000.00'),
        kind: 'income', categoryId: 'cat-food',
      }),
    ]);
    await store.categories.create(createCategory({ id: 'cat-food', name: 'Food' }));

    let downloaded: { filename: string; text: string } | undefined;
    const result = await exportBackupForDownload(store, {
      download: (filename, text) => {
        downloaded = { filename, text };
      },
      now: NOW,
    });

    expect(result.filename).toBe('meridian-backup-2026-09-20.json');
    expect(result.filename).toBe(backupFilename(NOW().toISOString()));
    expect(downloaded!.filename).toBe(result.filename);

    // The downloaded text is exactly the store's own export serialization.
    const fresh = await store.backup.export({ created: CREATED });
    expect(JSON.parse(downloaded!.text)).toEqual(JSON.parse(JSON.stringify(fresh)));

    // The payload carries the authoritative collections only — no derived value.
    expect(Object.keys(JSON.parse(downloaded!.text)).sort()).toEqual(
      [
        'formatVersion', 'schemaVersion', 'currency', 'created',
        'accounts', 'transactions', 'budgetAssignments',
        'goals', 'goalContributions', 'importBatches', 'importRows',
        'categories', 'categorizationRules', 'categorizationProvenance',
        'holdings', 'holdingPrices', 'planScenarios', 'recurringItems', 'attachments', 'owedItems',
      ].sort(),
    );
  });

  it('reports lastExport.bytes as the UTF-8 byte length of the written text', async () => {
    const store = await createMemoryStore();
    openStores.push(store);
    await store.accounts.create(createAccount({ id: 'a1', name: 'Checking', type: 'checking' }));
    await store.transactions.saveMany([
      createTransaction({
        id: 't1', accountId: 'a1', date: '2026-09-01', amount: money('-100.00'),
        kind: 'expense', categoryId: 'cat-food', memo: 'café ☕ zákinou',
      }),
    ]);
    await store.categories.create(createCategory({ id: 'cat-food', name: 'Food' }));

    let written = '';
    const result = await exportBackupForDownload(store, {
      download: (_filename, text) => {
        written = text;
      },
      now: NOW,
    });

    expect(result.bytes).toBe(new TextEncoder().encode(written).length);
    // Proof this is a true UTF-8 (not UTF-16) byte count: multibyte BMP chars inflate it.
    expect(new TextEncoder().encode(written).length).toBeGreaterThan(written.length);
    expect(result.bytes).toBe(
      new TextEncoder().encode(JSON.stringify(await store.backup.export({ created: CREATED }))).length,
    );
  });

  it('exports an empty store as a format-version 2 payload with empty collections', async () => {
    const store = await createMemoryStore();
    openStores.push(store);

    let downloaded = '';
    const result = await exportBackupForDownload(store, {
      download: (_filename, text) => {
        downloaded = text;
      },
      now: NOW,
    });

    const payload = JSON.parse(downloaded);
    expect(payload.formatVersion).toBe(BACKUP_FORMAT_VERSION);
    expect(result.filename).toBe(backupFilename(NOW().toISOString()));
    for (const key of [
      'accounts', 'transactions', 'budgetAssignments', 'goals', 'goalContributions',
      'importBatches', 'importRows', 'categories', 'categorizationRules',
      'categorizationProvenance',
    ]) {
      expect(payload[key]).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------
// 4. malformed JSON / empty file → specific message, nothing written
// ---------------------------------------------------------------------------

describe('parseBackupText / readValidatedBackup', () => {
  it('turns malformed JSON and an empty file into the typed message and writes nothing', async () => {
    const store = await createMemoryStore();
    openStores.push(store);
    const before = await datasetSnapshot(store);

    for (const text of ['{ not json', '']) {
      let caught: unknown;
      try {
        readValidatedBackup(store, text);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(BackupError);
      expect(errorText(caught)).toBe('backup JSON is not valid JSON');
      expect(await datasetSnapshot(store)).toBe(before);
    }

    expect(() => parseBackupText('{ broken')).toThrow(BackupError);
    expect(() => parseBackupText('{ broken')).toThrow('backup JSON is not valid JSON');
  });

  // 5. malformed / unsupported payloads are each rejected with a specific message.
  const malformedCases: {
    name: string;
    build: (schemaVersion: number) => string;
    message: string;
  }[] = [
    {
      name: 'future format version 9',
      build: (s) => JSON.stringify(minimalV2(s, { formatVersion: 9 })),
      message: 'unsupported backup format version 9; this build supports 8',
    },
    {
      name: 'a transaction referencing a missing account',
      build: (s) =>
        JSON.stringify(
          minimalV2(s, {
            transactions: [{
              id: 't1', accountId: 'missing', date: '2026-09-01',
              amount: { minorUnits: '-100', currency: 'USD' }, status: 'cleared', kind: 'expense',
            }],
          }),
        ),
      message: "transaction 't1' references unknown account 'missing'",
    },
    {
      name: 'a split whose children do not reconcile',
      build: (s) =>
        JSON.stringify(
          minimalV2(s, {
            transactions: [{
              id: 't2', accountId: 'a1', date: '2026-09-02',
              amount: { minorUnits: '-100', currency: 'USD' }, status: 'cleared', kind: 'expense',
              splits: [
                { categoryId: 'x', amount: { minorUnits: '-40', currency: 'USD' } },
                { categoryId: 'y', amount: { minorUnits: '-30', currency: 'USD' } },
              ],
            }],
          }),
        ),
      message: "transaction 't2' splits do not reconcile to its amount",
    },
    {
      name: 'an unpaired transfer leg',
      build: (s) =>
        JSON.stringify(
          minimalV2(s, {
            transactions: [{
              id: 't3', accountId: 'a1', date: '2026-09-03',
              amount: { minorUnits: '-1000', currency: 'USD' }, status: 'cleared',
              kind: 'transfer', transferId: 'tr-1',
            }],
          }),
        ),
      message: "transfer 'tr-1' must have exactly two linked legs (found 1)",
    },
    {
      name: 'a duplicate account id',
      build: (s) =>
        JSON.stringify(
          minimalV2(s, {
            accounts: [
              { id: 'a1', name: 'Checking', type: 'checking', currency: 'USD' },
              { id: 'a1', name: 'Savings', type: 'savings', currency: 'USD' },
            ],
          }),
        ),
      message: "duplicate account id 'a1'",
    },
    {
      name: 'an empty object {}',
      build: () => '{}',
      message: 'unsupported backup format version undefined; this build supports 8',
    },
    {
      name: 'valid JSON that is not a backup payload',
      build: () => '[1,2,3]',
      message: 'backup must be a JSON object',
    },
  ];

  it.each(malformedCases)(
    'rejects $name and leaves the live store untouched',
    async ({ build, message }) => {
      const store = await createMemoryStore();
      openStores.push(store);
      const before = await datasetSnapshot(store);

      let caught: unknown;
      try {
        readValidatedBackup(store, build(store.schemaVersion));
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(BackupError);
      expect(errorText(caught)).toBe(message);
      expect(await datasetSnapshot(store)).toBe(before);
    },
  );
});

// ---------------------------------------------------------------------------
// 6. + 7. describeBackup composition
// ---------------------------------------------------------------------------

describe('describeBackup', () => {
  it('describes a real exported payload of a populated store with every count', async () => {
    const store = await populatedStore();
    openStores.push(store);

    const exported = await store.backup.export({ created: CREATED });
    const summary = describeBackup(exported);

    expect(summary.formatVersion).toBe(BACKUP_FORMAT_VERSION);
    expect(summary.schemaVersion).toBe(store.schemaVersion);
    expect(summary.currency).toBe('USD');
    expect(summary.created).toBe(CREATED);
    expect(summary.legacy).toBe(false);
    expect(summary.counts).toEqual({
      accounts: 2,
      transactions: 5,
      budgetAssignments: 2,
      goals: 1,
      goalContributions: 1,
      categories: 2,
      categorizationRules: 1,
      categorizationProvenance: 0,
      importBatches: 0,
      importRows: 0,
      holdings: 0,
      holdingPrices: 0,
      planScenarios: 0,
      recurringItems: 0,
      attachments: 0,
      owedItems: 0,
    });
    expect(summary.absentCollections).toEqual([]);
  });

  it('reports absentCollections for a format-2 payload that omits an optional section', () => {
    const payload: BackupData = {
      formatVersion: 2,
      schemaVersion: 6,
      currency: 'USD',
      created: CREATED,
      accounts: [],
      transactions: [],
      budgetAssignments: [],
      goals: [],
      goalContributions: [],
      importBatches: [],
      importRows: [],
      // categories / categorizationRules / categorizationProvenance intentionally omitted
    };
    const summary = describeBackup(payload);
    expect(summary.absentCollections).toEqual([
      'categories',
      'categorization rules',
      'categorization provenance',
      // Format 2 predates Stage 15 holdings: they restore empty too.
      'investment holdings',
      'holding prices',
      // ...and roadmap Stage 15 planning scenarios (format 4).
      'planning scenarios',
      // ...and repeating bills (format 6).
      'repeating bills',
      // ...and transaction notes and receipt photos (format 7).
      'notes and receipt photos',
      // ...and money owed (format 8).
      'money owed',
    ]);
  });

  it('labels a legacy format-version 1 payload with legacy absent collections', async () => {
    const store = await createMemoryStore();
    const payload = {
      formatVersion: LEGACY_FORMAT_VERSION,
      schemaVersion: 1,
      currency: 'USD',
      accounts: [],
      transactions: [],
      budgetAssignments: [],
    };
    // Prove the v1 payload is a genuine payload the store's own validator accepts.
    const backup = store.backup.validate(payload);

    const summary = describeBackup(backup);
    expect(summary.legacy).toBe(true);
    expect(summary.formatVersion).toBe(LEGACY_FORMAT_VERSION);
    expect(summary.created).toBeNull();
    expect(summary.counts.goals).toBe(0);
    expect(summary.absentCollections).toEqual([
      'savings goals',
      'goal contributions',
      'import history',
      'import provenance',
      'categories',
      'categorization rules',
      'categorization provenance',
      'investment holdings',
      'holding prices',
      'planning scenarios',
      'repeating bills',
      'notes and receipt photos',
      'money owed',
    ]);
  });
});

// ---------------------------------------------------------------------------
// 9. formatByteSize
// ---------------------------------------------------------------------------

describe('formatByteSize', () => {
  it('never invents a value for unknown and formats exact byte sizes for KB/MB/GB', () => {
    expect(formatByteSize(null)).toBeNull();
    expect(formatByteSize(-5)).toBeNull();
    expect(formatByteSize(Number.NaN)).toBeNull();
    expect(formatByteSize(Number.POSITIVE_INFINITY)).toBeNull();

    expect(formatByteSize(0)).toBe('0 B');
    expect(formatByteSize(512)).toBe('512 B');
    expect(formatByteSize(1023)).toBe('1023 B');
    expect(formatByteSize(1024)).toBe('1.0 KB');
    expect(formatByteSize(2.5 * 1024)).toBe('2.5 KB');
    expect(formatByteSize(1024 * 1024)).toBe('1.0 MB');
    expect(formatByteSize(1024 ** 3)).toBe('1.0 GB');
  });
});

// ---------------------------------------------------------------------------
// 10. restore replaces the dataset (through restoreValidatedBackup)
// ---------------------------------------------------------------------------

describe('restoreValidatedBackup', () => {
  it('replaces the live dataset so stale account/transaction ids are gone', async () => {
    const source = await createMemoryStore();
    openStores.push(source);
    await source.accounts.create(createAccount({ id: 'acc-new', name: 'New', type: 'checking' }));
    await source.transactions.saveMany([
      createTransaction({
        id: 't-new', accountId: 'acc-new', date: '2026-09-01', amount: money('100.00'),
        kind: 'income', categoryId: 'cat-food',
      }),
    ]);
    await source.categories.create(createCategory({ id: 'cat-food', name: 'Food' }));
    const json = JSON.stringify(await source.backup.export({ created: CREATED }));

    const target = await createMemoryStore();
    openStores.push(target);
    await target.accounts.create(createAccount({ id: 'acc-stale', name: 'Stale', type: 'checking' }));
    await target.transactions.saveMany([
      createTransaction({
        id: 't-stale', accountId: 'acc-stale', date: '2026-01-01', amount: money('50.00'),
        kind: 'income',
      }),
    ]);
    expect((await target.accounts.list()).map((a) => a.id)).toEqual(['acc-stale']);

    const validated = readValidatedBackup(target, json);
    await restoreValidatedBackup(target, validated);

    expect((await target.accounts.list()).map((a) => a.id)).toEqual(['acc-new']);
    expect((await target.transactions.list()).map((t) => t.id)).toEqual(['t-new']);
    expect((await target.accounts.list()).map((a) => a.id)).not.toContain('acc-stale');
    expect((await target.transactions.list()).map((t) => t.id)).not.toContain('t-stale');
  });
});

// ---------------------------------------------------------------------------
// Hook-level: confirmation gate, stale-async guard, persist-never-on-mount, restore
// ---------------------------------------------------------------------------

describe('useDataManagement', () => {
  it('gates restore: needs an exact validated payload AND the exact typed word, trimmed', async () => {
    const store = await createMemoryStore();
    openStores.push(store);
    const { get } = renderHook(store);
    await waitFor(() => expect(get().restorePhase).toBe('idle'));

    // No validated payload yet.
    expect(get().canRestore).toBe(false);

    // An invalid file lands in 'invalid' — still gated.
    await get().selectFile(new File(['{ nope'], 'x.json') as unknown as File);
    await waitFor(() => expect(get().restorePhase).toBe('invalid'));
    expect(get().canRestore).toBe(false);

    // A valid file lands in 'validated', but an empty confirmation still gates.
    const json = JSON.stringify(await store.backup.export({ created: CREATED }));
    await get().selectFile(new File([json], 'backup.json') as unknown as File);
    await waitFor(() => {
      expect(get().restorePhase).toBe('validated');
      expect(get().summary).not.toBeNull();
    });
    expect(get().canRestore).toBe(false);
    // confirmRestore is a no-op while gated — the dataset must not change.
    const before = await datasetSnapshot(store);
    await get().confirmRestore();
    await waitFor(() => expect(get().restorePhase).toBe('validated'));
    expect(await datasetSnapshot(store)).toBe(before);

    // Wrong casing — still gated.
    get().setConfirmation('replace');
    await waitFor(() => expect(get().confirmationSatisfied).toBe(false));
    expect(get().canRestore).toBe(false);

    // Whitespace only trims to '' — still gated.
    get().setConfirmation('   ');
    await waitFor(() => expect(get().confirmation).toBe('   '));
    expect(get().canRestore).toBe(false);

    // The exact word, with surrounding whitespace trimmed — gate opens.
    get().setConfirmation(`  ${RESTORE_CONFIRMATION_WORD}  `);
    await waitFor(() => expect(get().confirmationSatisfied).toBe(true));
    expect(get().canRestore).toBe(true);
  });

  it('confirms and performs the atomic REPLACE restore through the hook', async () => {
    const source = await createMemoryStore();
    openStores.push(source);
    await source.accounts.create(createAccount({ id: 'acc-new', name: 'New', type: 'checking' }));
    await source.transactions.saveMany([
      createTransaction({
        id: 't-new', accountId: 'acc-new', date: '2026-09-01', amount: money('100.00'), kind: 'income',
      }),
    ]);
    const json = JSON.stringify(await source.backup.export({ created: CREATED }));

    const target = await createMemoryStore();
    openStores.push(target);
    await target.accounts.create(createAccount({ id: 'acc-stale', name: 'Stale', type: 'checking' }));

    const { get } = renderHook(target);
    await waitFor(() => expect(get().restorePhase).toBe('idle'));

    await get().selectFile(new File([json], 'backup.json') as unknown as File);
    await waitFor(() => expect(get().restorePhase).toBe('validated'));
    get().setConfirmation(` ${RESTORE_CONFIRMATION_WORD} `);
    await waitFor(() => expect(get().canRestore).toBe(true));

    await get().confirmRestore();
    await waitFor(() => expect(get().restorePhase).toBe('success'));

    expect((await target.accounts.list()).map((a) => a.id)).toEqual(['acc-new']);
    expect((await target.transactions.list()).map((t) => t.id)).toEqual(['t-new']);
  });

  it('protects a newer selection from a slow earlier file read (stale-async guard)', async () => {
    const store = await createMemoryStore();
    openStores.push(store);
    const { get } = renderHook(store);
    await waitFor(() => expect(get().restorePhase).toBe('idle'));

    const jsonA = JSON.stringify(await store.backup.export({ created: '2026-01-01T00:00:00.000Z' }));
    const jsonB = JSON.stringify(await store.backup.export({ created: '2026-02-02T00:00:00.000Z' }));

    let releaseA: (() => void) | undefined;
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    const fileA = { text: async () => (await gateA, jsonA) } as unknown as File;
    const fileB = { text: async () => jsonB } as unknown as File;

    // First read stalls on gateA.
    const readA = get().selectFile(fileA);
    await waitFor(() => expect(get().restorePhase).toBe('reading'));

    // Newer selection resolves immediately and bumps the read identity.
    const readB = get().selectFile(fileB);
    await readB;
    await waitFor(() => expect(get().summary?.created).toBe('2026-02-02T00:00:00.000Z'));

    // Now the slow first read resolves — it must NOT overwrite the newer one.
    releaseA!();
    await readA;
    await waitFor(() => expect(get().restorePhase).toBe('validated'));
    expect(get().summary?.created).toBe('2026-02-02T00:00:00.000Z');
  });

  it('never calls requestPersistentStorage on mount', async () => {
    const store = await createMemoryStore();
    openStores.push(store);
    const spy = vi.spyOn(store, 'requestPersistentStorage');

    const { get } = renderHook(store);
    // Mount only issues the single status read; wait for it to resolve.
    await waitFor(() => expect(get().status).not.toBeNull());

    expect(spy).not.toHaveBeenCalled();
    expect(get().persistPhase).toBe('idle');
  });
});