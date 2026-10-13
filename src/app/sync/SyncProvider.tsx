/**
 * Application side of Google Drive sync.
 *
 * Owns one {@link SyncEngine} for the open Store and decides when it runs:
 *   - when the Store is ready (app open),
 *   - shortly after any local write (debounced),
 *   - when the app comes back to the foreground, and when it goes to the
 *     background (to flush a change before the app may be closed),
 *   - when the network comes back,
 *   - every minute while visible, to pick up the other device's changes.
 *
 * After cloud data replaces the local database it bumps the data revision,
 * so every mounted surface re-reads the Store (the same contract a restore
 * uses). A conflict opens {@link SyncConflictDialog}; nothing is replaced
 * until the person chooses.
 */

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useStoreState } from '../store/StoreProvider';
import { useDataInvalidation } from '../store/data-revision';
import { SyncEngine, type SyncStatus } from '../../sync/engine';
import { GoogleDrive, fetchGoogleEmail } from '../../sync/drive';
import { googleSyncConfigured, usesNativeGoogleAuth, nativeGoogleAuth, subscribeGoogleSignIn, type CallbackResult } from '../../sync/google-auth';
import { createSyncStateStorage } from '../../sync/state';
import { takeStartupCallback } from './startup';
import { SyncConflictDialog } from './SyncConflictDialog';

const CHANGE_DEBOUNCE_MS = 1500;
const POLL_MS = 60_000;

export interface SyncContextValue {
  /** Web needs a client ID; Android needs its Cloud Console package registration. */
  readonly configured: boolean;
  /** Null until the Store is ready. */
  readonly engine: SyncEngine | null;
  readonly status: SyncStatus | null;
  /** A non-silent sign-in that failed, to show in Settings. */
  readonly signInError: string | null;
  readonly clearSignInError: () => void;
}

/** Exported for component tests; the app provides it through {@link SyncProvider}. */
export const SyncContext = createContext<SyncContextValue>({
  configured: false,
  engine: null,
  status: null,
  signInError: null,
  clearSignInError: () => undefined,
});

export function useSync(): SyncContextValue {
  return useContext(SyncContext);
}

export function SyncProvider({ children }: { readonly children: ReactNode }): ReactElement {
  const storeState = useStoreState();
  const invalidate = useDataInvalidation();
  const configured = googleSyncConfigured();
  const store = storeState.status === 'ready' ? storeState.store : null;
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [signInError, setSignInError] = useState<string | null>(null);

  // The engine lives exactly as long as the Store is ready. When the Store
  // leaves `ready` (a handover to another tab, a failure, unmount) the cleanup
  // aborts it: a sync still in flight there must not write sync state over the
  // tab that now owns the database (the sync state is shared IndexedDB).
  const [engine, setEngine] = useState<SyncEngine | null>(null);
  useEffect(() => {
    if (store === null || !configured) {
      setEngine(null);
      return;
    }
    const abort = new AbortController();
    // `created` is referenced lazily by the token callback below.
    const created: SyncEngine = new SyncEngine({
      source: {
        exportSnapshot: () => store.backup.export(),
        restoreSnapshot: (backup) => store.backup.restore(backup),
      },
      drive: new GoogleDrive({ accessToken: () => created.accessToken() }),
      storage: createSyncStateStorage(),
      onDataReplaced: invalidate,
      signal: abort.signal,
      ...(usesNativeGoogleAuth() ? { auth: nativeGoogleAuth } : {}),
    });
    setEngine(created);
    return () => {
      abort.abort();
      setEngine(null);
    };
  }, [store, configured, invalidate]);
  // Status subscription and the startup sign-in result.
  useEffect(() => {
    if (engine === null) return;
    const unsubscribe = engine.subscribe(setStatus);
    let cancelled = false;
    let signInRevision = 0;
    const acceptSignIn = async (callback: CallbackResult): Promise<void> => {
      const revision = ++signInRevision;
      if (callback.kind === 'signed-in') {
        const email = await fetchGoogleEmail(callback.token.accessToken);
        if (cancelled || revision !== signInRevision) return;
        await engine.setToken(callback.token, email);
        setSignInError(null);
      } else if (callback.kind === 'failed' && !callback.silent && !cancelled) {
        setSignInError(callback.reason);
      }
    };
    const unsubscribeSignIn = subscribeGoogleSignIn((result) => {
      void acceptSignIn(result).then(() => {
        if (!cancelled && result.kind === 'signed-in') void engine.sync();
      }).catch(() => {
        if (!cancelled) setSignInError('Google sign-in did not finish.');
      });
    });
    void (async () => {
      await engine.load();
      const callback = takeStartupCallback();
      await acceptSignIn(callback);
      if (!cancelled) void engine.sync();
    })();
    return () => {
      cancelled = true;
      unsubscribe();
      unsubscribeSignIn();
    };
  }, [engine]);

  // When to sync.
  useEffect(() => {
    if (engine === null || store === null) return;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const run = (): void => {
      if (engine.isSetUp) void engine.sync();
    };
    const offChange = store.onChange(() => {
      if (debounce !== null) clearTimeout(debounce);
      debounce = setTimeout(run, CHANGE_DEBOUNCE_MS);
    });
    const onVisibility = (): void => {
      if (debounce !== null) {
        clearTimeout(debounce);
        debounce = null;
      }
      run();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', run);
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') run();
    }, POLL_MS);
    return () => {
      offChange();
      if (debounce !== null) clearTimeout(debounce);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', run);
      clearInterval(poll);
    };
  }, [engine, store]);

  const value = useMemo<SyncContextValue>(
    () => ({ configured, engine, status, signInError, clearSignInError: () => setSignInError(null) }),
    [configured, engine, status, signInError],
  );

  return (
    <SyncContext.Provider value={value}>
      {children}
      {engine !== null && status?.conflict != null && <SyncConflictDialog engine={engine} conflict={status.conflict} />}
    </SyncContext.Provider>
  );
}
