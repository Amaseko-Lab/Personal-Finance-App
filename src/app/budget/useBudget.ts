/**
 * The Budget page data hook.
 *
 * Owns the *only* mutable application state for this screen: the currently
 * selected month plus the category open for drill-through. The authoritative
 * monthly rows are always composed by `loadBudgetMonth` over Store facts and
 * the pure `Budget` engine — React never derives a budget amount. After any
 * mutation the single `reload` path re-reads the Store, so what is rendered is
 * what is persisted.
 */

import { useCallback, useEffect, useState } from 'react';
import { month, previousMonth, nextMonth, type Month } from '../../domain/budget/month';
import type { Store } from '../../store';
import { useDataRevision } from '../store/data-revision';
import { loadBudgetMonth, type BudgetMonthModel } from './query';
import { saveAssignment, resetAssignment } from './commands';
import { Money } from '../../domain/money/money';
import type { RolloverPolicy } from '../../domain/budget/rollover-policy';

/** The caller's local wall-clock `YYYY-MM`, only to choose the initial view; never used in equations. */
export function currentMonthKey(now: Date = new Date()): Month {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return month(`${y}-${m}`);
}

export interface BudgetData {
  readonly model: BudgetMonthModel | null;
  readonly loading: boolean;
  readonly error: Error | null;
  /** The currently selected budget month (timezone-free `YYYY-MM`). */
  readonly selected: Month;
  /** A per-row write error keyed by category id; `null` when the last write succeeded. */
  readonly writeError: { readonly categoryId: string; readonly message: string } | null;
  readonly drillCategoryId: string | null;
  readonly gotoPreviousMonth: () => void;
  readonly gotoNextMonth: () => void;
  readonly gotoMonth: (target: Month) => void;
  readonly setAssignment: (
    categoryId: string,
    assigned: Money,
    rollover: RolloverPolicy,
  ) => Promise<boolean>;
  readonly clearAssignment: (categoryId: string) => Promise<boolean>;
  readonly openDrill: (categoryId: string) => void;
  readonly closeDrill: () => void;
  readonly reload: () => Promise<void>;
}

export function useBudget(store: Store, initialMonth?: Month): BudgetData {
  const [selected, setSelected] = useState<Month>(initialMonth ?? currentMonthKey());
  const [model, setModel] = useState<BudgetMonthModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [writeError, setWriteError] = useState<{ categoryId: string; message: string } | null>(null);
  const [drillCategoryId, setDrillCategoryId] = useState<string | null>(null);
  // A restore replaces the live database; this hook re-reads when it bumps.
  const revision = useDataRevision();

  const reload = useCallback(async () => {
    try {
      const next = await loadBudgetMonth(store, selected);
      setModel(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, [store, selected]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setWriteError(null);
    void (async () => {
      try {
        const next = await loadBudgetMonth(store, selected);
        if (cancelled) return;
        setModel(next);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store, selected, revision]);

  const setAssignment = useCallback(
    async (categoryId: string, assigned: Money, rollover: RolloverPolicy): Promise<boolean> => {
      try {
        await saveAssignment(store, { categoryId, month: selected, assigned, rollover });
        setWriteError(null);
        await reload();
        return true;
      } catch (err) {
        setWriteError({
          categoryId,
          message: err instanceof Error ? err.message : String(err),
        });
        return false;
      }
    },
    [store, selected, reload],
  );

  const clearAssignment = useCallback(
    async (categoryId: string): Promise<boolean> => {
      try {
        await resetAssignment(store, categoryId, selected);
        setWriteError(null);
        await reload();
        return true;
      } catch (err) {
        setWriteError({
          categoryId,
          message: err instanceof Error ? err.message : String(err),
        });
        return false;
      }
    },
    [store, selected, reload],
  );

  const gotoPreviousMonth = useCallback(() => {
    setSelected((current) => previousMonth(current));
  }, []);
  const gotoNextMonth = useCallback(() => {
    setSelected((current) => nextMonth(current));
  }, []);
  const gotoMonth = useCallback((target: Month) => {
    setSelected(target);
  }, []);

  const openDrill = useCallback((categoryId: string) => setDrillCategoryId(categoryId), []);
  const closeDrill = useCallback(() => setDrillCategoryId(null), []);

  return {
    model,
    loading,
    error,
    selected,
    writeError,
    drillCategoryId,
    gotoPreviousMonth,
    gotoNextMonth,
    gotoMonth,
    setAssignment,
    clearAssignment,
    openDrill,
    closeDrill,
    reload,
  };
}