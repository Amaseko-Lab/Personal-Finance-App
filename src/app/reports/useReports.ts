/**
 * The Reports page data hook (Stage 14), modelled on `useNetWorth`:
 *
 *   - the selected month starts from `?month=YYYY-MM` (else the latest cleared
 *     transaction month, falling back to the local month on an empty ledger)
 *     and is written back to the URL on every change, so a report is
 *     addressable and reproducible after reload;
 *   - one `loadReports` per selected month, guarded by a request identity so a
 *     slower response for a previous month can never render under a newer one;
 *   - a data-revision bump (restore) re-reads the Store;
 *   - the last model stays shown while the next month loads (`loading` is true),
 *     so a month change doesn't flash a skeleton.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { month, nextMonth, previousMonth, type Month } from '../../domain/budget/month';
import type { Store } from '../../store';
import { currentGoalsMonth } from '../goals/useGoals';
import { useDataRevision } from '../store/data-revision';
import { isReportPeriod, loadReports, type ReportPeriod, type ReportsModel } from './query';

/**
 * The three report views (roadmap Stage 14), reflected in `?view=`, plus `flow`:
 * the phone Money in/out screen that Home's money flow card opens. Wider
 * screens show `flow` as Income & cash flow.
 */
export type ReportView = 'spending' | 'cashflow' | 'networth' | 'flow';
export function isReportView(value: string | null): value is ReportView {
  return value === 'spending' || value === 'cashflow' || value === 'networth' || value === 'flow';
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
  /** `keep` writes `view=spending` into the URL too, so a phone stays on the detailed charts. */
  readonly setView?: (value: ReportView, keep?: boolean) => void;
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
  const urlMonth = monthFromParams(searchParams.get('month'));
  const selected = urlMonth ?? currentGoalsMonth();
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

  useEffect(() => {
    const current = requestId.current + 1;
    requestId.current = current;
    setLoading(true);
    setError(null);
    // The previous month's model stays on screen until the new one is ready, so changing
    // month doesn't flash a loading skeleton. `loading` stays true meanwhile.
    void (async () => {
      try {
        if (urlMonth === undefined) {
          const transactions = await store.transactions.list();
          if (current !== requestId.current) return;
          // Reports exclude pending entries. A real zero-valued or transfer
          // entry still counts as data; amounts never decide the month.
          const latest = transactions.filter((tx) => tx.status === 'cleared')
            .map((tx) => String(tx.date).slice(0, 7)).sort().at(-1);
          const sp = new URLSearchParams(searchParams.toString());
          sp.set('month', latest ?? String(currentGoalsMonth()));
          setSearchParams(sp, { replace: true });
          return;
        }
        const next = await loadReports(store, selected, view === 'flow' ? { period, flowThrough: currentGoalsMonth() } : { period });
        if (current !== requestId.current) return;
        setModel(next);
      } catch (caught) {
        if (current !== requestId.current) return;
        setModel(null);
        setError(asError(caught));
      } finally {
        if (current === requestId.current) setLoading(false);
      }
    })();
    return () => { requestId.current += 1; };
  }, [store, selected, urlMonth, period, view, revision, attempt, searchParams, setSearchParams]);

  const select = useCallback(
    (value: Month): void => {
      const sp = new URLSearchParams(searchParams.toString());
      sp.set('month', String(value));
      setSearchParams(sp, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const setParam = useCallback(
    (key: 'period' | 'view', value: string, fallback: string | null): void => {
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
    setView: (value, keep = false) => setParam('view', value, keep ? null : 'spending'),
  };
}
