/**
 * The Reports page data hook (Stage 14), modelled on `useNetWorth`:
 *
 *   - the selected month starts from `?month=YYYY-MM` (else the local month)
 *     and is written back to the URL on every change, so a report is
 *     addressable and reproducible after reload;
 *   - one `loadReports` per selected month, guarded by a request identity so a
 *     slower response for a previous month can never render under a newer one;
 *   - a data-revision bump (restore) re-reads the Store.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { month, nextMonth, previousMonth, type Month } from '../../domain/budget/month';
import type { Store } from '../../store';
import { currentGoalsMonth } from '../goals/useGoals';
import { useDataRevision } from '../store/data-revision';
import { isReportPeriod, loadReports, type ReportPeriod, type ReportsModel } from './query';

/** The three report views (roadmap Stage 14), reflected in `?view=`. */
export type ReportView = 'spending' | 'cashflow' | 'networth';
export function isReportView(value: string | null): value is ReportView {
  return value === 'spending' || value === 'cashflow' || value === 'networth';
}

export interface ReportsData {
  readonly model: ReportsModel | null;
  readonly loading: boolean;
  readonly error: Error | null;
  /** The selected month, reflected in the URL as `?month=`. */
  readonly selected: Month;
  readonly gotoPreviousMonth: () => void;
  readonly gotoNextMonth: () => void;
  readonly gotoMonth: (value: Month) => void;
  readonly retry: () => void;
  /** The aggregation window, reflected in `?period=` (absent means `month`). */
  readonly period?: ReportPeriod;
  readonly setPeriod?: (value: ReportPeriod) => void;
  /** The visible view, reflected in `?view=` (absent means `spending`). */
  readonly view?: ReportView;
  readonly setView?: (value: ReportView) => void;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error('Unknown reports error');
}

function monthFromParams(value: string | null): Month | undefined {
  if (value === null) return undefined;
  try {
    return month(value);
  } catch {
    return undefined;
  }
}

export function useReports(store: Store): ReportsData {
  const [searchParams, setSearchParams] = useSearchParams();
  const [selected, setSelected] = useState<Month>(
    () => monthFromParams(searchParams.get('month')) ?? currentGoalsMonth(),
  );
  const [model, setModel] = useState<ReportsModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requestId = useRef(0);
  const revision = useDataRevision();
  const periodParam = searchParams.get('period');
  const period: ReportPeriod = isReportPeriod(periodParam) ? periodParam : 'month';
  const viewParam = searchParams.get('view');
  const view: ReportView = isReportView(viewParam) ? viewParam : 'spending';

  // Keep the URL and the selection in agreement so a reload reproduces the
  // report on screen: a URL month (e.g. a link to `?month=`) wins; a URL
  // without a valid month (e.g. the sidebar link) gets the selection written back.
  const urlMonth = monthFromParams(searchParams.get('month'));
  useEffect(() => {
    if (urlMonth === undefined) {
      const sp = new URLSearchParams(searchParams.toString());
      sp.set('month', String(selected));
      setSearchParams(sp, { replace: true });
    } else if (urlMonth !== selected) {
      setSelected(urlMonth);
    }
    // Deliberately keyed on the URL month only: selection changes write the URL themselves.
  }, [urlMonth]);

  useEffect(() => {
    const current = requestId.current + 1;
    requestId.current = current;
    setLoading(true);
    setError(null);
    setModel(null);
    void (async () => {
      try {
        const next = await loadReports(store, selected, { period });
        if (current !== requestId.current) return;
        setModel(next);
      } catch (caught) {
        if (current !== requestId.current) return;
        setError(asError(caught));
      } finally {
        if (current === requestId.current) setLoading(false);
      }
    })();
  }, [store, selected, period, revision, attempt]);

  const select = useCallback(
    (value: Month): void => {
      setSelected(value);
      const sp = new URLSearchParams(searchParams.toString());
      sp.set('month', String(value));
      setSearchParams(sp, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const setParam = useCallback(
    (key: 'period' | 'view', value: string, fallback: string): void => {
      const sp = new URLSearchParams(searchParams.toString());
      if (value === fallback) sp.delete(key); else sp.set(key, value);
      sp.set('month', String(selected));
      setSearchParams(sp, { replace: true });
    },
    [searchParams, setSearchParams, selected],
  );

  return {
    model,
    loading,
    error,
    selected,
    gotoPreviousMonth: () => select(previousMonth(selected)),
    gotoNextMonth: () => select(nextMonth(selected)),
    gotoMonth: select,
    retry: () => setAttempt((n) => n + 1),
    period,
    setPeriod: (value) => setParam('period', value, 'month'),
    view,
    setView: (value) => setParam('view', value, 'spending'),
  };
}
