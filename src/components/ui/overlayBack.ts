/**
 * overlayBack — one Back priority for the whole app (design audit A01).
 *
 * Android Back used to leave the app from a scan sheet because open dialogs
 * and sheets are not history entries: Capacitor's default Back is "go back in
 * the WebView, else finish". The native shell (MainActivity) now asks the page
 * first, through `window.__meridianHandleBack()`, and runs its own default only
 * when the page answers `false`. This module is the page's answer.
 *
 * Priority (the keyboard's own dismissal happens before the activity sees Back):
 *   1. the topmost open overlay (Dialog, Drawer) closes;
 *   2. the most recent back guard (a dirty Add draft) handles it;
 *   3. otherwise `false`: native Back goes back in route history, then exits.
 *
 * Nothing is pushed to `history`, so Escape, a Close button, a tap on the
 * backdrop and browser Back keep working exactly as before and can neither
 * double-close an overlay nor leave a stray entry behind.
 */

import { useEffect, useRef } from 'react';

interface OverlayEntry {
  /** Close the overlay. A no-op while it must not be dismissed (a write in flight). */
  readonly close: () => void;
}

const overlays: OverlayEntry[] = [];
const guards: Array<() => boolean> = [];

/** Register an open overlay; call the result when it closes. Latest registered is topmost. */
export function registerOverlay(close: () => void): () => void {
  const entry: OverlayEntry = { close };
  overlays.push(entry);
  return () => {
    const at = overlays.indexOf(entry);
    if (at !== -1) overlays.splice(at, 1);
  };
}

/** Register a handler that may consume Back when no overlay is open. Return true when handled. */
export function registerBackGuard(guard: () => boolean): () => void {
  guards.push(guard);
  return () => {
    const at = guards.lastIndexOf(guard);
    if (at !== -1) guards.splice(at, 1);
  };
}

/** Handle one Back press. True: the page used it. False: the shell should go back or exit. */
export function handleBack(): boolean {
  const top = overlays[overlays.length - 1];
  if (top !== undefined) {
    top.close();
    return true;
  }
  for (let i = guards.length - 1; i >= 0; i -= 1) {
    if (guards[i]!()) return true;
  }
  return false;
}

/** Keep an overlay registered while `open`; `close` is read fresh on every Back. */
export function useOverlayBack(open: boolean, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return undefined;
    return registerOverlay(() => latest.current());
  }, [open]);
}

/** Let `guard` consume Back while `active` and no overlay is open. */
export function useBackGuard(active: boolean, guard: () => boolean): void {
  const latest = useRef(guard);
  latest.current = guard;
  useEffect(() => {
    if (!active) return undefined;
    return registerBackGuard(() => latest.current());
  }, [active]);
}

declare global {
  interface Window {
    /** Called by the Android shell on Back; see MainActivity. */
    __meridianHandleBack?: () => boolean;
  }
}

if (typeof window !== 'undefined') window.__meridianHandleBack = handleBack;
