import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStore, validateBackup, BACKUP_FORMAT_VERSION, type Store } from '../../store';
import { openNodeConnection } from '../../persistence/node/open-node';
import { runMigrations } from '../../persistence/migrations';
import {
  SCHEMA_V1,
  SCHEMA_V2_ADDITIONS,
  SCHEMA_V3_ADDITIONS,
  SCHEMA_V4_ADDITIONS,
  SCHEMA_V5_ADDITIONS,
  SCHEMA_V6_ADDITIONS,
  SCHEMA_V7_ADDITIONS,
} from '../../persistence/schema';
import { createStore } from '../../store/store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { Quantity, UnitPrice, createHolding, createHoldingPrice, InvalidHoldingError } from '../../domain/investments';
import { createPlanScenario, defaultScenarioInput, InvalidScenarioError } from '../../domain/planning';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let stores: Store[] = [];
afterEach(async () => { await Promise.all(stores.map((s) => s.close().catch(() => undefined))); stores = []; });

async function fresh(): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await store.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' }));
  await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
  return store;
}

const scenario = (over: Partial<Parameters<typeof createPlanScenario>[0]> = {}) =>
  createPlanScenario({ ...defaultScenarioInput('plan-a', 'USD'), ...over });

describe('holding cost basis and asset class (roadmap Stage 16)', () => {
  it('validates the new optional fields in the domain', () => {
    const base = { id: 'h', accountId: 'inv', name: 'Fund', quantity: Quantity.fromDecimalString('1'), currency: 'USD' };
    expect(createHolding({ ...base, costBasis: usd('100'), assetClass: 'bonds' })).toMatchObject({ assetClass: 'bonds' });
    expect(() => createHolding({ ...base, costBasis: usd('-1') })).toThrow(InvalidHoldingError);
    expect(() => createHolding({ ...base, costBasis: Money.fromDecimalString('1', 'EUR') })).toThrow(/currency/);
    expect(() => createHolding({ ...base, assetClass: 'gold' as never })).toThrow(/asset class/);
    expect(Object.keys(createHolding(base))).not.toContain('costBasis');
  });

  it('persists, updates and clears cost basis and asset class exactly', async () => {
    const store = await fresh();
    await store.holdings.create(createHolding({ id: 'h1', accountId: 'inv', name: 'Fund', quantity: Quantity.fromDecimalString('2'), currency: 'USD', costBasis: usd('1234.56'), assetClass: 'stocks' }));
    const got = await store.holdings.get('h1');
    expect(got?.costBasis?.toDecimalString()).toBe('1234.56');
    expect(got?.assetClass).toBe('stocks');
    await store.holdings.update(createHolding({ id: 'h1', accountId: 'inv', name: 'Fund', quantity: Quantity.fromDecimalString('2'), currency: 'USD' }));
    const cleared = await store.holdings.get('h1');
    expect(cleared?.costBasis).toBeUndefined();
    expect(cleared?.assetClass).toBeUndefined();
  });
});

describe('schema v7 → v8', () => {
  it('upgrades a v7 database, keeping every holding exactly and leaving plans empty', async () => {
    const conn = await openNodeConnection();
    await conn.exec('PRAGMA foreign_keys = ON');
    for (const sql of [SCHEMA_V1, SCHEMA_V2_ADDITIONS, SCHEMA_V3_ADDITIONS, SCHEMA_V4_ADDITIONS, SCHEMA_V5_ADDITIONS, SCHEMA_V6_ADDITIONS, SCHEMA_V7_ADDITIONS]) {
      await conn.exec(sql);
    }
    await conn.setUserVersion(7);
    await conn.run('INSERT INTO accounts (id, name, type, currency, archived) VALUES (?, ?, ?, ?, ?)', ['inv', 'Brokerage', 'investment', 'USD', 0]);
    await conn.run('INSERT INTO holdings (id, account_id, name, symbol, quantity_scaled, currency) VALUES (?, ?, ?, ?, ?, ?)', ['h1', 'inv', 'Fund', 'VTI', 150000000n, 'USD']);
    await conn.run('INSERT INTO holding_prices (holding_id, price_date, price_scaled, currency) VALUES (?, ?, ?, ?)', ['h1', '2026-09-01', 100000000n, 'USD']);
    expect(await runMigrations(conn)).toBe(12); // v8, then the additive v9, v10, v11 and v12
    const row = await conn.get('SELECT * FROM holdings WHERE id = ?', ['h1']);
    expect(BigInt(row?.quantity_scaled as number | bigint)).toBe(150000000n);
    expect(row?.cost_basis_cents).toBeNull();
    expect(row?.asset_class).toBeNull();
    expect(await conn.all('SELECT * FROM plan_scenarios')).toEqual([]);
    await expect(conn.run("UPDATE holdings SET asset_class = 'gold' WHERE id = 'h1'")).rejects.toThrow();
    await expect(conn.run('UPDATE holdings SET cost_basis_cents = -1 WHERE id = ?', ['h1'])).rejects.toThrow();
    const store = await createStore({ connection: conn });
    expect((await store.holdings.get('h1'))?.quantity.toDecimalString()).toBe('1.50000000');
    expect(await store.integrity()).toBe('');
    await store.close();
  });
});

describe('plan scenario repository (roadmap Stage 15)', () => {
  it('saves a scenario with its events atomically and reads it back exactly', async () => {
    const store = await fresh();
    const plan = scenario({
      monthlyIncome: usd('5000'),
      spendingBasis: 'manual',
      monthlySpending: usd('3200.50'),
      retirementMonth: '2050-01',
      retirementIncome: usd('1500'),
      events: [
        { id: 'e1', label: 'Car', month: '2028-06', amount: usd('-20000') },
        { id: 'e2', label: 'School fees', month: '2030-09', amount: usd('-1200'), recurrence: 'yearly', endMonth: '2034-09' },
      ],
    });
    await store.planScenarios.save(plan);
    const got = await store.planScenarios.get('plan-a');
    expect(got).toEqual(plan);
    await store.planScenarios.save({ ...plan, name: 'Renamed', events: [plan.events[1]!] });
    const renamed = await store.planScenarios.get('plan-a');
    expect(renamed?.name).toBe('Renamed');
    expect(renamed?.events.map((e) => e.id)).toEqual(['e2']);
    await store.planScenarios.save(scenario({ id: 'plan-b', name: 'Second' }));
    expect((await store.planScenarios.list()).map((s) => s.id)).toEqual(['plan-a', 'plan-b']);
    await store.planScenarios.delete('plan-a');
    expect((await store.planScenarios.list()).map((s) => s.id)).toEqual(['plan-b']);
  });

  it('rejects invalid assumptions before anything is written', async () => {
    const store = await fresh();
    expect(() => scenario({ horizonYears: 0 })).toThrow(InvalidScenarioError);
    expect(() => scenario({ expectedReturnBp: 6000 })).toThrow(/expected return/);
    expect(() => scenario({ spendingBasis: 'manual' })).toThrow(/monthly spending/);
    expect(() => scenario({ events: [{ id: 'x', label: 'Zero', month: '2030-01', amount: usd('0') }] })).toThrow(/zero/);
    expect(() => scenario({ events: [{ id: 'x', label: 'Once', month: '2030-01', amount: usd('1'), endMonth: '2031-01' }] })).toThrow(/once/);
    const bad = { ...scenario(), withdrawalRateBp: 50 };
    await expect(store.planScenarios.save(bad)).rejects.toThrow(/withdrawal/);
    expect(await store.planScenarios.list()).toEqual([]);
  });
});

describe('backup format 4', () => {
  async function populated(): Promise<Store> {
    const store = await fresh();
    await store.transactions.create(createTransaction({ id: 't1', accountId: 'inv', date: '2026-01-01', amount: usd('1000'), kind: 'openingBalance' }));
    await store.holdings.create(createHolding({ id: 'h1', accountId: 'inv', name: 'Fund', quantity: Quantity.fromDecimalString('10'), currency: 'USD', costBasis: usd('900'), assetClass: 'stocks' }));
    await store.holdingPrices.upsert(createHoldingPrice({ holdingId: 'h1', date: '2026-09-01', price: UnitPrice.fromDecimalString('120', 'USD') }));
    await store.planScenarios.save(scenario({ events: [{ id: 'e1', label: 'Car', month: '2028-06', amount: usd('-20000') }] }));
    return store;
  }

  it('round-trips cost basis, asset class and scenarios through export → restore', async () => {
    const source = await populated();
    const backup = await source.backup.export({ created: '2026-09-23T00:00:00.000Z' });
    expect(backup.formatVersion).toBe(BACKUP_FORMAT_VERSION);
    expect(backup.holdings?.[0]).toMatchObject({ costBasis: { minorUnits: '90000', currency: 'USD' }, assetClass: 'stocks' });
    expect(backup.planScenarios?.[0]).toMatchObject({ id: 'plan-a', expectedReturnBp: 600, events: [{ id: 'e1', amount: { minorUnits: '-2000000' } }] });
    const target = await createMemoryStore(); stores.push(target);
    await target.backup.restoreJSON(JSON.stringify(backup));
    const again = await target.backup.export({ created: '2026-09-23T00:00:00.000Z' });
    expect(again).toEqual(backup);
  });

  it('rejects malformed format 4 sections and older formats carrying new fields', async () => {
    const source = await populated();
    const backup = JSON.parse(await source.backup.exportJSON()) as Record<string, unknown>;
    const holdings = backup.holdings as Record<string, unknown>[];
    expect(() => validateBackup({ ...backup, holdings: [{ ...holdings[0]!, assetClass: 'gold' }] })).toThrow(/assetClass/);
    expect(() => validateBackup({ ...backup, holdings: [{ ...holdings[0]!, costBasis: { minorUnits: '-1', currency: 'USD' } }] })).toThrow(/negative/);
    expect(() => validateBackup({ ...backup, formatVersion: 3, planScenarios: undefined, recurringItems: undefined, attachments: undefined, owedItems: undefined })).toThrow(/costBasis or assetClass/);
    expect(() => validateBackup({ ...backup, planScenarios: undefined })).toThrow(/planScenarios array/);
    const scenarios = backup.planScenarios as Record<string, unknown>[];
    expect(() => validateBackup({ ...backup, planScenarios: [{ ...scenarios[0]!, horizonYears: 99 }] })).toThrow(/horizon/);
    expect(() => validateBackup({ ...backup, planScenarios: [scenarios[0]!, scenarios[0]!] })).toThrow(/duplicate plan scenario/);
    expect(() => validateBackup({ ...backup, planScenarios: [{ ...scenarios[0]!, currency: 'EUR', retirementIncome: { minorUnits: '0', currency: 'EUR' }, events: [] }] })).toThrow(/differs from the backup currency/);
  });

  it('a format 3 payload restores with no scenarios and no cost basis', async () => {
    const source = await populated();
    const backup = JSON.parse(await source.backup.exportJSON()) as Record<string, unknown>;
    const v3 = {
      ...backup,
      formatVersion: 3,
      holdings: (backup.holdings as Record<string, unknown>[]).map(({ costBasis: _c, assetClass: _a, ...rest }) => rest),
    };
    delete (v3 as Record<string, unknown>).planScenarios;
    delete (v3 as Record<string, unknown>).recurringItems;
    delete (v3 as Record<string, unknown>).attachments;
    delete (v3 as Record<string, unknown>).owedItems;
    await source.backup.restore(v3);
    expect(await source.planScenarios.list()).toEqual([]);
    expect((await source.holdings.get('h1'))?.costBasis).toBeUndefined();
  });
});
