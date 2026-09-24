/**
 * The Plan page data hook (roadmap Stage 15).
 *
 * One `loadPlan` per (scenario selection, data revision), guarded by a request
 * identity so a slow response can never render under a newer selection. The
 * selected scenario lives in `?scenario=` so a plan is addressable. Writes go
 * through the plan commands and then re-read the Store (the app's single
 * reload-after-write pattern).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { Month } from '../../domain/budget/month';
import type { PlanScenario } from '../../domain/planning';
import type { Store } from '../../store';
import { currentGoalsMonth } from '../goals/useGoals';
import { useDataRevision } from '../store/data-revision';
import { createScenario, deleteScenario, saveScenario } from './commands';
import { loadPlan, type PlanModel } from './query';

export interface PlanData {
  readonly model: PlanModel | null;
  readonly loading: boolean;
  readonly error: Error | null;
  readonly asOfMonth: Month;
  readonly select: (id: string) => void;
  readonly save: (scenario: PlanScenario) => Promise<void>;
  readonly create: (name: string, from?: PlanScenario) => Promise<void>;
  readonly remove: (id: string) => Promise<void>;
  readonly retry: () => void;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

export function usePlan(store: Store, asOfMonth: Month = currentGoalsMonth()): PlanData {
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get('scenario');
  const [model, setModel] = useState<PlanModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requestId = useRef(0);
  const revision = useDataRevision();

  const load = useCallback(async (id: string | null): Promise<void> => {
    const current = requestId.current + 1;
    requestId.current = current;
    setLoading(true);
    setError(null);
    try {
      const next = await loadPlan(store, asOfMonth, id);
      if (current !== requestId.current) return;
      setModel(next);
    } catch (caught) {
      if (current !== requestId.current) return;
      setError(asError(caught));
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [store, asOfMonth]);

  useEffect(() => { void load(selectedId); }, [load, selectedId, revision, attempt]);

  const select = useCallback((id: string): void => {
    const sp = new URLSearchParams(searchParams.toString());
    sp.set('scenario', id);
    setSearchParams(sp, { replace: true });
  }, [searchParams, setSearchParams]);

  return {
    model,
    loading,
    error,
    asOfMonth,
    select,
    save: async (scenario) => {
      await saveScenario(store, scenario);
      await load(scenario.id);
      if (selectedId !== scenario.id) select(scenario.id);
    },
    create: async (name, from) => {
      const created = await createScenario(store, model?.baseline.currency ?? 'USD', name, from);
      select(created.id);
      await load(created.id);
    },
    remove: async (id) => {
      await deleteScenario(store, id);
      const sp = new URLSearchParams(searchParams.toString());
      sp.delete('scenario');
      setSearchParams(sp, { replace: true });
      await load(null);
    },
    retry: () => setAttempt((n) => n + 1),
  };
}
