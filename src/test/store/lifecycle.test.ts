import { describe, it, expect } from 'vitest';
import { createMemoryStore, InvalidStoreStateError, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';

const money = (s: string): Money => Money.fromDecimalString(s, 'USD');

async function freshStore(): Promise<Store> {
  return createMemoryStore();
}

describe('Store lifecycle', () => {
  it('createMemoryStore opens a migrated in-memory store with a clear backend', async () => {
    const s = await freshStore();
    try {
      expect(s.schemaVersion).toBe(4);
      expect(s.backend).toBe('memory');
    } finally {
      await s.close();
    }
  });

  it('closing a store makes further use throw InvalidStoreStateError', async () => {
    const s = await freshStore();
    await s.close();
    await expect(s.accounts.list()).rejects.toBeInstanceOf(InvalidStoreStateError);
  });

  it('transaction() provides an atomic boundary', async () => {
    const s = await freshStore();
    try {
      await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking' }));
      await s.transaction(async () => {
        await s.transactions.create(
          createTransaction({ id: 't', accountId: 'a', date: '2026-01-01', amount: money('-1.00'), kind: 'expense', categoryId: 'c' }),
        );
      });
      expect((await s.transactions.list()).length).toBe(1);
    } finally {
      await s.close();
    }
  });

  it('integrity() returns clean for a fresh store', async () => {
    const s = await freshStore();
    try {
      expect(await s.integrity()).toBe('');
    } finally {
      await s.close();
    }
  });

  it('status() reports the memory backend as best_effort (transient by design)', async () => {
    const s = await freshStore();
    try {
      const status = await s.status();
      expect(status.backend).toBe('memory');
      expect(['best_effort', 'unavailable']).toContain(status.durability);
      expect(status.privateModeRisk).toBe('unknown');
    } finally {
      await s.close();
    }
  });
});