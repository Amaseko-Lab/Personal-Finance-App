import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { isNativeApp } from '../../capture/native';
import { useStoreState } from '../store/StoreProvider';
import { useDataRevision } from '../store/data-revision';
import { onOwedReminderTap, syncOwedReminders } from './reminders';

/**
 * Android only: keep the phone's money owed reminders in step with the data
 * (on open, after a restore or a sync from another device), and open Money
 * owed when one is tapped. Sits above the lazy routes, like the capture tap.
 */
export function OwedReminderBridge(): null {
  const navigate = useNavigate();
  const navigation = useRef(navigate);
  navigation.current = navigate;
  const state = useStoreState();
  const store = state.status === 'ready' ? state.store : null;
  const revision = useDataRevision();

  useEffect(() => {
    if (store === null || !isNativeApp()) return;
    void syncOwedReminders(store);
  }, [store, revision]);

  useEffect(() => {
    if (!isNativeApp()) return;
    let disposed = false;
    let remove: (() => Promise<void>) | undefined;
    void (async () => {
      // StrictMode replays effects synchronously: don't let a discarded
      // subscription consume the native retained cold-start tap.
      await Promise.resolve();
      if (disposed) return;
      const handle = await onOwedReminderTap(() => {
        if (!disposed) void navigation.current('/owed');
      });
      if (disposed) void handle.remove();
      else remove = () => handle.remove();
    })().catch(() => { /* Money owed stays reachable from More. */ });
    return () => { disposed = true; void remove?.(); };
  }, []);
  return null;
}
