/**
 * useEditorFocus — focus management for an editor that opens in place.
 *
 * When the editor mounts (and `enabled`), focus moves to the element carrying
 * the returned ref (give it `tabIndex={-1}` if it is not natively focusable),
 * so keyboard and screen-reader users land in what they just opened. When the
 * editor closes and focus left the document with it, focus returns to the
 * control that opened it — or, if that control is gone too (e.g. its row was
 * deleted), to the main content region — never to `<body>`.
 */

import { useEffect, useRef, type RefObject } from 'react';

export function focusFallback(opener: HTMLElement | null): void {
  const target = opener !== null && opener.isConnected ? opener : document.getElementById('main-content');
  target?.focus();
}

export function useEditorFocus<T extends HTMLElement>(enabled = true): RefObject<T | null> {
  const ref = useRef<T>(null);
  // Captured once per opening: StrictMode re-runs the effect after the first
  // run already focused the editor, which must not become the "opener".
  const openerRef = useRef<HTMLElement | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) {
      openerRef.current = undefined;
      return undefined;
    }
    if (openerRef.current === undefined) {
      const active = document.activeElement;
      openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    }
    const opener = openerRef.current;
    ref.current?.focus();
    return () => {
      // Passive cleanup runs after the editor left the DOM. Only step in when
      // focus went with it; a user who already moved elsewhere keeps their place.
      const now = document.activeElement;
      if (now !== null && now !== document.body) return;
      focusFallback(opener);
    };
  }, [enabled]);
  return ref;
}
