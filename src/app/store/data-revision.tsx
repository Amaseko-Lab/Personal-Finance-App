/**
 * Application-wide data revision.
 *
 * The app deliberately has **no** app-wide financial cache: each surface reads
 * the Store through its own query layer and re-reads it after its own writes.
 * One operation breaks that assumption — a **restore**, which replaces the
 * contents of the live database behind every mounted surface at once. Without a
 * shared invalidation signal, the Overview page, the shell telemetry rail, the
 * transactions ledger, the budget page, the goals page and the settings lists
 * would keep rendering pre-restore facts.
 *
 * This context is the narrowest reliable mechanism for that one case: a single
 * integer counter, bumped by the command that performed the restore, which every
 * fact-reading surface includes in its load effect's dependencies. Normal writes
 * are untouched — they still reload through their own single reload path.
 *
 * The hooks never throw when no provider is mounted (they fall back to revision
 * `0` and a no-op invalidate), so an isolated component test or an embedded
 * surface does not need the provider to exist.
 */

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';

export interface DataRevision {
  /** Increments after any change that invalidates already-read Store facts. */
  readonly revision: number;
  /** Invalidate every mounted fact-reading surface (they re-read the Store). */
  readonly invalidate: () => void;
}

const NEUTRAL: DataRevision = { revision: 0, invalidate: () => undefined };

const DataRevisionContext = createContext<DataRevision>(NEUTRAL);

export interface DataRevisionProviderProps {
  readonly children: ReactNode;
}

/** Owns the revision counter. Mount once, above every fact-reading surface. */
export function DataRevisionProvider({ children }: DataRevisionProviderProps): ReactElement {
  const [revision, setRevision] = useState(0);
  const invalidate = useCallback(() => setRevision((value) => value + 1), []);
  const value = useMemo<DataRevision>(() => ({ revision, invalidate }), [revision, invalidate]);
  return <DataRevisionContext.Provider value={value}>{children}</DataRevisionContext.Provider>;
}

/**
 * The current data revision. Surfaces include this in the dependency list of
 * their load effect, so a restore re-reads them. `0` when no provider is
 * mounted.
 */
export function useDataRevision(): number {
  return useContext(DataRevisionContext).revision;
}

/**
 * The invalidation trigger. A no-op when no provider is mounted, so calling it
 * is always safe.
 */
export function useDataInvalidation(): () => void {
  return useContext(DataRevisionContext).invalidate;
}