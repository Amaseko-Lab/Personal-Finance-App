import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { isNativeApp, onCaptureNotificationTap } from '../capture/native';

/** Keep native launch handling above lazy routes and Store readiness. */
export function CaptureNotificationNavigation(): null {
  const navigate = useNavigate();
  const navigation = useRef(navigate);
  navigation.current = navigate;
  useEffect(() => {
    if (!isNativeApp()) return;
    let disposed = false;
    let remove: (() => Promise<void>) | undefined;
    void (async () => {
      // StrictMode replays effects synchronously. Avoid attaching a discarded
      // subscription that could consume the native retained cold-start tap.
      await Promise.resolve();
      if (disposed) return;
      const handle = await onCaptureNotificationTap(() => {
        if (!disposed) void navigation.current('/transactions', { state: { openCapturedSpending: true } });
      });
      if (disposed) void handle.remove();
      else remove = () => handle.remove();
    })().catch(() => { /* Manual navigation to Captured spending remains available. */ });
    return () => { disposed = true; void remove?.(); };
  }, []);
  return null;
}
