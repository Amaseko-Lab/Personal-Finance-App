/**
 * Ledger keyboard shortcuts (UX_RULES "keyboard shortcuts for heavy daily
 * paths"). One `keydown` listener on the document, only while the ledger is
 * mounted.
 *
 * A shortcut never fires:
 *   - while typing — the key's target is a text field, select, textarea,
 *     contenteditable or combobox (a checkbox or button is not typing);
 *   - while any dialog is open, or the inline editor is (`blocked`);
 *   - for an IME composition or an event something else already handled;
 *   - with Ctrl/Cmd/Alt held, except Ctrl/Cmd+Z (Undo);
 *   - for character keys, when the user turned single-key shortcuts off
 *     (WCAG 2.1.4). Escape, Delete and Ctrl/Cmd+Z are not character keys and stay on.
 *
 * Row movement focuses the row's payee button: the "active row" is simply the
 * row holding DOM focus (`tr:focus-within`), so there is no roving tabindex and
 * the Tab order is unchanged.
 */

import { useEffect, useRef } from 'react';

export interface LedgerShortcutHandlers {
  /** `/` */
  readonly focusSearch: () => void;
  /** `n` */
  readonly addTransaction: () => void;
  /** `x` on a focused row */
  readonly toggleRow: (transactionId: string) => void;
  /** `e` on a focused row */
  readonly editRow: (transactionId: string) => void;
  /** Delete on a focused row (a non-character key, so it ignores the single-key switch). */
  readonly deleteRow: (transactionId: string) => void;
  /** Escape: returns true when it did something (a selection was cleared). */
  readonly escape: () => boolean;
  /** Ctrl/Cmd+Z: returns true when there was something to undo. */
  readonly undo: () => boolean;
  /** `?` */
  readonly openHelp: () => void;
}

export interface LedgerShortcutOptions {
  /** Single-key (character) shortcuts on. */
  readonly singleKey: boolean;
  /** The inline editor is open. */
  readonly blocked: boolean;
  /** The ledger's `<tbody>`, whose rows carry `data-ledger-row`. */
  readonly rows: () => HTMLElement | null;
}

const NON_TYPING_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file', 'range', 'color']);

/** True when a key press at `target` is someone typing. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !NON_TYPING_INPUTS.has(target.type);
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target.isContentEditable || target.closest('[contenteditable=""], [contenteditable="true"]') !== null) return true;
  return target.closest('[role="combobox"]') !== null;
}

function rowElements(body: HTMLElement | null): HTMLElement[] {
  return body === null ? [] : [...body.querySelectorAll<HTMLElement>('tr[data-ledger-row]')];
}

function focusRow(row: HTMLElement | undefined): void {
  const target = row?.querySelector<HTMLElement>('[data-row-focus]');
  if (target === null || target === undefined) return;
  target.focus();
  target.closest('tr')?.scrollIntoView?.({ block: 'nearest' });
}

export function useLedgerShortcuts(handlers: LedgerShortcutHandlers, options: LedgerShortcutOptions): void {
  // Latest values, read from one stable listener.
  const latest = useRef({ handlers, options });
  latest.current = { handlers, options };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const { handlers: h, options: o } = latest.current;
      if (event.defaultPrevented || event.isComposing) return;
      if (o.blocked || document.querySelector('dialog[open]') !== null) return;
      if (isTypingTarget(event.target)) return;

      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'z') {
        if (h.undo()) event.preventDefault();
        return;
      }
      if (modifier || event.altKey) return;

      if (event.key === 'Escape') {
        if (h.escape()) event.preventDefault();
        return;
      }
      const activeRow = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('tr[data-ledger-row]') ?? null;
      if (event.key === 'Delete') {
        // Only from the row's own button (on its checkbox a selection may be meant), and once per press.
        const onRowButton = (document.activeElement as HTMLElement | null)?.matches('[data-row-focus]') === true;
        const id = onRowButton ? activeRow?.dataset.ledgerRow : undefined;
        if (id === undefined || event.repeat) return;
        h.deleteRow(id);
        event.preventDefault();
        return;
      }
      if (!o.singleKey) return;

      const rows = rowElements(o.rows());
      const index = activeRow !== null ? rows.indexOf(activeRow) : -1;
      const activeId = activeRow?.dataset.ledgerRow;

      switch (event.key) {
        case '/':
          h.focusSearch();
          break;
        case 'n':
          h.addTransaction();
          break;
        case '?':
          h.openHelp();
          break;
        case 'j':
          if (rows.length === 0) return;
          focusRow(index < 0 ? rows[0] : rows[Math.min(index + 1, rows.length - 1)]);
          break;
        case 'k':
          if (rows.length === 0) return;
          focusRow(index < 0 ? rows[0] : rows[Math.max(index - 1, 0)]);
          break;
        case 'x':
          if (activeId === undefined) return;
          h.toggleRow(activeId);
          break;
        case 'e':
          if (activeId === undefined) return;
          h.editRow(activeId);
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}
