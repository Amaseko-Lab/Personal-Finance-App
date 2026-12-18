import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStore, validateBackup, BACKUP_FORMAT_VERSION, type Store } from '../../store';
import { openNodeConnection } from '../../persistence/node/open-node';
import { MIGRATIONS, runMigrations } from '../../persistence/migrations';
import { createStore } from '../../store/store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createCategory } from '../../domain/categorization/category';
import { Money } from '../../domain/money/money';
import { createRecurringItem, type CreateRecurringItemInput, type RecurringItem } from '../../domain/recurring';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let stores: Store[] = [];
afterEach(async () => { await Promise.all(stores.map((s) => s.close().catch(() => undefined))); stores = []; });

async function fresh(): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'housing', name: 'Housing' }));
  return store;
}

const bill = (over: Partial<CreateRecurringItemInput> = {}): RecurringItem => createRecurringItem({
  id: 'rent', accountId: 'chk', payee: 'Rent', amount: usd('-1500.25'), categoryId: 'housing', frequency: 'monthly', nextDate: '2026-11-30', dayOfMonth: 31, ...over,
});

describe('schema v9 → v10', () => {
  it('adds an empty recurring_items table to a v9 database and keeps its data', async () => {
    const conn = await openNodeConnection();
    await conn.exec('PRAGMA foreign_keys = ON');
    for (const m of MIGRATIONS.filter((m) => m.version <= 9)) await conn.exec(m.up);
    await conn.setUserVersion(9);
    await conn.run('INSERT INTO accounts (id, name, type, currency, archived) VALUES (?, ?, ?, ?, ?)', ['chk', 'Checking', 'checking', 'USD', 0]);
    expect(await runMigrations(conn)).toBe(12); // v10, then the additive v11 and v12
    expect(await conn.all('SELECT * FROM recurring_items')).toEqual([]);
    const insert = (amount: bigint, frequency: string, day: number): Promise<unknown> => conn.run(
      'INSERT INTO recurring_items (id, account_id, payee, amount_cents, currency, frequency, next_date, day_of_month) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [`r-${String(amount)}-${frequency}-${day}`, 'chk', 'Rent', amount, 'USD', frequency, '2026-11-01', day],
    );
    await expect(insert(0n, 'monthly', 1)).rejects.toThrow();
    await expect(insert(-100n, 'daily', 1)).rejects.toThrow();
    await expect(insert(-100n, 'monthly', 32)).rejects.toThrow();
    await insert(-100n, 'monthly', 1);
    const store = await createStore({ connection: conn });
    expect((await store.recurringItems.list()).map((r) => r.amount.minorUnits)).toEqual([-100n]);
    expect((await store.accounts.list()).map((a) => a.id)).toEqual(['chk']);
    await store.close();
  });
});

describe('recurring item repository', () => {
  it('saves, reads, replaces and deletes items exactly, soonest first', async () => {
    const store = await fresh();
    await store.recurringItems.save(bill());
    expect(await store.recurringItems.get('rent')).toEqual(bill());
    await store.recurringItems.save(bill({ id: 'gym', payee: 'Gym', amount: usd('-9.99'), categoryId: undefined, frequency: 'weekly', nextDate: '2026-11-04', dayOfMonth: undefined }));
    expect((await store.recurringItems.list()).map((r) => r.id)).toEqual(['gym', 'rent']);
    await store.recurringItems.save(bill({ amount: usd('-1600') }));
    expect((await store.recurringItems.get('rent'))?.amount.toDecimalString()).toBe('-1600.00');
    expect((await store.recurringItems.get('gym'))?.categoryId).toBeUndefined();
    await store.recurringItems.delete('rent');
    expect((await store.recurringItems.list()).map((r) => r.id)).toEqual(['gym']);
    expect(await store.transactions.list()).toEqual([]);
  });

  it('rejects a bill the ledger could not take before writing anything', async () => {
    const store = await fresh();
    await expect(store.recurringItems.save(bill({ accountId: 'missing' }))).rejects.toThrow(/account/);
    await expect(store.recurringItems.save(bill({ amount: Money.fromDecimalString('-1', 'EUR') }))).rejects.toThrow(/EUR/);
    await expect(store.recurringItems.save(bill({ categoryId: 'nope' }))).rejects.toThrow();
    await expect(store.recurringItems.save({ ...bill(), amount: usd('5') })).rejects.toThrow(/money going out/);
    expect(await store.recurringItems.list()).toEqual([]);
  });

  it('removes an account\'s items with the account', async () => {
    const store = await fresh();
    await store.recurringItems.save(bill());
    await store.accounts.delete('chk');
    expect(await store.recurringItems.list()).toEqual([]);
  });
});

describe(`backup format ${BACKUP_FORMAT_VERSION}`, () => {
  async function populated(): Promise<Store> {
    const store = await fresh();
    await store.transactions.create(createTransaction({ id: 't1', accountId: 'chk', date: '2026-10-01', amount: usd('2000'), kind: 'openingBalance' }));
    await store.recurringItems.save(bill());
    await store.recurringItems.save(bill({ id: 'gym', payee: 'Gym', amount: usd('-10'), categoryId: undefined, frequency: 'fortnightly', nextDate: '2026-11-04', dayOfMonth: undefined }));
    return store;
  }

  it('round-trips repeating items exactly through export → restore', async () => {
    const source = await populated();
    const backup = await source.backup.export({ created: '2026-11-03T00:00:00.000Z' });
    expect(backup.formatVersion).toBe(8);
    expect(backup.recurringItems).toEqual([
      { id: 'gym', accountId: 'chk', payee: 'Gym', amount: { minorUnits: '-1000', currency: 'USD' }, frequency: 'fortnightly', nextDate: '2026-11-04', dayOfMonth: 4 },
      { id: 'rent', accountId: 'chk', payee: 'Rent', amount: { minorUnits: '-150025', currency: 'USD' }, categoryId: 'housing', frequency: 'monthly', nextDate: '2026-11-30', dayOfMonth: 31 },
    ]);
    const target = await createMemoryStore(); stores.push(target);
    await target.backup.restoreJSON(JSON.stringify(backup));
    expect(await target.recurringItems.list()).toEqual(await source.recurringItems.list());
    expect(await target.backup.export({ created: '2026-11-03T00:00:00.000Z' })).toEqual(backup);
  });

  it('rejects malformed repeating items before any write', async () => {
    const source = await populated();
    const backup = JSON.parse(await source.backup.exportJSON()) as Record<string, unknown>;
    const [gym, rent] = backup.recurringItems as Record<string, unknown>[];
    const withItems = (items: unknown): Record<string, unknown> => ({ ...backup, recurringItems: items });
    expect(() => validateBackup({ ...backup, recurringItems: undefined })).toThrow(/recurringItems array/);
    expect(() => validateBackup({ ...backup, formatVersion: 5 })).toThrow(/cannot carry recurringItems/);
    expect(() => validateBackup(withItems([rent, rent]))).toThrow(/duplicate repeating item/);
    expect(() => validateBackup(withItems([{ ...rent, accountId: 'gone' }]))).toThrow(/unknown account/);
    expect(() => validateBackup(withItems([{ ...rent, categoryId: 'gone' }]))).toThrow(/unknown category/);
    expect(() => validateBackup(withItems([{ ...rent, amount: { minorUnits: '-1', currency: 'EUR' } }]))).toThrow(/differs from its account/);
    expect(() => validateBackup(withItems([{ ...rent, amount: { minorUnits: '100', currency: 'USD' } }]))).toThrow(/money going out/);
    expect(() => validateBackup(withItems([{ ...rent, frequency: 'daily' }]))).toThrow(/frequency/);
    expect(() => validateBackup(withItems([{ ...rent, nextDate: '2026-11-15' }]))).toThrow(/does not fall on day 31/);
    expect(() => validateBackup(withItems([{ ...gym, dayOfMonth: '4' }]))).toThrow(/dayOfMonth/);
    await expect(source.backup.restore(withItems([{ ...rent, payee: '' }]))).rejects.toThrow(/payee/);
    expect((await source.recurringItems.list()).length).toBe(2);
  });

  // Formats 1–5 predate repeating bills: each restores (REPLACE) with none.
  const legacyShapes: Record<number, readonly string[]> = {
    5: ['owedItems', 'attachments', 'recurringItems'],
    4: ['owedItems', 'attachments', 'recurringItems'],
    3: ['owedItems', 'attachments', 'recurringItems', 'planScenarios'],
    2: ['owedItems', 'attachments', 'recurringItems', 'planScenarios', 'holdings', 'holdingPrices'],
    1: ['owedItems', 'attachments', 'recurringItems', 'planScenarios', 'holdings', 'holdingPrices', 'importBatches', 'importRows'],
  };
  for (const [format, dropped] of Object.entries(legacyShapes)) {
    it(`a format ${format} backup restores with no repeating items`, async () => {
      const store = await populated();
      const payload = JSON.parse(await store.backup.exportJSON()) as Record<string, unknown>;
      for (const key of dropped) delete payload[key];
      payload.formatVersion = Number(format);
      await store.backup.restore(payload);
      expect(await store.recurringItems.list()).toEqual([]);
      expect((await store.transactions.list()).map((t) => t.id)).toEqual(['t1']);
      expect((await store.categories.list()).map((c) => c.id)).toEqual(['housing']);
    });
  }
});
