import { describe, it, expect } from 'vitest';
import { createMemoryStore, InvalidStoreStateError, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { SCHEMA_VERSION } from '../../persistence/migrations';

const money = (s: string): Money => Money.fromDecimalString(s, 'USD');

async function freshStore(): Promise<Store> {
  return createMemoryStore();
}

describe('Store lifecycle', () => {
  it('createMemoryStore opens a migrated in-memory store with a clear backend', async () => {
    const s = await freshStore();
    try {
      expect(s.schemaVersion).toBe(SCHEMA_VERSION);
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
      await s.transaction(async (tx) => {
        await tx.transactions.create(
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

  it('archived accounts retain history but reject new transactions', async () => {
    const s = await freshStore();
    try {
      await s.accounts.create(createAccount({ id: 'archived', name: 'Old account', type: 'checking' }));
      await s.transactions.create(createTransaction({ id: 'history', accountId: 'archived', date: '2026-01-01', amount: money('-1.00'), kind: 'expense' }));
      await s.accounts.archive('archived');
      expect((await s.accounts.get('archived'))?.archived).toBe(true);
      expect(await s.transactions.get('history')).toBeDefined();
      await expect(s.transactions.create(createTransaction({ id: 'new', accountId: 'archived', date: '2026-01-02', amount: money('-2.00'), kind: 'expense' }))).rejects.toThrow(/archived/);
    } finally {
      await s.close();
    }
  });
});