import { afterEach, describe, expect, it } from 'vitest';
import { deleteContribution, deleteGoal, saveContribution, saveGoal } from '../../app/goals/commands';
import { createGoal, createGoalContribution } from '../../domain/goals';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';

const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');

let store: Store | undefined;

afterEach(async () => {
  await store?.close();
  store = undefined;
});

describe('goals application commands', () => {
  it('creates and updates goals through the Store contract', async () => {
    store = await createMemoryStore();
    const input = createGoal({ id: 'goal-1', name: 'Emergency reserve', target: usd('1000') });

    await saveGoal(store, input);
    expect(await store.goals.get('goal-1')).toMatchObject({ name: 'Emergency reserve' });

    await saveGoal(store, { ...input, name: 'Emergency fund', target: usd('1200') });
    expect((await store.goals.get('goal-1'))?.name).toBe('Emergency fund');
    expect((await store.goals.get('goal-1'))?.target.minorUnits).toBe(120000n);
  });

  it('preserves signed contributions and deletes only the requested records', async () => {
    store = await createMemoryStore();
    await saveGoal(store, createGoal({ id: 'goal-1', name: 'Reserve', target: usd('1000') }));
    await saveGoal(store, createGoal({ id: 'goal-2', name: 'Travel', target: usd('500') }));
    await saveContribution(
      store,
      createGoalContribution({ id: 'contribution-1', goalId: 'goal-1', date: '2026-08-01', amount: usd('300') }),
    );
    await saveContribution(
      store,
      createGoalContribution({ id: 'contribution-2', goalId: 'goal-1', date: '2026-08-02', amount: usd('-50') }),
    );
    await saveContribution(
      store,
      createGoalContribution({ id: 'contribution-3', goalId: 'goal-2', date: '2026-08-03', amount: usd('100') }),
    );

    expect((await store.goalContributions.list()).map((item) => item.amount.minorUnits)).toEqual([30000n, -5000n, 10000n]);
    await deleteContribution(store, 'contribution-2');
    expect(await store.goalContributions.get('contribution-2')).toBeUndefined();
    expect(await store.goalContributions.get('contribution-1')).toBeDefined();
    await deleteGoal(store, 'goal-1');
    expect(await store.goals.get('goal-1')).toBeUndefined();
    expect(await store.goalContributions.get('contribution-1')).toBeUndefined();
    expect(await store.goals.get('goal-2')).toBeDefined();
  });

  it('rejects a contribution whose currency does not match its goal', async () => {
    store = await createMemoryStore();
    await saveGoal(store, createGoal({ id: 'goal-1', name: 'Reserve', target: usd('1000') }));

    await expect(
      saveContribution(
        store,
        createGoalContribution({
          id: 'contribution-1',
          goalId: 'goal-1',
          date: '2026-08-01',
          amount: Money.fromDecimalString('10', 'EUR'),
        }),
      ),
    ).rejects.toThrow(/currency/i);
    expect(await store.goalContributions.get('contribution-1')).toBeUndefined();
  });

  it('rejects changing a goal currency when existing contributions cannot follow it', async () => {
    store = await createMemoryStore();
    await saveGoal(store, createGoal({ id: 'goal-1', name: 'Reserve', target: usd('1000') }));
    await saveContribution(
      store,
      createGoalContribution({ id: 'contribution-1', goalId: 'goal-1', date: '2026-08-01', amount: usd('10') }),
    );

    await expect(
      saveGoal(store, {
        id: 'goal-1',
        name: 'Reserve',
        target: Money.fromDecimalString('1000', 'EUR'),
      }),
    ).rejects.toThrow(/currency/i);
    expect((await store.goals.get('goal-1'))?.target.currency).toBe('USD');
  });
});
