import { describe, it, expect } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import {
  DuplicateRecordError,
  RecordNotFoundError,
  MoneyOutOfRangeError,
} from '../../store';
import { Money } from '../../domain/money/money';
import { createGoal, createGoalContribution, calculateGoal } from '../../domain/goals';
import type { Goal, GoalContribution } from '../../domain/goals';
import { month } from '../../domain/budget/month';
import { essentialTypesSeed } from './fixtures';

const USD = 'USD';
const usd = (s: string): Money => Money.fromDecimalString(s, USD);

async function freshStore(): Promise<Store> {
  return createMemoryStore();
}

const goalA = (): Goal =>
  createGoal({ id: 'g-ef', name: 'Emergency Fund', target: usd('12000'), targetMonth: '2027-08', accountId: 'acc-savings' });
const goalB = (): Goal =>
  createGoal({ id: 'g-vac', name: 'Vacation', target: usd('3000') });

const contribution = (id: string, goalId: string, amount: string, date = '2026-08-15'): GoalContribution =>
  createGoalContribution({ id, goalId, date, amount: usd(amount) });

describe('goal repositories (production Store)', () => {
  it('goal create / get / list / update / upsert / delete', async () => {
    const s = await freshStore();
    try {
      await s.goals.create(goalA());
      expect((await s.goals.get('g-ef'))?.name).toBe('Emergency Fund');
      expect(String((await s.goals.get('g-ef'))?.targetMonth)).toBe('2027-08');
      expect((await s.goals.get('g-ef'))?.target.equals(usd('12000'))).toBe(true);
      expect((await s.goals.list()).length).toBe(1);

      await s.goals.update(
        createGoal({ id: 'g-ef', name: 'Rainy Day', target: usd('15000') }),
      );
      const updated = await s.goals.get('g-ef');
      expect(updated?.name).toBe('Rainy Day');
      expect(updated?.target.equals(usd('15000'))).toBe(true);
      expect(updated?.targetMonth).toBeUndefined(); // deadline removed

      await s.goals.upsert(createGoal({ id: 'g-ef', name: 'Emergency Fund', target: usd('12000'), targetMonth: '2027-08' }));
      expect((await s.goals.get('g-ef'))?.name).toBe('Emergency Fund');

      await s.goals.delete('g-ef');
      expect(await s.goals.get('g-ef')).toBeUndefined();
    } finally {
      await s.close();
    }
  });

  it('goal create rejects duplicates; update rejects missing targets', async () => {
    const s = await freshStore();
    try {
      await s.goals.create(goalA());
      await expect(s.goals.create(goalA())).rejects.toBeInstanceOf(DuplicateRecordError);
      await expect(
        s.goals.update(createGoal({ id: 'ghost', name: 'G', target: usd('1') })),
      ).rejects.toBeInstanceOf(RecordNotFoundError);
    } finally {
      await s.close();
    }
  });

  it('contribution CRUD, list-by-goal, and parent-goal validation', async () => {
    const s = await freshStore();
    try {
      await s.goals.create(goalA());
      await s.goals.create(goalB());

      await s.goalContributions.create(contribution('c1', 'g-ef', '2000'));
      await s.goalContributions.create(contribution('c2', 'g-ef', '1500', '2026-09-01'));
      await s.goalContributions.create(contribution('c3', 'g-vac', '500'));

      expect((await s.goalContributions.list()).length).toBe(3);
      const mine = await s.goalContributions.list('g-ef');
      expect(mine.length).toBe(2);
      expect(mine.every((c) => c.goalId === 'g-ef')).toBe(true);

      // Exact signed round-trip.
      const neg = contribution('c4', 'g-ef', '-750.25', '2026-10-01');
      await s.goalContributions.create(neg);
      expect((await s.goalContributions.get('c4'))?.amount.minorUnits).toBe(-75025n);

      // Duplicate id and unknown parent are both explicit errors.
      await expect(s.goalContributions.create(contribution('c1', 'g-ef', '1')))
        .rejects.toBeInstanceOf(DuplicateRecordError);
      await expect(s.goalContributions.create(contribution('c9', 'ghost', '1')))
        .rejects.toBeInstanceOf(RecordNotFoundError);

      // Update rewrites the amount; delete removes it.
      await s.goalContributions.update(contribution('c1', 'g-ef', '2500'));
      expect((await s.goalContributions.get('c1'))?.amount.minorUnits).toBe(250000n);
      await s.goalContributions.delete('c4');
      expect(await s.goalContributions.get('c4')).toBeUndefined();
    } finally {
      await s.close();
    }
  });

  it('goal deletion cascades its contributions transactionally — ledger untouched', async () => {
    const s = await freshStore();
    try {
      const seed = essentialTypesSeed();
      for (const a of seed.accounts) await s.accounts.create(a);
      await s.transactions.saveMany(seed.transactions);
      await s.goals.create(goalA());
      await s.goalContributions.create(contribution('c1', 'g-ef', '2000'));
      await s.goalContributions.create(contribution('c2', 'g-ef', '1500', '2026-09-01'));

      await s.goals.delete('g-ef');

      expect((await s.goalContributions.list('g-ef')).length).toBe(0);
      expect(await s.goalContributions.get('c1')).toBeUndefined();
      // The authoritative ledger history is untouched by goal deletion.
      expect((await s.transactions.list()).length).toBe(seed.transactions.length);
      expect((await s.accounts.list()).length).toBe(2);
    } finally {
      await s.close();
    }
  });

  it('rejects out-of-64-bit-range Money at the goal boundary', async () => {
    const s = await freshStore();
    try {
      const big = createGoal({
        id: 'g-big',
        name: 'Too Big',
        target: Money.fromMinorUnits(2n ** 63n), // INT64_MAX + 1
      });
      await expect(s.goals.create(big)).rejects.toBeInstanceOf(MoneyOutOfRangeError);
    } finally {
      await s.close();
    }
  });
});

describe('persistence acceptance: goal → persist → reload → identical calculation', () => {
  it('rebuilds the exact same goal calculation from a fresh store', async () => {
    const asOf = month('2026-08');
    const g = goalA();
    const cs = [
      contribution('c1', 'g-ef', '2000'),
      contribution('c2', 'g-ef', '1500', '2026-09-01'),
      contribution('c3', 'g-ef', '500', '2026-10-01'),
    ];
    const expected = calculateGoal(g, cs, asOf);

    const first = await freshStore();
    await first.goals.create(g);
    for (const c of cs) await first.goalContributions.create(c);
    const backup = await first.backup.exportJSON();
    await first.close();

    // Path A: reopen a fresh store and re-seed from domain objects (write path).
    const second = await freshStore();
    try {
      await second.goals.create(g);
      for (const c of cs) await second.goalContributions.create(c);
      const g2 = (await second.goals.list())[0]!;
      const cs2 = await second.goalContributions.list('g-ef');
      const rebuilt = calculateGoal(g2, cs2, asOf);
      expect(rebuilt.progress.saved.minorUnits).toBe(expected.progress.saved.minorUnits);
      expect(rebuilt.progress.remaining.minorUnits).toBe(expected.progress.remaining.minorUnits);
      expect(rebuilt.progress.completionBps).toBe(expected.progress.completionBps);
      expect(rebuilt.planning.requiredMonthlyContribution?.minorUnits)
        .toBe(expected.planning.requiredMonthlyContribution?.minorUnits);
      expect(rebuilt.planning.monthsRemaining).toBe(expected.planning.monthsRemaining);
    } finally {
      await second.close();
    }

    // Path B: full backup → restore into a new store (round-trip path).
    const third = await freshStore();
    try {
      await third.backup.restoreJSON(backup);
      const g3 = (await third.goals.list())[0]!;
      const cs3 = await third.goalContributions.list('g-ef');
      expect(g3.id).toBe('g-ef');
      expect(g3.target.minorUnits).toBe(1200000n);
      expect(String(g3.targetMonth)).toBe('2027-08');
      expect(cs3.length).toBe(3);
      expect(cs3.map((c) => c.amount.minorUnits)).toEqual([200000n, 150000n, 50000n]);
      const rebuilt = calculateGoal(g3, cs3, asOf);
      expect(rebuilt.progress.saved.minorUnits).toBe(400000n);
      expect(rebuilt.progress.remaining.minorUnits).toBe(800000n);
      expect(rebuilt.planning.requiredMonthlyContribution?.minorUnits).toBe(66667n);
    } finally {
      await third.close();
    }
  });
});

describe('backup with goals', () => {
  it('exports goals + contributions and restores them exactly (replace semantics)', async () => {
    const s = await freshStore();
    try {
      const seed = essentialTypesSeed();
      for (const a of seed.accounts) await s.accounts.create(a);
      await s.transactions.saveMany(seed.transactions);
      await s.goals.create(goalA());
      await s.goalContributions.create(contribution('c1', 'g-ef', '2000'));

      const backup = await s.backup.export();
      expect(backup.goals?.length).toBe(1);
      expect(backup.goalContributions?.length).toBe(1);
      // No derived progress ever appears in a backup.
      const raw = JSON.stringify(backup);
      expect(raw).not.toContain('completionBps');
      expect(raw).not.toContain('requiredMonthly');
      expect(raw).not.toContain('"saved"');

      // Restore (replace) into the same populated store — including a derived-free result.
      await s.backup.restore(backup);
      expect((await s.goals.list()).length).toBe(1);
      expect((await s.goalContributions.list()).length).toBe(1);
      expect((await s.transactions.list()).length).toBe(seed.transactions.length);
    } finally {
      await s.close();
    }
  });

  it('a pre-goals backup (missing goal arrays) still restores — backward compatible', async () => {
    const s = await freshStore();
    try {
      const seed = essentialTypesSeed();
      for (const a of seed.accounts) await s.accounts.create(a);
      await s.transactions.saveMany(seed.transactions);
      const backup = await s.backup.export();
      const legacy = JSON.parse(JSON.stringify(backup)) as Record<string, unknown>;
      delete legacy.goals;
      delete legacy.goalContributions;

      await s.backup.restore(legacy);
      expect((await s.goals.list()).length).toBe(0);
      expect((await s.goalContributions.list()).length).toBe(0);
      expect((await s.transactions.list()).length).toBe(seed.transactions.length);
    } finally {
      await s.close();
    }
  });

  it('malformed goal backup data is rejected without touching live data', async () => {
    const s = await freshStore();
    try {
      await s.goals.create(goalA());
      await s.goalContributions.create(contribution('c1', 'g-ef', '2000'));

      const base = { formatVersion: 1, schemaVersion: 3, currency: 'USD', accounts: [], transactions: [], budgetAssignments: [] };
      // contribution referencing an unknown goal
      await expect(s.backup.restore({
        ...base,
        goals: [{ id: 'g-ef', name: 'EF', target: { minorUnits: '1000', currency: 'USD' } }],
        goalContributions: [{ id: 'c1', goalId: 'ghost', date: '2026-08-01', amount: { minorUnits: '100', currency: 'USD' } }],
      })).rejects.toBeInstanceOf(Error);
      // duplicate goal ids
      await expect(s.backup.restore({
        ...base,
        goals: [
          { id: 'g', name: 'A', target: { minorUnits: '1000', currency: 'USD' } },
          { id: 'g', name: 'B', target: { minorUnits: '1000', currency: 'USD' } },
        ],
      })).rejects.toBeInstanceOf(Error);
      // negative goal target
      await expect(s.backup.restore({
        ...base,
        goals: [{ id: 'g', name: 'A', target: { minorUnits: '-5', currency: 'USD' } }],
      })).rejects.toBeInstanceOf(Error);
      // invalid target month
      await expect(s.backup.restore({
        ...base,
        goals: [{ id: 'g', name: 'A', target: { minorUnits: '5', currency: 'USD' }, targetMonth: '2026-13' }],
      })).rejects.toBeInstanceOf(Error);
      // non-array goals section
      await expect(s.backup.restore({ ...base, goals: 'nope' })).rejects.toBeInstanceOf(Error);

      // Live data is intact after every rejected restore.
      expect((await s.goals.list()).length).toBe(1);
      expect((await s.goalContributions.list()).length).toBe(1);
    } finally {
      await s.close();
    }
  });
});
