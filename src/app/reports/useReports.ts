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
import { loadReports, type ReportsModel } from './query';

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
        const next = await loadReports(store, selected);
        if (current !== requestId.current) return;
        setModel(next);
      } catch (caught) {
        if (current !== requestId.current) return;
        setError(asError(caught));
      } finally {
        if (current === requestId.current) setLoading(false);
      }
    })();
  }, [store, selected, revision, attempt]);

  const select = useCallback(
    (value: Month): void => {
      setSelected(value);
      const sp = new URLSearchParams(searchParams.toString());
      sp.set('month', String(value));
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
    gotoMonth: select,
    retry: () => setAttempt((n) => n + 1),
  };
}
