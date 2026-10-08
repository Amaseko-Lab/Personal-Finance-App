/**
 * Focus-management helpers shared by forms, inline editors and dialogs.
 *
 * The contract (UX_RULES §1, repository Stage 16):
 *   - opening an editor moves focus to its first field;
 *   - a failed submit moves focus to the first invalid field, else to the
 *     form's error summary;
 *   - closing an editor/panel/dialog returns focus to the control that opened
 *     it, or — when that control is gone — to a stated fallback, never to
 *     `<body>`.
 * Nothing here decides what is valid; callers mark fields with
 * `aria-invalid="true"` through the Field primitives.
 */

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

const FIELD_SELECTOR = [
  'input:not([type="hidden"]):not(:disabled)',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
].join(', ');

/** The last-resort focus target: the page's main region (`tabIndex=-1`). */
export function mainContent(): HTMLElement | null {
  return document.getElementById('main-content');
}

/** Focus the first enabled form control inside `container`. */
export function focusFirstField(container: HTMLElement | null): boolean {
  const field = container?.querySelector<HTMLElement>(FIELD_SELECTOR) ?? null;
  if (field === null) return false;
  field.focus();
  return true;
}

/**
 * Focus the first `aria-invalid="true"` control inside `container`; when the
 * failure is not tied to a field, focus `summary` (an error note that has
 * `tabIndex=-1`). Returns whether anything received focus.
 */
export function focusFirstInvalid(container: HTMLElement | null, summary?: HTMLElement | null): boolean {
  const invalid = container?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? null;
  const target = invalid ?? summary ?? null;
  if (target === null) return false;
  target.focus();
  return true;
}

/**
 * Focus the first invalid field (or `summary`) after each failed submit.
 * Call `reportFailure()` from the submit handler; the focus move happens
 * after React has committed the error state, so `aria-invalid` is in place.
 */
export function useFocusInvalidOnFailure(
  container: RefObject<HTMLElement | null>,
  summary?: RefObject<HTMLElement | null>,
): () => void {
  const [failures, setFailures] = useState(0);
  useEffect(() => {
    if (failures === 0) return;
    focusFirstInvalid(container.current, summary?.current ?? null);
  }, [failures, container, summary]);
  return useCallback(() => setFailures((count) => count + 1), []);
}

/** Focus the first field of an editor when it mounts (i.e. when it opens). */
export function useFocusFirstFieldOnMount(container: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    focusFirstField(container.current);
  }, [container]);
}

/** Focus an element (a panel or status with `tabIndex=-1`) when it mounts. */
export function useFocusOnMount(target: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    target.current?.focus();
  }, [target]);
}

export interface ReturnFocus {
  /** Remember the control that is opening an editor/panel (the active element). */
  readonly capture: () => void;
  /**
   * Return focus to the remembered control if it is still in the document;
   * otherwise to `fallback()`, then to the main region. The move happens in an
   * effect, after React has committed the close in the same update — so the
   * closing UI has already left the DOM and the fallback already exists.
   */
  readonly restore: (fallback?: () => HTMLElement | null) => void;
}

export function useReturnFocus(): ReturnFocus {
  const opener = useRef<HTMLElement | null>(null);
  const [request, setRequest] = useState<{ readonly fallback?: () => HTMLElement | null } | null>(null);

  useEffect(() => {
    if (request === null) return;
    const target = opener.current;
    opener.current = null;
    if (target !== null && target.isConnected) target.focus();
    else (request.fallback?.() ?? mainContent())?.focus();
    setRequest(null);
  }, [request]);

  const capture = useCallback(() => {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }, []);
  const restore = useCallback((fallback?: () => HTMLElement | null) => {
    setRequest(fallback === undefined ? {} : { fallback });
  }, []);
  return { capture, restore };
}
