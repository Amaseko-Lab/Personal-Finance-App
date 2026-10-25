import { useCallback, useEffect, useRef, useState } from 'react';
import { month, nextMonth, previousMonth, type Month } from '../../domain/budget/month';
import type { CreateGoalContributionInput, CreateGoalInput } from '../../domain/goals';
import type { Store } from '../../store';
import { useDataRevision } from '../store/data-revision';
import { deleteContribution, deleteGoal, saveContribution, saveGoal } from './commands';
import { loadGoals, type GoalsModel } from './query';
import type { OverviewData } from '../overview/OverviewProvider';

export function currentGoalsMonth(now: Date = new Date()): Month {
  return month(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
}

export interface GoalsData {
  readonly model: GoalsModel | null;
  readonly loading: boolean;
  readonly error: Error | null;
  readonly selected: Month;
  readonly writeError: string | null;
  readonly gotoPreviousMonth: () => void;
  readonly gotoNextMonth: () => void;
  readonly gotoMonth: (value: Month) => void;
  readonly saveGoal: (input: CreateGoalInput) => Promise<boolean>;
  readonly deleteGoal: (id: string) => Promise<boolean>;
  readonly saveContribution: (input: CreateGoalContributionInput) => Promise<boolean>;
  readonly deleteContribution: (id: string) => Promise<boolean>;
  readonly reload: () => Promise<void>;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error('Unknown goals error');
}

export function useGoals(store: Store, initialMonth?: Month, sharedMonth?: Pick<OverviewData, 'selected' | 'gotoMonth'> | null): GoalsData {
  // The app's Overview provider owns the month; isolated consumers retain a local default.
  const [localMonth, setLocalMonth] = useState<Month>(initialMonth ?? currentGoalsMonth());
  const selected = sharedMonth?.selected ?? localMonth;
  const setSelected = sharedMonth?.gotoMonth ?? setLocalMonth;
  const [model, setModel] = useState<GoalsModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const requestId = useRef(0);
  // A restore replaces the live database; this hook re-reads when it bumps.
  const revision = useDataRevision();

  const load = useCallback(
    async (target: Month): Promise<void> => {
      const currentRequest = requestId.current + 1;
      requestId.current = currentRequest;
      setLoading(true);
      setError(null);
      setModel(null);
      try {
        const next = await loadGoals(store, target);
        if (currentRequest !== requestId.current) return;
        setModel(next);
      } catch (caught) {
        if (currentRequest !== requestId.current) return;
        setError(asError(caught));
      } finally {
        if (currentRequest === requestId.current) setLoading(false);
      }
    },
    [store],
  );

  useEffect(() => {
    void load(selected);
  }, [load, selected, revision]);

  const reload = useCallback(async (): Promise<void> => {
    await load(selected);
  }, [load, selected]);

  const runWrite = useCallback(
    async (action: () => Promise<void>): Promise<boolean> => {
      setWriteError(null);
      try {
        await action();
        await load(selected);
        return true;
      } catch (caught) {
        setWriteError(asError(caught).message);
        return false;
      }
    },
    [load, selected],
  );

  const saveGoalMutation = useCallback(
    async (input: CreateGoalInput): Promise<boolean> => runWrite(() => saveGoal(store, input).then(() => undefined)),
    [runWrite, store],
  );
  const deleteGoalMutation = useCallback(
    async (id: string): Promise<boolean> => runWrite(() => deleteGoal(store, id)),
    [runWrite, store],
  );
  const saveContributionMutation = useCallback(
    async (input: CreateGoalContributionInput): Promise<boolean> =>
      runWrite(() => saveContribution(store, input).then(() => undefined)),
    [runWrite, store],
  );
  const deleteContributionMutation = useCallback(
    async (id: string): Promise<boolean> => runWrite(() => deleteContribution(store, id)),
    [runWrite, store],
  );

  return {
    model,
    loading,
    error,
    selected,
    writeError,
    gotoPreviousMonth: () => setSelected(previousMonth(selected)),
    gotoNextMonth: () => setSelected(nextMonth(selected)),
    gotoMonth: (value) => setSelected(value),
    saveGoal: saveGoalMutation,
    deleteGoal: deleteGoalMutation,
    saveContribution: saveContributionMutation,
    deleteContribution: deleteContributionMutation,
    reload,
  };
}
