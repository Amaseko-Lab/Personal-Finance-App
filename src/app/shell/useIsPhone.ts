/**
 * True under 768px, where the shell shows the phone layout (design round 3):
 * the `MOBILE_NAV` bottom bar, the mobile home and the month picker as a
 * bottom sheet. The same breakpoint as the 48px `--tap-target` in tokens.css.
 * Without `matchMedia` (jsdom) it reads as false, the web layout.
 */

import { useCallback, useSyncExternalStore } from 'react';

// shortcut: width only, so an Android tablet at 768px or wider gets the web bar; add isNativeApp() if that matters.
export const PHONE_QUERY = '(max-width: 767px)';
/** Under 1024px: the sidebar is icons only and wide tables drop columns. */
export const NARROW_QUERY = '(max-width: 1023px)';

function media(query: string): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;
}

function useMedia(query: string): boolean {
  const subscribe = useCallback((onChange: () => void): (() => void) => {
    const list = media(query);
    list?.addEventListener('change', onChange);
    return () => list?.removeEventListener('change', onChange);
  }, [query]);
  return useSyncExternalStore(subscribe, () => media(query)?.matches ?? false, () => false);
}

export function useIsPhone(): boolean {
  return useMedia(PHONE_QUERY);
}

/** True under 1024px (phones included). */
export function useIsNarrow(): boolean {
  return useMedia(NARROW_QUERY);
}
