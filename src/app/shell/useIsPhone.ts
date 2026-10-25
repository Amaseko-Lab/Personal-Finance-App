/**
 * True under 768px, where the shell shows the phone layout (design round 3):
 * the `MOBILE_NAV` bottom bar, the mobile home and the month picker as a
 * bottom sheet. The same breakpoint as the 48px `--tap-target` in tokens.css.
 * Without `matchMedia` (jsdom) it reads as false, the web layout.
 */

import { useSyncExternalStore } from 'react';

// shortcut: width only, so an Android tablet at 768px or wider gets the web bar; add isNativeApp() if that matters.
export const PHONE_QUERY = '(max-width: 767px)';

function media(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_QUERY) : null;
}

function subscribe(onChange: () => void): () => void {
  const list = media();
  list?.addEventListener('change', onChange);
  return () => list?.removeEventListener('change', onChange);
}

export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => media()?.matches ?? false, () => false);
}
