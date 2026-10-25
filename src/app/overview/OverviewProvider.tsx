/**
 * Overview data context — the single owner of the ONE `loadOverview` call.
 *
 * The Overview page, Budget, Goals and the telemetry rail must all
 * agree, so the whole app gets exactly one `loadOverview` per selected month,
 * owned here and shared through context. Budget and Goals also use this selected
 * month for their own queries and month controls. It uses `useStoreState()` (which never
 * throws) so the rail can render while the Store is still booting or has failed.
 *
 * ## Stale-request guard
 *
 * `loadOverview` is asynchronous and the user may flip months faster than the
 * query resolves. A slower response for a *previous* month must never render
 * under the *newly selected* month. Two protections hold together: every load
 * clears the previous model (the loading gate), and each load is tagged with a
 * request identity — only the request whose identity is still current may write
 * state (the `useGoals` pattern). A stale response therefore cannot surface.
 *
 * ## Freshness after writes and across routes
 *
 * Other surfaces write through their own commands and re-read only
 * themselves, so a model loaded before a write would otherwise stay on the
 * dashboard and the telemetry rail. Store changes (debounced) and route changes
 * refresh the model **in the background**: the current model stays on screen (no loading
 * flash) until the fresh one replaces it, under the same request-identity
 * guard, so a month change always wins over a refresh.
 *
 * The selected month starts from `?month=YYYY-MM` when present and valid (this
 * is what deterministic tests and the E2E use), otherwise the caller's local
 * month.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router';
import { month, nextMonth, previousMonth, type Month } from '../../domain/budget/month';
import { useStoreState } from '../store/StoreProvider';
import { useDataRevision } from '../store/data-revision';
import { loadOverview, type OverviewModel, type OverviewOptions } from './query';
import { currentGoalsMonth } from '../goals/useGoals';

export interface OverviewData {
  readonly model: OverviewModel | null;
  readonly loading: boolean;
  readonly error: Error | null;
  /** The selected month. Initialised from `?month=YYYY-MM` or the local month. */
  readonly selected: Month;
  readonly gotoPreviousMonth: () => void;
  readonly gotoNextMonth: () => void;
  readonly gotoMonth: (value: Month) => void;
  readonly reload: () => Promise<void>;
}

/**
 * The dashboard plan card projects from the month `/plan` uses (the current
 * month), not the selected dashboard month, so opening the plan shows the same
 * projection (1.0.0-rc.1 finding M1).
 */
const planSnapshotOptions = (): OverviewOptions => ({ planMonth: overviewDefaultMonth() });

/** The month the Overview uses when no `?month=` is present. */
export function overviewDefaultMonth(): Month {
  return currentGoalsMonth();
}

/** Parse `?month=YYYY-MM` from `search` when present and valid. */
function monthFromSearch(search: string): Month | undefined {
  const value = new URLSearchParams(search).get('month');
  if (value === null) return undefined;
  try {
    return month(value);
  } catch {
    return undefined;
  }
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error('Unknown overview error');
}

const OverviewContext = createContext<OverviewData | null>(null);

const CHANGE_DEBOUNCE_MS = 200;

export interface OverviewProviderProps {
  readonly children: ReactNode;
}

export function OverviewProvider({ children }: OverviewProviderProps): ReactElement {
  const storeState = useStoreState();
  const location = useLocation();

  const [selected, setSelected] = useState<Month>(() => {
    const fromUrl = monthFromSearch(location.search);
    return fromUrl ?? overviewDefaultMonth();
  });
  const revision = useDataRevision();
  const [model, setModel] = useState<OverviewModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    // While the Store is still booting or has failed there is nothing to load;
    // hold the loading gate so no stale model can leak in.
    if (storeState.status !== 'ready') {
      setLoading(true);
      setModel(null);
      return;
    }
    const current = requestId.current + 1;
    requestId.current = current;
    setLoading(true);
    setError(null);
    setModel(null);
    void (async () => {
      try {
        const next = await loadOverview(storeState.store, selected, planSnapshotOptions());
        if (current !== requestId.current) return;
        setModel(next);
      } catch (caught) {
        if (current !== requestId.current) return;
        setError(asError(caught));
      } finally {
        if (current === requestId.current) setLoading(false);
      }
    })();
  }, [storeState, selected, revision]);

  const refresh = useCallback((): void => {
    if (storeState.status !== 'ready') return;
    const current = requestId.current + 1;
    requestId.current = current;
    void loadOverview(storeState.store, selected, planSnapshotOptions()).then(
      (next) => {
        if (current !== requestId.current) return;
        setModel(next);
        setError(null);
        setLoading(false);
      },
      (caught: unknown) => {
        if (current !== requestId.current) return;
        setError(asError(caught));
        setLoading(false);
      },
    );
  }, [storeState, selected]);

  const lastPath = useRef(location.pathname);
  useEffect(() => {
    if (lastPath.current === location.pathname) return;
    lastPath.current = location.pathname;
    refresh();
  }, [location.pathname, refresh]);

  useEffect(() => {
    if (storeState.status !== 'ready') return;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const offChange = storeState.store.onChange(() => {
      if (debounce !== null) clearTimeout(debounce);
      debounce = setTimeout(() => {
        debounce = null;
        refresh();
      }, CHANGE_DEBOUNCE_MS);
    });
    return () => {
      offChange();
      if (debounce !== null) clearTimeout(debounce);
    };
  }, [storeState, refresh]);

  const reload = useCallback(async (): Promise<void> => {
    if (storeState.status !== 'ready') return;
    const current = requestId.current + 1;
    requestId.current = current;
    setLoading(true);
    setError(null);
    setModel(null);
    try {
      const next = await loadOverview(storeState.store, selected, planSnapshotOptions());
      if (current !== requestId.current) return;
      setModel(next);
    } catch (caught) {
      if (current !== requestId.current) return;
      setError(asError(caught));
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [storeState, selected, revision]);

  const value = useMemo<OverviewData>(
    () => ({
      model,
      loading,
      error,
      selected,
      gotoPreviousMonth: () => setSelected((value) => previousMonth(value)),
      gotoNextMonth: () => setSelected((value) => nextMonth(value)),
      gotoMonth: (value) => setSelected(value),
      reload,
    }),
    [model, loading, error, selected, reload],
  );

  return <OverviewContext.Provider value={value}>{children}</OverviewContext.Provider>;
}

/**
 * The Overview data. Throws when no {@link OverviewProvider} is mounted — a
 * missing provider is a wiring bug, so it should be loud.
 */
export function useOverview(): OverviewData {
  const data = useContext(OverviewContext);
  if (data === null) {
    throw new Error('useOverview() requires an OverviewProvider above this component');
  }
  return data;
}

/**
 * Non-throwing Overview data. Returns `null` when no provider is mounted, so an
 * optional consumer (e.g. a rail in isolation) can degrade instead of crashing.
 */
export function useOverviewOptional(): OverviewData | null {
  return useContext(OverviewContext);
}
