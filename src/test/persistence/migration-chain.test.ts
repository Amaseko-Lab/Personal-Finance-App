import { describe, expect, it } from 'vitest';
import { openNodeConnection } from '../../persistence/node/open-node';
import { MIGRATIONS, SCHEMA_VERSION } from '../../persistence/migrations';
import type { SqliteConnection } from '../../persistence/connection';
import { createStore, type Store } from '../../store/store';
import { createMemoryStore } from '../../store';
import { createCategory } from '../../domain/categorization/category';
import { createHolding, Quantity } from '../../domain/investments';
import { createAccount } from '../../domain/ledger/account';
import { Money } from '../../domain/money/money';
import { createPlanScenario, defaultScenarioInput } from '../../domain/planning';
import { createRecurringItem } from '../../domain/recurring';
import { acceptanceSeed } from '../store/fixtures';
import { seedLegacyDatabase, legacyFacts } from './legacy-fixtures';

/**
 * Roadmap Stage 20 — the whole migration chain, from every schema version a
 * user could still have on disk to the current one.
 *
 * For each historical version N: build a database exactly as that release
 * left it (migrations 1…N, `user_version = N`) holding real data, open it
 * through the production `createStore` path, and prove that
 *   - it lands on the current version with the same schema as a fresh DB,
 *   - every pre-existing row survives unchanged,
 *   - integrity and foreign-key checks are clean,
 *   - the newest features can be written, and
 *   - a backup of the migrated DB restores into a fresh one identically.
 */

async function databaseAt(version: number): Promise<SqliteConnection> {
  const conn = await openNodeConnection();
  for (const migration of MIGRATIONS.filter((m) => m.version <= version)) await conn.exec(migration.up);
  await conn.setUserVersion(version);
  return conn;
}

async function schemaSignature(conn: SqliteConnection): Promise<string[]> {
  const rows = await conn.all("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name");
  return rows.map((r) => `${String(r.type)} ${String(r.name)}: ${String(r.sql).replace(/\s+/g, ' ')}`);
}

async function everything(store: Store): Promise<unknown> {
  return {
    accounts: await store.accounts.list(),
    transactions: await store.transactions.list(),
    budgetAssignments: await store.budgetAssignments.list(),
    goals: await store.goals.list(),
    goalContributions: await store.goalContributions.list(),
    categories: await store.categories.list(),
    rules: await store.categorizationRules.list(),
    holdings: await store.holdings.list(),
    prices: await store.holdingPrices.list(),
    scenarios: await store.planScenarios.list(),
    recurringItems: await store.recurringItems.list(),
  };
}

describe('migration chain (roadmap Stage 20)', () => {
  it('has one migration per schema version, in order', () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual(Array.from({ length: SCHEMA_VERSION }, (_, i) => i + 1));
  });

  const fresh = (async () => {
    const conn = await openNodeConnection();
    const store = await createStore({ connection: conn });
    try { return await schemaSignature(conn); } finally { await store.close(); }
  })();

  for (const version of MIGRATIONS.map((m) => m.version)) {
    it(`a version ${version} database with data migrates to version ${SCHEMA_VERSION} intact`, async () => {
      const conn = await databaseAt(version);
      const seed = acceptanceSeed();
      await seedLegacyDatabase(conn, seed);
      const factsBefore = await legacyFacts(conn);

      const store = await createStore({ connection: conn });
      expect(store.schemaVersion).toBe(SCHEMA_VERSION);
      expect(await conn.userVersion()).toBe(SCHEMA_VERSION);
      expect(await schemaSignature(conn)).toEqual(await fresh);

      expect(await legacyFacts(conn)).toEqual(factsBefore);
      expect(await store.accounts.list()).toHaveLength(seed.accounts.length);
      expect(await store.transactions.list()).toHaveLength(seed.transactions.length);
      for (const account of seed.accounts) expect(await store.accounts.get(account.id)).toEqual(account);
      for (const transaction of seed.transactions) expect(await store.transactions.get(transaction.id)).toEqual(transaction);
      expect((await store.budgetAssignments.list()).length).toBe(seed.assignments.length);
      expect(await store.integrity()).toBe('');
      expect(await conn.all('PRAGMA foreign_key_check')).toEqual([]);

      // The newest features work on a migrated database.
      await store.accounts.create(createAccount({ id: 'acc-brokerage', name: 'Brokerage', type: 'investment' }));
      await store.holdings.create(createHolding({
        id: 'h-new', accountId: 'acc-brokerage', name: 'Index fund', quantity: Quantity.fromDecimalString('2'),
        currency: 'USD', costBasis: Money.fromDecimalString('100', 'USD'), assetClass: 'stocks',
      }));
      // Category changes (v9) start empty on a migrated database, and can then be written.
      expect(await conn.all('SELECT * FROM plan_category_changes')).toEqual([]);
      await store.categories.create(createCategory({ id: 'cat-plan-chain', name: 'Plan chain category' }));
      await store.planScenarios.save(createPlanScenario({
        ...defaultScenarioInput('plan-new', 'USD'),
        categoryChanges: [{ categoryId: 'cat-plan-chain', change: Money.fromDecimalString('-25', 'USD') }],
      }));
      expect((await store.planScenarios.get('plan-new'))?.categoryChanges).toHaveLength(1);
      expect(await store.recurringItems.list()).toEqual([]);
      await store.recurringItems.save(createRecurringItem({
        id: 'bill-new', accountId: seed.accounts[0]!.id, payee: 'Rent', amount: Money.fromDecimalString('-1500', seed.accounts[0]!.currency),
        frequency: 'monthly', nextDate: '2026-11-30', dayOfMonth: 31,
      }));

      // And a backup of it restores into a fresh database identically.
      const backup = await store.backup.export({ created: '2026-09-23T00:00:00.000Z' });
      const restored = await createMemoryStore();
      await restored.backup.restore(JSON.parse(JSON.stringify(backup, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))) as unknown);
      expect(await everything(restored)).toEqual(await everything(store));
      await restored.close();
      await store.close();
    });
  }
});
