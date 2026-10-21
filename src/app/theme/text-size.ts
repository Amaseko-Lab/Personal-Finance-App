/**
 * Text size preference (design round 3, approved 2026-10-18).
 *
 * Small, Medium (default), Large and Extra large give a 15 / 17 / 19 / 21px
 * body. The choice is stored on this device only (not in backups or sync, no
 * schema change) and applied as `data-text-size` on `<html>`; `tokens.css`
 * turns it into one `--font-scale` that every `--font-size-*` token
 * multiplies, so the whole type ladder moves together. Spacing, radii and
 * touch targets do not scale, and nothing renders under 14px. Medium is the
 * default, so it stores nothing and removes the attribute.
 */

export type TextSizePreference = 's' | 'm' | 'l' | 'xl';
export const TEXT_SIZE_KEY = 'meridian.textsize.v1';
export const DEFAULT_TEXT_SIZE: TextSizePreference = 'm';

/** `bodyPx` is what the option renders its own label at, and the body size it gives. */
export const TEXT_SIZE_OPTIONS: readonly { readonly value: TextSizePreference; readonly label: string; readonly bodyPx: number }[] = [
  { value: 's', label: 'Small', bodyPx: 15 },
  { value: 'm', label: 'Medium', bodyPx: 17 },
  { value: 'l', label: 'Large', bodyPx: 19 },
  { value: 'xl', label: 'Extra large', bodyPx: 21 },
];

export function isTextSizePreference(value: unknown): value is TextSizePreference {
  return value === 's' || value === 'm' || value === 'l' || value === 'xl';
}

export function readTextSizePreference(): TextSizePreference {
  try {
    const value = localStorage.getItem(TEXT_SIZE_KEY);
    return isTextSizePreference(value) ? value : DEFAULT_TEXT_SIZE;
  } catch {
    return DEFAULT_TEXT_SIZE;
  }
}

export function applyTextSizePreference(preference: TextSizePreference, root: HTMLElement = document.documentElement): void {
  if (preference === DEFAULT_TEXT_SIZE) delete root.dataset.textSize;
  else root.dataset.textSize = preference;
}

export function saveTextSizePreference(preference: TextSizePreference): void {
  try {
    if (preference === DEFAULT_TEXT_SIZE) localStorage.removeItem(TEXT_SIZE_KEY);
    else localStorage.setItem(TEXT_SIZE_KEY, preference);
  } catch {
    // Storage unavailable: the choice still applies for this page.
  }
  applyTextSizePreference(preference);
}
