import { describe, expect, it } from 'vitest';
import { backupContentHash, backupIsEmpty } from '../../sync/snapshot';
import type { BackupData } from '../../store';

const backup = (over: Record<string, unknown> = {}): BackupData =>
  ({ formatVersion: 4, schemaVersion: 8, currency: 'USD', accounts: [{ id: 'a' }, { id: 'b' }], transactions: [{ id: 't', splits: [1, 2] }], ...over }) as unknown as BackupData;

describe('backup content hash', () => {
  it('ignores the created time and the order of record lists', async () => {
    const a = await backupContentHash(backup({ created: '2026-01-01' }));
    const b = await backupContentHash(backup({ accounts: [{ id: 'b' }, { id: 'a' }] }));
    expect(a).toBe(b);
  });

  it('changes when any fact changes, including order inside a record', async () => {
    const base = await backupContentHash(backup());
    expect(await backupContentHash(backup({ accounts: [{ id: 'a' }] }))).not.toBe(base);
    expect(await backupContentHash(backup({ transactions: [{ id: 't', splits: [2, 1] }] }))).not.toBe(base);
    expect(await backupContentHash(backup({ currency: 'EUR' }))).not.toBe(base);
  });

  it('knows an empty database', () => {
    expect(backupIsEmpty(backup({ accounts: [], transactions: [] }))).toBe(true);
    expect(backupIsEmpty(backup())).toBe(false);
  });
});
