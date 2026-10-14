import type { SqliteConnection } from '../../persistence/connection';
import type { Seed } from '../store/fixtures';

/** Build real historical databases using only columns present since V1. */
export async function seedLegacyDatabase(conn: SqliteConnection, seed: Seed): Promise<void> {
  await conn.transaction(async (tx) => {
    for (const a of seed.accounts) {
      await tx.run('INSERT INTO accounts (id, name, type, currency) VALUES (?,?,?,?)',
        [a.id, a.name, a.type, a.currency]);
    }
    for (const t of seed.transactions) {
      await tx.run(
        'INSERT INTO transactions (id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [t.id, t.accountId, t.date, t.amount.minorUnits, t.amount.currency, t.status, t.kind, t.categoryId ?? null, t.transferId ?? null, t.memo ?? null],
      );
      for (const [idx, split] of t.splits.entries()) {
        await tx.run('INSERT INTO transaction_splits (transaction_id, idx, category_id, amount_cents) VALUES (?,?,?,?)',
          [t.id, idx, split.categoryId, split.amount.minorUnits]);
      }
    }
    for (const a of seed.assignments) {
      await tx.run('INSERT INTO budget_assignments (category_id, month, assigned_cents, currency, rollover) VALUES (?,?,?,?,?)',
        [a.categoryId, a.month, a.assigned.minorUnits, a.assigned.currency, a.rollover]);
    }
  });
}

/** Compare all original facts, including split children, across migrations. */
export async function legacyFacts(conn: SqliteConnection): Promise<unknown> {
  return {
    accounts: await conn.all('SELECT id, name, type, currency FROM accounts ORDER BY id'),
    transactions: await conn.all('SELECT id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo FROM transactions ORDER BY id'),
    splits: await conn.all('SELECT transaction_id, idx, category_id, amount_cents FROM transaction_splits ORDER BY transaction_id, idx'),
    assignments: await conn.all('SELECT category_id, month, assigned_cents, currency, rollover FROM budget_assignments ORDER BY category_id, month'),
  };
}
