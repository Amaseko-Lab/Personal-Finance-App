/**
 * The Budget page data hook.
 *
 * Uses the app's shared selected month (or a local month in isolation) and owns
 * the category open for drill-through. The authoritative
 * monthly rows are always composed by `loadBudgetMonth` over Store facts and
 * the pure `Budget` engine — React never derives a budget amount. After any
 * mutation the single `reload` path re-reads the Store, so what is rendered is
 * what is persisted.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { month, previousMonth, nextMonth, type Month } from '../../domain/budget/month';
import type { Store } from '../../store';
import { useDataRevision } from '../store/data-revision';
import { loadBudgetMonth, type BudgetMonthModel } from './query';
import { saveAssignment, resetAssignment, coverAmount, coverFromReady, copyAssignments } from './commands';
import { Money } from '../../domain/money/money';
import type { RolloverPolicy } from '../../domain/budget/rollover-policy';
import type { OverviewData } from '../overview/OverviewProvider';

/** The caller's local wall-clock `YYYY-MM`, only to choose the initial view; never used in equations. */
export function currentMonthKey(now: Date = new Date()): Month {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return month(`${y}-${m}`);
}

export interface BudgetUndo {
  readonly undo: () => Promise<void>;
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
  /** Raises an overspent category from Ready to assign; null when nothing was covered. */
  readonly coverOverspend: (categoryId: string) => Promise<BudgetUndo & { readonly assigned: Money } | null>;
  /** Copies last month's amounts into categories with none this month; null when nothing was copied. */
  readonly copyPreviousMonth: () => Promise<BudgetUndo & { readonly count: number } | null>;
  readonly openDrill: (categoryId: string) => void;
  readonly closeDrill: () => void;
  readonly reload: () => Promise<void>;
}

export function useBudget(store: Store, initialMonth?: Month, sharedMonth?: Pick<OverviewData, 'selected' | 'gotoMonth'> | null): BudgetData {
  // The app's Overview provider owns the month; isolated consumers retain a local default.
  const [localMonth, setLocalMonth] = useState<Month>(initialMonth ?? currentMonthKey());
  const selected = sharedMonth?.selected ?? localMonth;
  const setSelected = sharedMonth?.gotoMonth ?? setLocalMonth;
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

  // One cover or copy at a time: a second press before the reload would work
  // from the stale row and raise the assignment twice.
  const busy = useRef(false);
  const exclusive = useCallback(async <T,>(categoryId: string, run: () => Promise<T>): Promise<T | null> => {
    if (busy.current) return null;
    busy.current = true;
    try {
      const result = await run();
      setWriteError(null);
      return result;
    } catch (err) {
      setWriteError({ categoryId, message: err instanceof Error ? err.message : String(err) });
      return null;
    } finally {
      await reload();
      busy.current = false;
    }
  }, [reload]);

  const undoThenReload = useCallback((undo: () => Promise<void>) => async () => {
    await undo();
    await reload();
  }, [reload]);

  const coverOverspend = useCallback(async (categoryId: string) => {
    const row = model?.month === selected ? model.rows.find((r) => r.categoryId === categoryId) : undefined;
    if (model === null || row === undefined || !row.isOverspent) return null;
    const amount = coverAmount(row.overspent, model.readyToAssign);
    if (amount.isZero()) return null;
    return exclusive(categoryId, async () => {
      const { saved, undo } = await coverFromReady(store, {
        categoryId, month: selected, assigned: row.assigned, rollover: row.rollover, amount, previous: row.assignment,
      });
      return { assigned: saved.assigned, undo: undoThenReload(undo) };
    });
  }, [model, selected, store, exclusive, undoThenReload]);

  const copyPreviousMonth = useCallback(async () => {
    if (model?.month !== selected || model.copyable.length === 0) return null;
    const copyable = model.copyable;
    return exclusive(copyable[0]!.categoryId, async () => {
      const undo = await copyAssignments(store, copyable, selected);
      return { count: copyable.length, undo: undoThenReload(undo) };
    });
  }, [model, selected, store, exclusive, undoThenReload]);

  const gotoPreviousMonth = useCallback(() => {
    setSelected(previousMonth(selected));
  }, [selected, setSelected]);
  const gotoNextMonth = useCallback(() => {
    setSelected(nextMonth(selected));
  }, [selected, setSelected]);
  const gotoMonth = useCallback((target: Month) => {
    setSelected(target);
  }, [setSelected]);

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
    coverOverspend,
    copyPreviousMonth,
    openDrill,
    closeDrill,
    reload,
  };
}
