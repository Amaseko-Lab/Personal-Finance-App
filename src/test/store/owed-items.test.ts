import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStore, validateBackup, BACKUP_FORMAT_VERSION, type Store } from '../../store';
import { openNodeConnection } from '../../persistence/node/open-node';
import { MIGRATIONS, runMigrations } from '../../persistence/migrations';
import { createAccount } from '../../domain/ledger/account';
import { Money } from '../../domain/money/money';
import { createOwedItem, type CreateOwedItemInput, type OwedItem } from '../../domain/owed';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let stores: Store[] = [];
afterEach(async () => { await Promise.all(stores.map((s) => s.close().catch(() => undefined))); stores = []; });

async function fresh(): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
  return store;
}

const owed = (over: Partial<CreateOwedItemInput> = {}): OwedItem => createOwedItem({
  id: 'sam', person: 'Sam', direction: 'owed_to_me', amount: usd('20.50'), note: 'Dinner', createdOn: '2026-12-18', remindAt: '2026-12-25T09:00', ...over,
});

describe('schema v11 → v12', () => {
  it('adds an empty owed_items table to a v11 database and keeps its data', async () => {
    const conn = await openNodeConnection();
    await conn.exec('PRAGMA foreign_keys = ON');
    for (const m of MIGRATIONS.filter((m) => m.version <= 11)) await conn.exec(m.up);
    await conn.setUserVersion(11);
    await conn.run('INSERT INTO accounts (id, name, type, currency, archived) VALUES (?, ?, ?, ?, ?)', ['chk', 'Checking', 'checking', 'USD', 0]);
    expect(await runMigrations(conn)).toBe(12);
    expect(await conn.all('SELECT * FROM owed_items')).toEqual([]);
    expect(await conn.all('SELECT id FROM accounts')).toEqual([{ id: 'chk' }]);
    const insert = (amount: number, direction: string): Promise<unknown> => conn.run(
      'INSERT INTO owed_items (id, person, direction, amount_cents, currency, created_on) VALUES (?, ?, ?, ?, ?, ?)',
      [`x${amount}${direction}`, 'Sam', direction, amount, 'USD', '2026-12-18'],
    );
    await expect(insert(0, 'owed_to_me')).rejects.toThrow();
    await expect(insert(-5, 'i_owe')).rejects.toThrow();
    await expect(insert(5, 'sideways')).rejects.toThrow();
    await insert(5, 'i_owe');
    await expect(conn.run(
      "INSERT INTO owed_items (id, person, direction, amount_cents, currency, created_on, settled_transaction_id) VALUES ('y', 'Sam', 'i_owe', 5, 'USD', '2026-12-18', 't1')",
    )).rejects.toThrow();
    await conn.close();
  });
});

describe('owed item repository', () => {
  it('saves, edits, lists in order and deletes', async () => {
    const store = await fresh();
    await store.owedItems.save(owed());
    expect(await store.owedItems.get('sam')).toEqual(owed());
    await store.owedItems.save(owed({ id: 'rent', person: 'Alex', direction: 'i_owe', amount: usd('300'), note: undefined, remindAt: '2026-12-20T18:30' }));
    await store.owedItems.save(owed({ id: 'old', person: 'Kai', settledOn: '2026-12-19', settledTransactionId: 'ghost', remindAt: undefined }));
    expect((await store.owedItems.list()).map((i) => i.id)).toEqual(['rent', 'sam', 'old']);
    await store.owedItems.save(owed({ amount: usd('25') }));
    expect((await store.owedItems.get('sam'))?.amount.toDecimalString()).toBe('25.00');
    await store.owedItems.delete('sam');
    expect((await store.owedItems.list()).map((i) => i.id)).toEqual(['rent', 'old']);
    // A link to a transaction that is gone is kept: the item still reads as settled.
    expect((await store.owedItems.get('old'))?.settledTransactionId).toBe('ghost');
  });
});

describe('backup format 8: money owed', () => {
  it('round-trips money owed through export and restore', async () => {
    const source = await fresh();
    await source.owedItems.save(owed());
    await source.owedItems.save(owed({ id: 'paid', person: 'Kai', direction: 'i_owe', note: undefined, remindAt: undefined, settledOn: '2026-12-19' }));
    const backup = await source.backup.export({ created: '2026-12-18T00:00:00.000Z' });
    expect(backup.formatVersion).toBe(BACKUP_FORMAT_VERSION);
    expect(backup.owedItems).toEqual([
      { id: 'sam', person: 'Sam', direction: 'owed_to_me', amount: { minorUnits: '2050', currency: 'USD' }, note: 'Dinner', createdOn: '2026-12-18', remindAt: '2026-12-25T09:00' },
      { id: 'paid', person: 'Kai', direction: 'i_owe', amount: { minorUnits: '2050', currency: 'USD' }, createdOn: '2026-12-18', settledOn: '2026-12-19' },
    ]);
    const target = await createMemoryStore();
    stores.push(target);
    await target.backup.restoreJSON(JSON.stringify(backup));
    expect(await target.owedItems.list()).toEqual(await source.owedItems.list());
    expect(await target.backup.export({ created: '2026-12-18T00:00:00.000Z' })).toEqual(backup);
    expect(await target.integrity()).toBe('');
  });

  it('a restore replaces money owed; a format 7 backup restores with none', async () => {
    const store = await fresh();
    const empty = await store.backup.export();
    await store.owedItems.save(owed());
    await store.backup.restore(empty);
    expect(await store.owedItems.list()).toEqual([]);

    await store.owedItems.save(owed());
    const v7 = { ...(await store.backup.export()) } as Record<string, unknown>;
    delete v7.owedItems;
    v7.formatVersion = 7;
    await store.backup.restore(v7);
    expect(await store.owedItems.list()).toEqual([]);
  });

  it('rejects bad money owed before writing anything', async () => {
    const store = await fresh();
    await store.owedItems.save(owed({ id: 'keep' }));
    const good = await store.backup.export();
    const [sample] = good.owedItems!;
    const bad: [string, unknown, RegExp][] = [
      ['missing section', undefined, /requires an owedItems array/],
      ['duplicate id', [sample, sample], /duplicate money owed item 'keep'/],
      ['zero amount', [{ ...sample, amount: { minorUnits: '0', currency: 'USD' } }], /more than zero/],
      ['bad direction', [{ ...sample, direction: 'both' }], /direction/],
      ['bad reminder', [{ ...sample, remindAt: '2026-12-25 09:00' }], /reminder/],
      ['other currency', [{ ...sample, amount: { minorUnits: '100', currency: 'EUR' } }], /differs from the backup currency/],
      ['link while open', [{ ...sample, settledTransactionId: 't1' }], /only a settled item/],
      ['not an object', ['x'], /must be an object/],
    ];
    for (const [name, items, message] of bad) {
      const payload = { ...good, owedItems: items };
      expect(() => validateBackup(payload), name).toThrow(message);
      await expect(store.backup.restore(payload), name).rejects.toThrow(message);
    }
    expect(() => validateBackup({ ...good, formatVersion: 7 })).toThrow(/cannot carry owedItems/);
    expect((await store.owedItems.list()).map((i) => i.id)).toEqual(['keep']);
  });
});
