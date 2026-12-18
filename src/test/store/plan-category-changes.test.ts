import { afterEach, describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT_VERSION,
  BackupError,
  createMemoryStore,
  validateBackup,
  type Store,
} from '../../store';
import { openNodeConnection } from '../../persistence/node/open-node';
import { MIGRATIONS, runMigrations } from '../../persistence/migrations';
import { createStore } from '../../store/store';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { Money } from '../../domain/money/money';
import { createPlanScenario, defaultScenarioInput } from '../../domain/planning';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let stores: Store[] = [];
afterEach(async () => { await Promise.all(stores.map((s) => s.close().catch(() => undefined))); stores = []; });

async function fresh(): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
  await store.categories.create(createCategory({ id: 'fun', name: 'Leisure' }));
  return store;
}

const plan = (id = 'plan-a', changes = [{ categoryId: 'food', change: usd('-200') }, { categoryId: 'fun', change: usd('35.5') }]) =>
  createPlanScenario({ ...defaultScenarioInput(id, 'USD'), categoryChanges: changes });

describe('plan category changes: repository', () => {
  it('saves, reads back, replaces and cascades category changes exactly', async () => {
    const store = await fresh();
    const saved = plan();
    await store.planScenarios.save(saved);
    expect((await store.planScenarios.get('plan-a'))?.categoryChanges.map((c) => [c.categoryId, c.change.toDecimalString()])).toEqual([
      ['food', '-200.00'],
      ['fun', '35.50'],
    ]);
    expect((await store.planScenarios.list())[0]).toEqual(saved);

    // Saving again replaces the rows, it does not add to them.
    await store.planScenarios.save({ ...saved, categoryChanges: [saved.categoryChanges[1]!] });
    expect((await store.planScenarios.get('plan-a'))?.categoryChanges.map((c) => c.categoryId)).toEqual(['fun']);
    await store.planScenarios.save({ ...saved, categoryChanges: [] });
    expect((await store.planScenarios.get('plan-a'))?.categoryChanges).toEqual([]);

    await store.planScenarios.save(saved);
    await store.planScenarios.delete('plan-a');
    expect(await store.planScenarios.list()).toEqual([]);
  });

  it('refuses invalid changes before writing, and the database refuses zero or an unknown category', async () => {
    const store = await fresh();
    await store.planScenarios.save(plan());
    const bad = { ...plan(), categoryChanges: [{ categoryId: 'food', change: usd('0') }] };
    await expect(store.planScenarios.save(bad)).rejects.toThrow(/zero/);
    await expect(store.planScenarios.save({ ...plan(), categoryChanges: [{ categoryId: 'nope', change: usd('5') }] })).rejects.toThrow();
    // The earlier scenario is untouched by the failed saves.
    expect((await store.planScenarios.get('plan-a'))?.categoryChanges).toHaveLength(2);
  });

  it('keeps a category that a plan changes from being deleted', async () => {
    const conn = await openNodeConnection();
    const store = await createStore({ connection: conn });
    stores.push(store);
    await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
    await store.planScenarios.save(plan('plan-a', [{ categoryId: 'food', change: usd('-1') }]));
    await expect(conn.run("DELETE FROM categories WHERE id = 'food'")).rejects.toThrow();
  });
});

describe('schema v9', () => {
  it('has a migration for version 9 that only adds (a table and nullable or defaulted columns)', () => {
    const migration = MIGRATIONS.find((m) => m.version === 9);
    expect(migration?.version).toBe(9);
    const up = migration?.up ?? '';
    expect(up).not.toMatch(/DROP|UPDATE |DELETE FROM|RENAME/i);
    expect(up.match(/ALTER TABLE/g)).toHaveLength(4);
    expect(up.match(/ADD COLUMN/g)).toHaveLength(4);
  });

  it('upgrades a v8 database with plans intact and no category changes', async () => {
    const conn = await openNodeConnection();
    await conn.exec('PRAGMA foreign_keys = ON');
    for (const migration of MIGRATIONS.filter((m) => m.version <= 8)) await conn.exec(migration.up);
    await conn.setUserVersion(8);
    await conn.run('INSERT INTO accounts (id, name, type, currency, archived) VALUES (?, ?, ?, ?, ?)', ['chk', 'Checking', 'checking', 'USD', 0]);
    const seeded = createPlanScenario(defaultScenarioInput('plan-old', 'USD', 'Old plan'));
    await conn.run(
      `INSERT INTO plan_scenarios (id, name, currency, horizon_years, expected_return_bp, return_band_bp, cash_return_bp, inflation_bp, income_growth_bp,
        monthly_income_cents, spending_basis, monthly_spending_cents, invest_surplus_bp, fund_goals, pay_debt_first, retirement_month, retirement_income_cents, withdrawal_rate_bp, sort_order)
       VALUES (?, ?, 'USD', 30, 600, 200, 150, 250, 300, NULL, 'trailing', NULL, 7000, 1, 1, NULL, 0, 400, 0)`,
      [seeded.id, seeded.name],
    );
    await conn.run("INSERT INTO plan_events (id, scenario_id, label, month, amount_cents, currency, recurrence, end_month) VALUES ('e1', 'plan-old', 'Car', '2028-06', -2000000, 'USD', 'once', NULL)");
    expect(await runMigrations(conn)).toBe(12);
    expect(await conn.all('SELECT * FROM plan_category_changes')).toEqual([]);
    const store = await createStore({ connection: conn });
    stores.push(store);
    const migrated = await store.planScenarios.get('plan-old');
    expect(migrated?.name).toBe('Old plan');
    expect(migrated?.events.map((e) => e.label)).toEqual(['Car']);
    expect(migrated?.categoryChanges).toEqual([]);
    expect(await store.integrity()).toBe('');
    expect(await conn.all('PRAGMA foreign_key_check')).toEqual([]);
  });
});

describe('backup format 5: plan category changes', () => {
  type Json = Record<string, unknown> & { planScenarios: Record<string, unknown>[]; categories: { id: string }[] };
  const exported = async (store: Store): Promise<Json> =>
    JSON.parse(JSON.stringify(await store.backup.export({ created: '2026-10-01T00:00:00.000Z' }), (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))) as Json;

  it('round-trips category changes exactly (format 5 added them; the current format is 7)', async () => {
    expect(BACKUP_FORMAT_VERSION).toBe(8);
    const source = await fresh();
    await source.planScenarios.save(plan());
    const backup = await exported(source);
    expect(backup.formatVersion).toBe(8);
    expect(backup.planScenarios[0]!.categoryChanges).toEqual([
      { categoryId: 'food', change: { minorUnits: '-20000', currency: 'USD' } },
      { categoryId: 'fun', change: { minorUnits: '3550', currency: 'USD' } },
    ]);
    const target = await createMemoryStore();
    stores.push(target);
    await target.backup.restore(backup);
    expect(await target.planScenarios.list()).toEqual(await source.planScenarios.list());
    // Restoring again over existing changes replaces them (categories are replaced too).
    await target.backup.restore(backup);
    expect(await target.planScenarios.list()).toEqual(await source.planScenarios.list());
    expect(await target.integrity()).toBe('');
  });

  it('restores a format 4 backup with empty changes', async () => {
    const source = await fresh();
    await source.planScenarios.save(plan('plan-a', []));
    const backup = await exported(source);
    backup.formatVersion = 4;
    delete backup.recurringItems; // introduced in format 6
    delete backup.attachments; // introduced in format 7
    delete backup.owedItems; // introduced in format 8
    for (const scenario of backup.planScenarios) delete scenario.categoryChanges;
    expect(() => validateBackup(backup)).not.toThrow();
    const target = await createMemoryStore();
    stores.push(target);
    await target.backup.restore(backup);
    const restored = await target.planScenarios.list();
    expect(restored.map((s) => s.id)).toEqual(['plan-a']);
    expect(restored[0]!.categoryChanges).toEqual([]);
  });

  it('requires categoryChanges in format 5 and forbids them in format 4', async () => {
    const source = await fresh();
    await source.planScenarios.save(plan());
    const missing = await exported(source);
    delete missing.planScenarios[0]!.categoryChanges;
    expect(() => validateBackup(missing)).toThrow(/categoryChanges array/);
    const early = await exported(source);
    early.formatVersion = 4;
    delete early.recurringItems; // introduced in format 6
    delete early.attachments; // introduced in format 7
    delete early.owedItems; // introduced in format 8
    expect(() => validateBackup(early)).toThrow(/format 5/);
  });

  const bad: [string, (b: Json) => void, RegExp][] = [
    ['an unknown category', (b) => { (b.planScenarios[0]!.categoryChanges as { categoryId: string }[])[0]!.categoryId = 'ghost'; }, /category 'ghost', which is not in the backup/],
    ['a zero change', (b) => { (b.planScenarios[0]!.categoryChanges as { change: { minorUnits: string } }[])[0]!.change.minorUnits = '0'; }, /zero/],
    ['a duplicate category', (b) => { (b.planScenarios[0]!.categoryChanges as { categoryId: string }[])[1]!.categoryId = 'food'; }, /duplicate category change/],
    ['another currency', (b) => { (b.planScenarios[0]!.categoryChanges as { change: { currency: string } }[])[0]!.change.currency = 'EUR'; }, /EUR/],
  ];
  it.each(bad)('rejects %s and writes nothing', async (_name, mutate, message) => {
    const source = await fresh();
    await source.planScenarios.save(plan());
    const backup = await exported(source);
    mutate(backup);
    expect(() => validateBackup(backup)).toThrow(BackupError);
    expect(() => validateBackup(backup)).toThrow(message);

    const target = await fresh();
    await target.planScenarios.save(plan('plan-existing', [{ categoryId: 'food', change: usd('-7') }]));
    const before = await target.planScenarios.list();
    await expect(target.backup.restore(backup)).rejects.toThrow(message);
    expect(await target.planScenarios.list()).toEqual(before);
    expect((await target.categories.list()).map((c) => c.id)).toEqual(['food', 'fun']);
  });
});

describe('CPF Ordinary Account: repository, schema v9 and backup format 5', () => {
  const cpfPlan = (id = 'plan-cpf') => createPlanScenario({
    ...defaultScenarioInput(id, 'USD'),
    cpf: { startBalance: usd('45000.50'), monthlyContribution: usd('1480'), interestBp: 250 },
    events: [
      { id: 'e-hdb', label: 'HDB downpayment', month: '2030-01', amount: usd('-60000'), payFromCpfFirst: true },
      { id: 'e-bonus', label: 'Bonus', month: '2030-03', amount: usd('5000') },
    ],
  });
  type Json = Record<string, unknown> & { planScenarios: { cpf?: Record<string, unknown>; events: Record<string, unknown>[] }[] };
  const exported = async (store: Store): Promise<Json> =>
    JSON.parse(JSON.stringify(await store.backup.export({ created: '2026-10-01T00:00:00.000Z' }), (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))) as Json;

  it('saves and reads CPF and event flags exactly, and clears them', async () => {
    const store = await fresh();
    const saved = cpfPlan();
    await store.planScenarios.save(saved);
    expect(await store.planScenarios.get('plan-cpf')).toEqual(saved);
    expect((await store.planScenarios.list())[0]!.cpf?.interestBp).toBe(250);
    const { cpf: _cpf, ...without } = saved;
    await store.planScenarios.save({ ...without, events: saved.events.map((e) => ({ ...e, payFromCpfFirst: false })) });
    const cleared = await store.planScenarios.get('plan-cpf');
    expect(cleared?.cpf).toBeUndefined();
    expect(cleared?.events.every((e) => !e.payFromCpfFirst)).toBe(true);
  });

  it('refuses a half-set CPF row on read', async () => {
    const conn = await openNodeConnection();
    const store = await createStore({ connection: conn });
    stores.push(store);
    await store.planScenarios.save(cpfPlan());
    await conn.run('UPDATE plan_scenarios SET cpf_interest_bp = NULL');
    await expect(store.planScenarios.get('plan-cpf')).rejects.toThrow(/CPF/);
    await expect(conn.run('UPDATE plan_scenarios SET cpf_interest_bp = 1001')).rejects.toThrow();
    await expect(conn.run('UPDATE plan_scenarios SET cpf_start_cents = -1')).rejects.toThrow();
    await expect(conn.run('UPDATE plan_events SET pay_from_cpf_first = 2')).rejects.toThrow();
  });

  it('upgrades v8 scenarios and events with no CPF and the flag false', async () => {
    const conn = await openNodeConnection();
    for (const migration of MIGRATIONS.filter((m) => m.version <= 8)) await conn.exec(migration.up);
    await conn.setUserVersion(8);
    await conn.run(
      `INSERT INTO plan_scenarios (id, name, currency, horizon_years, expected_return_bp, return_band_bp, cash_return_bp, inflation_bp, income_growth_bp,
        monthly_income_cents, spending_basis, monthly_spending_cents, invest_surplus_bp, fund_goals, pay_debt_first, retirement_month, retirement_income_cents, withdrawal_rate_bp, sort_order)
       VALUES ('old', 'Old', 'USD', 30, 600, 200, 150, 250, 300, NULL, 'trailing', NULL, 7000, 1, 1, NULL, 0, 400, 0)`,
    );
    await conn.run("INSERT INTO plan_events (id, scenario_id, label, month, amount_cents, currency, recurrence, end_month) VALUES ('e1', 'old', 'Car', '2028-06', -2000000, 'USD', 'once', NULL)");
    expect(await runMigrations(conn)).toBe(12);
    const row = await conn.get('SELECT cpf_start_cents, cpf_contribution_cents, cpf_interest_bp FROM plan_scenarios WHERE id = ?', ['old']);
    expect([row?.cpf_start_cents, row?.cpf_contribution_cents, row?.cpf_interest_bp]).toEqual([null, null, null]);
    const store = await createStore({ connection: conn });
    stores.push(store);
    const migrated = await store.planScenarios.get('old');
    expect(migrated?.cpf).toBeUndefined();
    expect(migrated?.events.map((e) => [e.label, e.payFromCpfFirst])).toEqual([['Car', false]]);
  });

  it('round-trips CPF in a format 5 backup', async () => {
    const source = await fresh();
    await source.planScenarios.save(cpfPlan());
    const backup = await exported(source);
    expect(backup.planScenarios[0]!.cpf).toEqual({
      startBalance: { minorUnits: '4500050', currency: 'USD' },
      monthlyContribution: { minorUnits: '148000', currency: 'USD' },
      interestBp: 250,
    });
    expect(backup.planScenarios[0]!.events.map((e) => e.payFromCpfFirst)).toEqual([true, false]);
    const target = await createMemoryStore();
    stores.push(target);
    await target.backup.restore(backup);
    expect(await target.planScenarios.list()).toEqual(await source.planScenarios.list());
  });

  it('restores a format 4 backup with no CPF and the flag false, and rejects CPF fields in it', async () => {
    const source = await fresh();
    await source.planScenarios.save(createPlanScenario({
      ...defaultScenarioInput('plan-a', 'USD'),
      events: [{ id: 'e1', label: 'Car', month: '2030-01', amount: usd('-100') }],
    }));
    const backup = await exported(source);
    backup.formatVersion = 4;
    delete backup.recurringItems; // introduced in format 6
    delete backup.attachments; // introduced in format 7
    delete backup.owedItems; // introduced in format 8
    for (const s of backup.planScenarios) { delete (s as Record<string, unknown>).categoryChanges; for (const e of s.events) delete e.payFromCpfFirst; }
    const target = await createMemoryStore();
    stores.push(target);
    await target.backup.restore(backup);
    const restored = (await target.planScenarios.list())[0]!;
    expect(restored.cpf).toBeUndefined();
    expect(restored.events[0]!.payFromCpfFirst).toBe(false);

    backup.planScenarios[0]!.events[0]!.payFromCpfFirst = true;
    expect(() => validateBackup(backup)).toThrow(/payFromCpfFirst in format 4/);
    delete backup.planScenarios[0]!.events[0]!.payFromCpfFirst;
    backup.planScenarios[0]!.cpf = { startBalance: { minorUnits: '1', currency: 'USD' }, monthlyContribution: { minorUnits: '1', currency: 'USD' }, interestBp: 250 };
    expect(() => validateBackup(backup)).toThrow(/cpf in format 4/);
  });

  const bad: [string, (b: Json) => void, RegExp][] = [
    ['a negative CPF balance', (b) => { (b.planScenarios[0]!.cpf!.startBalance as { minorUnits: string }).minorUnits = '-1'; }, /CPF balance/],
    ['CPF interest out of range', (b) => { b.planScenarios[0]!.cpf!.interestBp = 5000; }, /CPF interest/],
    ['CPF in another currency', (b) => { (b.planScenarios[0]!.cpf!.monthlyContribution as { currency: string }).currency = 'EUR'; }, /EUR/],
    ['a missing event flag', (b) => { delete b.planScenarios[0]!.events[0]!.payFromCpfFirst; }, /payFromCpfFirst must be true or false/],
    ['pay-from-CPF on a money-in event', (b) => { b.planScenarios[0]!.events[1]!.payFromCpfFirst = true; }, /money out/],
  ];
  it.each(bad)('rejects %s and writes nothing', async (_name, mutate, message) => {
    const source = await fresh();
    await source.planScenarios.save(cpfPlan());
    const backup = await exported(source);
    mutate(backup);
    expect(() => validateBackup(backup)).toThrow(BackupError);
    expect(() => validateBackup(backup)).toThrow(message);
    const target = await fresh();
    await target.planScenarios.save(cpfPlan('plan-existing'));
    const before = await target.planScenarios.list();
    await expect(target.backup.restore(backup)).rejects.toThrow(message);
    expect(await target.planScenarios.list()).toEqual(before);
  });
});
