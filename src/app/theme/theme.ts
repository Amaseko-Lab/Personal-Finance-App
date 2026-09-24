/**
 * Theme preference (roadmap Stage 19).
 *
 * The tokens already define both themes for the OS preference and for an
 * explicit `data-theme` on `<html>` (the explicit choice always wins). This
 * module stores the person's choice on this device and applies it. `system`
 * removes the attribute so the OS preference decides.
 */

export type ThemePreference = 'system' | 'light' | 'dark';
export const THEME_KEY = 'meridian.theme.v1';
export const THEME_OPTIONS: readonly { readonly value: ThemePreference; readonly label: string }[] = [
  { value: 'system', label: 'Match this device' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function readThemePreference(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return isThemePreference(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

export function applyThemePreference(preference: ThemePreference, root: HTMLElement = document.documentElement): void {
  if (preference === 'system') delete root.dataset.theme;
  else root.dataset.theme = preference;
}

export function saveThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, preference);
  } catch {
    // Storage unavailable: the choice still applies for this page.
  }
  applyThemePreference(preference);
}
