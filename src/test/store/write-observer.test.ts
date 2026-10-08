import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';

let store: Store | null = null;
afterEach(async () => {
  await store?.close();
  store = null;
});

async function observed(): Promise<{ store: Store; count: () => number }> {
  store = await createMemoryStore();
  let n = 0;
  store.onChange(() => {
    n += 1;
  });
  return { store, count: () => n };
}

describe('Store.onChange', () => {
  it('notifies after a write and never for reads or exports', async () => {
    const { store: s, count } = await observed();
    await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking' }));
    const afterWrite = count();
    expect(afterWrite).toBeGreaterThan(0);
    await s.accounts.list();
    await s.backup.export();
    await s.backup.exportJSON();
    expect(count()).toBe(afterWrite);
  });

  it('notifies once for a committed transaction and not for a rolled-back one', async () => {
    const { store: s, count } = await observed();
    await s.transaction(async (tx) => {
      await tx.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking' }));
      await tx.accounts.create(createAccount({ id: 'b', name: 'B', type: 'checking' }));
    });
    expect(count()).toBe(1);
    await expect(
      s.transaction(async (tx) => {
        await tx.accounts.create(createAccount({ id: 'c', name: 'C', type: 'checking' }));
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    expect(count()).toBe(1);
  });

  it('notifies after a restore and stops after unsubscribe', async () => {
    const { store: s, count } = await observed();
    await s.backup.restore(await s.backup.export());
    expect(count()).toBeGreaterThan(0);
    const before = count();
    let other = 0;
    const off = s.onChange(() => {
      other += 1;
    });
    off();
    await s.accounts.create(createAccount({ id: 'z', name: 'Z', type: 'checking' }));
    expect(other).toBe(0);
    expect(count()).toBeGreaterThan(before);
  });
});
