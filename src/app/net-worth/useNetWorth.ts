/**
 * The Net Worth page data hook.
 *
 * Reads the same authoritative read model as the Overview (`loadNetWorth`),
 * so the page is a thin continuation, never a second calculation. It owns:
 *
 *   - the selected month, initialised from `?month=YYYY-MM` (else local month)
 *     and **written back to the URL** on every change so the range stays
 *     addressable and deep-linkable;
 *   - the single load with a request-identity guard, so a slower response for
 *     a previous month can never render under a newly selected one.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { month, nextMonth, previousMonth, type Month } from '../../domain/budget/month';
import type { Store } from '../../store';
import { currentGoalsMonth } from '../goals/useGoals';
import { useDataRevision } from '../store/data-revision';
import { loadNetWorth, type NetWorthModel, type NetWorthRange } from './query';

export interface NetWorthData {
  readonly model: NetWorthModel | null;
  readonly loading: boolean;
  readonly error: Error | null;
  /** The selected month, reflected in the URL as `?month=`. */
  readonly selected: Month;
  readonly gotoPreviousMonth: () => void;
  readonly gotoNextMonth: () => void;
  readonly gotoMonth: (value: Month) => void;
  readonly reload: () => Promise<void>;
  /** The phone chart's range (1M, 6M, 1Y or All); 1Y by default. */
  readonly range?: NetWorthRange;
  readonly setRange?: (range: NetWorthRange) => void;
  /** Includes account deltas for months outside the initial history window. */
  readonly fullModel?: NetWorthModel | null;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error('Unknown net worth error');
}

function monthFromParams(value: string | null): Month | undefined {
  if (value === null) return undefined;
  try {
    return month(value);
  } catch {
    return undefined;
  }
}

export function useNetWorth(store: Store): NetWorthData {
  const [searchParams, setSearchParams] = useSearchParams();

  const [selected, setSelected] = useState<Month>(() => {
    const fromUrl = monthFromParams(searchParams.get('month'));
    return fromUrl ?? currentGoalsMonth();
  });
  const [model, setModel] = useState<NetWorthModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const requestId = useRef(0);

  // A restore replaces the live database; this hook re-reads when it bumps.
  const revision = useDataRevision();

  const [range, setRange] = useState<NetWorthRange>('1Y');
  const [expanded, setExpanded] = useState<{ base: NetWorthModel; full: NetWorthModel } | null>(null);
  const reload = useCallback(async (): Promise<void> => {
    const current = requestId.current + 1;
    requestId.current = current;
    setLoading(true);
    setError(null);
    setModel(null);
    try {
      const next = await loadNetWorth(store, selected);
      if (current !== requestId.current) return;
      setModel(next);
    } catch (caught) {
      if (current !== requestId.current) return;
      setError(asError(caught));
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [store, selected]);

  useEffect(() => {
    setExpanded(null);
    void reload();
    return () => { requestId.current++; };
  }, [reload, revision]);

  // Reuse the loaded snapshot when it covers every record, and retain a longer
  // history across range changes only while the underlying model is current.
  const fullModel = expanded?.base === model ? expanded.full : null;
  useEffect(() => {
    if (range !== 'All' || !model || fullModel || !model.earliestFactDate) return;
    const firstMonth = model.earliestFactDate.slice(0, 7);
    if (firstMonth >= model.range.from) {
      const points = model.history.points.filter((p) => p.date.slice(0, 7) >= firstMonth);
      if (points.length) setExpanded({ base: model, full: { ...model, history: { ...model.history, points } } });
      return;
    }
    let active = true;
    void loadNetWorth(store, selected, { sinceFirstRecord: true })
      .then((full) => { if (active) setExpanded({ base: model, full }); })
      .catch(() => { /* The initial window remains usable if the longer read fails. */ });
    return () => { active = false; };
  }, [store, selected, range, model, fullModel]);

  /** Set the selected month and mirror it into the URL (`?month=`), preserving other params. */
  const select = useCallback(
    (nextMonth: Month): void => {
      setSelected(nextMonth);
      const sp = new URLSearchParams(searchParams.toString());
      sp.set('month', String(nextMonth));
      setSearchParams(sp, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  return {
    model,
    loading,
    error,
    selected,
    gotoPreviousMonth: () => select(previousMonth(selected)),
    gotoNextMonth: () => select(nextMonth(selected)),
    gotoMonth: (value) => select(value),
    reload,
    range,
    setRange,
    fullModel,
  };
}