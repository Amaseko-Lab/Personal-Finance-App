/**
 * Application-level Store lifecycle.
 *
 * The production Store (OPFS SQLite in a dedicated worker) is opened **once**
 * for the whole application and shared through React context. Individual
 * components never create their own database/store instance.
 *
 * Why the boot promise is owned outside React: React 19 StrictMode runs
 * effects twice in development. Opening a second OPFS worker connection per
 * mount would leak a worker and could interleave two handles on one database
 * file. {@link StoreProviderProps.boot} is therefore expected to be a memoized
 * module-level function (see `store/boot.ts`) returning the same promise on
 * every call.
 *
 * Failure is explicit: initialization rejection surfaces as `status:'error'`
 * with the typed persistence error preserved, never a blank screen.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { Store } from '../../store';

export type StoreBootState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly store: Store }
  | { readonly status: 'error'; readonly error: Error };

const LOADING: StoreBootState = { status: 'loading' };

const StoreStateContext = createContext<StoreBootState>(LOADING);

/** The current boot state (loading / ready / error). Never throws. */
export function useStoreState(): StoreBootState {
  return useContext(StoreStateContext);
}

/**
 * The ready Store. Only call from inside a subtree that has already narrowed on
 * `status === 'ready'` (e.g. below `StoreReady`) — throws otherwise, so a
 * missing guard is a loud bug rather than a silent `undefined`.
 */
export function useStore(): Store {
  const state = useContext(StoreStateContext);
  if (state.status !== 'ready') {
    throw new Error(
      `useStore() requires a ready Store (current status: '${state.status}')`,
    );
  }
  return state.store;
}

/** How a (re-)attempt opens the Store. */
export interface StoreBootOptions {
  /** Ask the tab that has the database open to hand it to this tab. */
  readonly takeover?: boolean;
  /** The person chose to start with an empty database after theirs went missing. */
  readonly startFresh?: boolean;
}

export interface StoreProviderProps {
  /**
   * Opens the Store. MUST be referentially stable (module scope, not an inline
   * arrow) — a new identity would re-run initialization on every render.
   */
  readonly boot: (options?: StoreBootOptions) => Promise<Store>;
  /**
   * Subscribes to the Store being handed to another tab (referentially
   * stable, like `boot`). The listener's error becomes the `error` state, so
   * nothing below keeps using a Store that is closing.
   */
  readonly onHandOver?: (listener: (error: Error) => void) => () => void;
  readonly children: ReactNode;
}

interface Attempt {
  readonly n: number;
  readonly options?: StoreBootOptions | undefined;
}

/** Provides the Store boot state to the tree. Renders children in every state. */
export function StoreProvider({ boot, onHandOver, children }: StoreProviderProps): ReactElement {
  const [state, setState] = useState<StoreBootState>(LOADING);
  // Replaced to force a real re-attempt after a failure.
  const [attempt, setAttempt] = useState<Attempt>({ n: 0 });
  const mounted = useRef(true);

  useEffect(() => {
    if (onHandOver === undefined) return undefined;
    return onHandOver((error) => {
      if (mounted.current) setState({ status: 'error', error });
    });
  }, [onHandOver]);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    setState(LOADING);
    boot(attempt.options).then(
      (store) => {
        if (!cancelled && mounted.current) setState({ status: 'ready', store });
      },
      (err: unknown) => {
        if (!cancelled && mounted.current) {
          setState({
            status: 'error',
            error: err instanceof Error ? err : new Error(String(err)),
          });
        }
      },
    );
    return () => {
      cancelled = true;
      mounted.current = false;
    };
  }, [boot, attempt]);

  const retry = useCallback(
    (options?: StoreBootOptions) => setAttempt((previous) => ({ n: previous.n + 1, options })),
    [],
  );

  return (
    <StoreStateContext.Provider value={state}>
      <RetryContext.Provider value={retry}>{children}</RetryContext.Provider>
    </StoreStateContext.Provider>
  );
}

/** Re-attempts Store initialization; `{ takeover: true }` asks another tab to hand it over. */
export type StoreRetry = (options?: StoreBootOptions) => void;

const RetryContext = createContext<StoreRetry>(() => undefined);

/** Re-attempt Store initialization (only meaningful after a failure). */
export function useStoreRetry(): StoreRetry {
  return useContext(RetryContext);
}

/** Renders `children` only once the Store is ready; otherwise the fallbacks. */
export function StoreReady({
  loading,
  failed,
  children,
}: {
  readonly loading: ReactNode;
  readonly failed: (error: Error, retry: StoreRetry) => ReactNode;
  readonly children: ReactNode;
}): ReactElement {
  const state = useStoreState();
  const retry = useStoreRetry();

  if (state.status === 'loading') return <>{loading}</>;
  if (state.status === 'error') return <>{failed(state.error, retry)}</>;
  return <>{children}</>;
}