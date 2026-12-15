/**
 * Toast — a brief, non-modal notice with an optional action ("Deleted 5 →
 * Undo"; UX_RULES §1/§4).
 *
 * Contract:
 *   - one always-present polite live region carries the message, so it is
 *     announced without moving focus — a toast **never steals focus**;
 *   - one toast at a time: showing a new one replaces the current one, whose
 *     `onClose('replaced')` runs first;
 *   - it closes itself after `duration` (default 10 s); the countdown pauses
 *     while the pointer is over it, while focus is inside it and while the page
 *     is hidden, so nobody loses the action mid-reach;
 *   - the action button and "Dismiss" close it (`onClose('action' | 'dismissed')`);
 *   - it slides in, or only fades under reduced motion (Toast.css).
 *
 * `ToastProvider` is mounted once in the app shell; screens call `useToast()`.
 * Without a provider `useToast()` returns a no-op surface, so an isolated
 * component test does not need one.
 *
 * The shell mounts a fresh provider per page, so a route change drops the
 * current toast. A screen that saves and then moves to another page (Add →
 * Activity) uses `handOffToast`: the next provider to mount shows it, and the
 * builder gets that provider's surface so any follow-up toast (Undo → "Removed")
 * lands on the page the person is now on.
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
import { Button } from './Button';
import './Toast.css';

export type ToastCloseReason = 'timeout' | 'dismissed' | 'action' | 'replaced';

export interface ToastOptions {
  readonly message: string;
  /** One action, e.g. Undo. Running it closes the toast. */
  readonly action?: { readonly label: string; readonly onAction: () => void };
  /** Milliseconds before it closes itself. Default 10 000. */
  readonly duration?: number;
  /** Runs exactly once when this toast leaves, with why. */
  readonly onClose?: (reason: ToastCloseReason) => void;
}

export interface ToastApi {
  /** Show a toast (replacing any current one); returns its id. */
  readonly show: (options: ToastOptions) => number;
  /** Close the toast with `id` (or the current one) as dismissed. */
  readonly dismiss: (id?: number) => void;
}

const NO_TOASTS: ToastApi = { show: () => 0, dismiss: () => undefined };

const ToastContext = createContext<ToastApi>(NO_TOASTS);

export const TOAST_DURATION = 10_000;

type ToastBuilder = (api: ToastApi) => ToastOptions;
let handedOff: ToastBuilder | null = null;

/** Show a toast on the next page: the next `ToastProvider` to mount shows it once. */
export function handOffToast(build: ToastBuilder): void {
  handedOff = build;
}

interface Current extends ToastOptions {
  readonly id: number;
}

export function ToastProvider({ children }: { readonly children: ReactNode }): ReactElement {
  const [current, setCurrent] = useState<Current | null>(null);
  const currentRef = useRef<Current | null>(null);
  const nextId = useRef(1);

  const close = useCallback((reason: ToastCloseReason, id?: number) => {
    const toast = currentRef.current;
    if (toast === null || (id !== undefined && toast.id !== id)) return;
    currentRef.current = null;
    setCurrent(null);
    toast.onClose?.(reason);
  }, []);

  const show = useCallback(
    (options: ToastOptions) => {
      close('replaced');
      const toast: Current = { ...options, id: nextId.current++ };
      currentRef.current = toast;
      setCurrent(toast);
      return toast.id;
    },
    [close],
  );

  const dismiss = useCallback((id?: number) => close('dismissed', id), [close]);
  const api = useMemo<ToastApi>(() => ({ show, dismiss }), [show, dismiss]);

  // A toast handed off by the page that was just left (see `handOffToast`).
  useEffect(() => {
    const build = handedOff;
    if (build === null) return;
    handedOff = null;
    show(build(api));
  }, [api, show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastView toast={current} onClose={close} />
    </ToastContext.Provider>
  );
}

/** The toast surface for the nearest provider (a no-op without one). */
export function useToast(): ToastApi {
  return useContext(ToastContext);
}

function ToastView({
  toast,
  onClose,
}: {
  readonly toast: Current | null;
  readonly onClose: (reason: ToastCloseReason, id?: number) => void;
}): ReactElement {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  const host = useRef<HTMLDivElement>(null);
  // Time left on the current toast's countdown, kept across pauses.
  const remaining = useRef(0);
  const id = toast?.id;
  const duration = toast?.duration ?? TOAST_DURATION;

  useEffect(() => {
    const onVisibility = (): void => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // A new toast gets a full countdown. Its predecessor's buttons may have left
  // the DOM while focused (no blur fires then), so re-read where focus is.
  useEffect(() => {
    remaining.current = duration;
    setFocused(host.current?.contains(document.activeElement) ?? false);
  }, [id, duration]);

  const paused = hovered || focused || hidden;
  useEffect(() => {
    if (id === undefined || paused) return;
    const started = Date.now();
    const timer = window.setTimeout(() => onClose('timeout', id), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started));
    };
  }, [id, paused, onClose]);

  return (
    <div
      ref={host}
      className="meridian-toast-host"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <div className={toast !== null ? 'meridian-toast' : 'meridian-toast meridian-toast--empty'}>
        {/* Always in the DOM so assistive tech is listening before the first
            message. A bare polite live region rather than role="status": the
            provider sits on every page, and a second, usually empty status
            would compete with each page's own status messages. */}
        <p className="meridian-toast__message" aria-live="polite" aria-atomic="true" data-testid="toast-message">
          {toast?.message ?? ''}
        </p>
        {toast !== null && (
          <div className="meridian-toast__actions">
            {toast.action !== undefined && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  onClose('action', toast.id);
                  toast.action!.onAction();
                }}
              >
                {toast.action.label}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => onClose('dismissed', toast.id)}>
              Dismiss
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
