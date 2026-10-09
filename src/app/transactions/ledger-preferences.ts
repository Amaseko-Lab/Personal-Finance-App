/**
 * Ledger UI preferences.
 *
 * Single-key shortcuts (`j`, `k`, `x`, `n`, `/`, `?`) must be possible to turn
 * off (WCAG 2.1.4 Character Key Shortcuts): speech-input users dictate words
 * whose letters would otherwise fire them. The choice is a UI preference in
 * `localStorage` — never financial data — and every access is guarded: an
 * unavailable store simply means the default (on).
 */

export const SINGLE_KEY_SHORTCUTS_KEY = 'meridian.ledger.singleKeyShortcuts.v1';

/** Whether single-key shortcuts are on. Default: on. */
export function loadSingleKeyShortcuts(): boolean {
  try {
    return localStorage.getItem(SINGLE_KEY_SHORTCUTS_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Remember the choice; returns false when the preference store is unavailable. */
export function saveSingleKeyShortcuts(enabled: boolean): boolean {
  try {
    localStorage.setItem(SINGLE_KEY_SHORTCUTS_KEY, enabled ? 'on' : 'off');
    return true;
  } catch {
    return false;
  }
}
