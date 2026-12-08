/**
 * Accent colour preference (design round 3).
 *
 * The person picks the accent that colours buttons, links, the selected page
 * and goal progress. Money colours never change with it. The values live in
 * `tokens.css` as `:root[data-accent='…']` blocks; this module stores the
 * choice on this device only (not in backups or sync, no schema change) and
 * applies it as `data-accent` on `<html>`. Indigo (the Meridian design
 * system's own accent) is the default, so it stores nothing and removes the
 * attribute.
 */

export type AccentPreference = 'indigo' | 'mint' | 'sky' | 'iris' | 'rose' | 'lime' | 'brass';
export const ACCENT_KEY = 'meridian.accent.v1';
export const DEFAULT_ACCENT: AccentPreference = 'indigo';

/** Each option's own colour is the token `--c-accent-<value>` in tokens.css (the picker draws its swatch from it). */
export const ACCENT_OPTIONS: readonly { readonly value: AccentPreference; readonly label: string }[] = [
  { value: 'indigo', label: 'Indigo' },
  { value: 'mint', label: 'Mint' },
  { value: 'sky', label: 'Sky' },
  { value: 'iris', label: 'Iris' },
  { value: 'rose', label: 'Rose' },
  { value: 'lime', label: 'Lime' },
  { value: 'brass', label: 'Brass' },
];

export function isAccentPreference(value: unknown): value is AccentPreference {
  return value === 'indigo' || value === 'mint' || value === 'sky' || value === 'iris' || value === 'rose' || value === 'lime' || value === 'brass';
}

export function readAccentPreference(): AccentPreference {
  try {
    const value = localStorage.getItem(ACCENT_KEY);
    return isAccentPreference(value) ? value : DEFAULT_ACCENT;
  } catch {
    return DEFAULT_ACCENT;
  }
}

export function applyAccentPreference(preference: AccentPreference, root: HTMLElement = document.documentElement): void {
  if (preference === DEFAULT_ACCENT) delete root.dataset.accent;
  else root.dataset.accent = preference;
}

export function saveAccentPreference(preference: AccentPreference): void {
  try {
    if (preference === DEFAULT_ACCENT) localStorage.removeItem(ACCENT_KEY);
    else localStorage.setItem(ACCENT_KEY, preference);
  } catch {
    // Storage unavailable: the choice still applies for this page.
  }
  applyAccentPreference(preference);
}
