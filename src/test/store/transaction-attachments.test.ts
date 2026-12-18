import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStore, validateBackup, BackupError, type Store } from '../../store';
import { openNodeConnection } from '../../persistence/node/open-node';
import { MIGRATIONS, runMigrations } from '../../persistence/migrations';
import { createStore } from '../../store/store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createTransactionAttachment, MAX_NOTE_LENGTH, MAX_RECEIPT_BYTES } from '../../domain/ledger/attachment';
import { InvalidAttachmentError } from '../../domain/ledger/errors';
import { Money } from '../../domain/money/money';
import { RecordNotFoundError } from '../../persistence/errors';
import { base64ToBytes, bytesToBase64 } from '../../store/base64';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const photo = (size = 64): Uint8Array => Uint8Array.from({ length: size }, (_, i) => (i * 37) % 256);
let stores: Store[] = [];
afterEach(async () => { await Promise.all(stores.map((s) => s.close().catch(() => undefined))); stores = []; });

async function fresh(): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
  await store.accounts.create(createAccount({ id: 'sav', name: 'Savings', type: 'savings' }));
  await store.transactions.create(createTransaction({ id: 'lunch', accountId: 'chk', date: '2026-12-01', amount: usd('-12.50'), kind: 'expense', memo: 'Pad Thai' }));
  await store.transactions.create(createTransaction({ id: 'pay', accountId: 'chk', date: '2026-12-02', amount: usd('3000'), kind: 'income' }));
  await store.transactions.createTransfer([
    createTransaction({ id: 'tr-out', accountId: 'chk', date: '2026-12-03', amount: usd('-100'), kind: 'transfer', transferId: 'tr' }),
    createTransaction({ id: 'tr-in', accountId: 'sav', date: '2026-12-03', amount: usd('100'), kind: 'transfer', transferId: 'tr' }),
  ]);
  return store;
}

describe('transaction note and receipt photo (domain)', () => {
  it('trims the note, treats a blank note as none, and keeps nothing when both are empty', () => {
    expect(createTransactionAttachment({ transactionId: 't', note: '  Team lunch  ' })).toEqual({ transactionId: 't', note: 'Team lunch' });
    expect(createTransactionAttachment({ transactionId: 't', note: '   ' })).toBeUndefined();
    expect(createTransactionAttachment({ transactionId: 't' })).toBeUndefined();
  });

  it('rejects a note that is too long, an unknown picture type, an empty photo and an oversized one', () => {
    expect(() => createTransactionAttachment({ transactionId: 't', note: 'x'.repeat(MAX_NOTE_LENGTH + 1) })).toThrow(InvalidAttachmentError);
    expect(createTransactionAttachment({ transactionId: 't', note: 'x'.repeat(MAX_NOTE_LENGTH) })?.note).toHaveLength(MAX_NOTE_LENGTH);
    expect(() => createTransactionAttachment({ transactionId: 't', receipt: { mime: 'image/gif', data: photo() } })).toThrow(InvalidAttachmentError);
    expect(() => createTransactionAttachment({ transactionId: 't', receipt: { mime: 'image/jpeg', data: new Uint8Array() } })).toThrow(InvalidAttachmentError);
    expect(() => createTransactionAttachment({ transactionId: 't', receipt: { mime: 'image/jpeg', data: photo(MAX_RECEIPT_BYTES + 1) } })).toThrow(InvalidAttachmentError);
  });

  it('base64 round-trips every byte and refuses text that is not base64', () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
    expect(base64ToBytes('not base64!')).toBeNull();
    expect(base64ToBytes('abc')).toBeNull();
  });
});

describe('schema v10 → v11', () => {
  it('adds an empty transaction_attachments table to a v10 database and keeps its data', async () => {
    const conn = await openNodeConnection();
    await conn.exec('PRAGMA foreign_keys = ON');
    for (const m of MIGRATIONS.filter((m) => m.version <= 10)) await conn.exec(m.up);
    await conn.setUserVersion(10);
    await conn.run('INSERT INTO accounts (id, name, type, currency, archived) VALUES (?, ?, ?, ?, ?)', ['chk', 'Checking', 'checking', 'USD', 0]);
    await conn.run("INSERT INTO transactions (id, account_id, date, amount_cents, currency, status, kind, memo) VALUES ('t1', 'chk', '2026-12-01', -1250, 'USD', 'cleared', 'expense', 'Lunch')");
    expect(await runMigrations(conn)).toBe(12);
    expect(await conn.all('SELECT * FROM transaction_attachments')).toEqual([]);
    // The table refuses rows that would not map back.
    const insert = (note: string | null, mime: string | null, data: Uint8Array | null, id = 't1'): Promise<unknown> =>
      conn.run('INSERT INTO transaction_attachments (transaction_id, note, receipt_mime, receipt_data) VALUES (?, ?, ?, ?)', [id, note, mime, data]);
    await expect(insert(null, null, null)).rejects.toThrow();
    await expect(insert('', null, null)).rejects.toThrow();
    await expect(insert(null, 'image/gif', photo())).rejects.toThrow();
    await expect(insert(null, 'image/jpeg', null)).rejects.toThrow();
    await expect(insert('Hi', null, null, 'missing')).rejects.toThrow();
    await insert('Hi', 'image/jpeg', photo());
    const store = await createStore({ connection: conn });
    expect(await store.transactionAttachments.get('t1')).toEqual({ transactionId: 't1', note: 'Hi', receipt: { mime: 'image/jpeg', data: photo() } });
    expect((await store.transactions.get('t1'))?.memo).toBe('Lunch');
    await store.close();
  });
});

describe('transaction attachment repository', () => {
  it('saves, reads, replaces and removes a note and photo', async () => {
    const store = await fresh();
    expect(await store.transactionAttachments.get('lunch')).toBeUndefined();
    await store.transactionAttachments.save('lunch', { note: 'With Sam', receipt: { mime: 'image/jpeg', data: photo() } });
    expect(await store.transactionAttachments.get('lunch')).toEqual({ transactionId: 'lunch', note: 'With Sam', receipt: { mime: 'image/jpeg', data: photo() } });
    expect(await store.transactionAttachments.summaries()).toEqual(new Map([['lunch', { note: 'With Sam', hasReceipt: true }]]));
    // Taking the photo off keeps the note.
    await store.transactionAttachments.save('lunch', { note: 'With Sam', receipt: null });
    expect(await store.transactionAttachments.get('lunch')).toEqual({ transactionId: 'lunch', note: 'With Sam' });
    // Clearing both removes the row.
    await store.transactionAttachments.save('lunch', { note: '  ' });
    expect(await store.transactionAttachments.list()).toEqual([]);
    await expect(store.transactionAttachments.save('nope', { note: 'x' })).rejects.toBeInstanceOf(RecordNotFoundError);
  });

  it('an edit of the transaction itself never touches its note or photo', async () => {
    const store = await fresh();
    await store.transactionAttachments.save('lunch', { note: 'With Sam', receipt: { mime: 'image/png', data: photo() } });
    await store.transactions.update(createTransaction({ id: 'lunch', accountId: 'chk', date: '2026-12-01', amount: usd('-15'), kind: 'expense' }));
    expect(await store.transactionAttachments.get('lunch')).toEqual({ transactionId: 'lunch', note: 'With Sam', receipt: { mime: 'image/png', data: photo() } });
  });

  it('goes with its transaction when the transaction is deleted', async () => {
    const store = await fresh();
    await store.transactionAttachments.save('lunch', { note: 'With Sam' });
    await store.transactionAttachments.save('tr-out', { note: 'Rainy day' });
    await store.transactions.delete('lunch');
    await store.transactions.deleteTransfer('tr');
    expect(await store.transactionAttachments.list()).toEqual([]);
    expect(await store.integrity()).toBe('');
  });

  it('Undo of a delete brings the note and photo back exactly', async () => {
    const store = await fresh();
    await store.transactionAttachments.save('lunch', { note: 'With Sam', receipt: { mime: 'image/webp', data: photo(300) } });
    await store.transactionAttachments.save('tr-out', { note: 'Rainy day' });
    const before = await store.transactionAttachments.list();
    const snapshot = await store.transactions.deleteEntries({ ids: ['lunch', 'pay'], transferIds: ['tr'] });
    expect(snapshot.entries.find((e) => e.transaction.id === 'lunch')?.attachment?.note).toBe('With Sam');
    expect(snapshot.entries.find((e) => e.transaction.id === 'pay')?.attachment).toBeUndefined();
    expect(await store.transactionAttachments.list()).toEqual([]);
    await store.transactions.restoreEntries(snapshot);
    expect(await store.transactionAttachments.list()).toEqual(before);
  });
});

describe('backup format 7: notes and receipt photos', () => {
  it('round-trips notes and photos exactly through export → restore, as base64', async () => {
    const source = await fresh();
    await source.transactionAttachments.save('lunch', { note: 'With Sam', receipt: { mime: 'image/jpeg', data: photo(5000) } });
    await source.transactionAttachments.save('pay', { note: 'December' });
    const backup = await source.backup.export({ created: '2026-12-16T00:00:00.000Z' });
    expect(backup.formatVersion).toBe(8);
    expect(backup.attachments).toEqual([
      { transactionId: 'lunch', note: 'With Sam', receipt: { mime: 'image/jpeg', data: bytesToBase64(photo(5000)) } },
      { transactionId: 'pay', note: 'December' },
    ]);
    const target = await createMemoryStore();
    stores.push(target);
    await target.backup.restoreJSON(JSON.stringify(backup));
    expect(await target.transactionAttachments.list()).toEqual(await source.transactionAttachments.list());
    expect(await target.backup.export({ created: '2026-12-16T00:00:00.000Z' })).toEqual(backup);
    expect(await target.integrity()).toBe('');
  });

  it('a restore replaces notes and photos; an older format restores with none', async () => {
    const store = await fresh();
    const empty = await store.backup.export();
    await store.transactionAttachments.save('lunch', { note: 'With Sam' });
    await store.backup.restore(empty);
    expect(await store.transactionAttachments.list()).toEqual([]);

    await store.transactionAttachments.save('lunch', { note: 'With Sam' });
    const v6 = { ...(await store.backup.export()) } as Record<string, unknown>;
    delete v6.attachments;
    delete v6.owedItems;
    v6.formatVersion = 6;
    await store.backup.restore(v6);
    expect(await store.transactionAttachments.list()).toEqual([]);
    expect((await store.transactions.list()).map((t) => t.id).sort()).toEqual(['lunch', 'pay', 'tr-in', 'tr-out']);
  });

  it('rejects bad notes and photos before writing anything', async () => {
    const store = await fresh();
    await store.transactionAttachments.save('lunch', { note: 'Keep me' });
    const good = await store.backup.export();
    const bad: [string, unknown, RegExp][] = [
      ['missing section', undefined, /requires an attachments array/],
      ['unknown transaction', [{ transactionId: 'ghost', note: 'x' }], /unknown transaction 'ghost'/],
      ['duplicate', [{ transactionId: 'pay', note: 'a' }, { transactionId: 'pay', note: 'b' }], /duplicate note or receipt photo/],
      ['note not text', [{ transactionId: 'pay', note: 5 }], /note must be a string/],
      ['empty', [{ transactionId: 'pay', note: ' ' }], /empty note and no receipt photo/],
      ['bad base64', [{ transactionId: 'pay', receipt: { mime: 'image/jpeg', data: '***' } }], /not valid base64/],
      ['bad type', [{ transactionId: 'pay', receipt: { mime: 'image/gif', data: bytesToBase64(photo()) } }], /JPEG, PNG or WebP/],
    ];
    for (const [, attachments, message] of bad) {
      const payload = { ...good, attachments } as unknown;
      expect(() => validateBackup(payload)).toThrow(BackupError);
      expect(() => validateBackup(payload)).toThrow(message);
      await expect(store.backup.restore(payload)).rejects.toBeInstanceOf(BackupError);
    }
    expect(() => validateBackup({ ...good, formatVersion: 6, recurringItems: [] })).toThrow(/cannot carry attachments/);
    expect(await store.transactionAttachments.list()).toEqual([{ transactionId: 'lunch', note: 'Keep me' }]);
  });
});
