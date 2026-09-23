/**
 * ConfirmDialog — the accessible confirmation for destructive actions.
 *
 * Replaces `window.confirm`, which cannot be styled, names no consequence
 * beyond a string, and returns focus unpredictably. Contract:
 *   - `role="alertdialog"` + `aria-modal`, labelled by its title and described
 *     by its consequence text;
 *   - on open, focus lands on the SAFE action (Cancel) — a stray Enter never
 *     deletes;
 *   - Tab / Shift+Tab stay inside the dialog; Escape and the backdrop cancel;
 *   - on cancel, focus returns to the element that opened it; on confirm (which
 *     usually deletes the opener's row) it moves to the main content region.
 *
 * `useConfirm()` keeps call sites as simple as the native API:
 *   `if (!(await confirm({ title, description, confirmLabel }))) return;`
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { Button } from './Button';
import { focusFallback } from './useEditorFocus';
import './ConfirmDialog.css';

export interface ConfirmOptions {
  readonly title: string;
  /** The consequence, stated plainly (what is removed, what is kept). */
  readonly description: string;
  /** The destructive action's label, e.g. "Delete transaction". */
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
}

export interface ConfirmDialogProps extends ConfirmOptions {
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
}: ConfirmDialogProps): ReactElement {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
      return;
    }
    if (event.key !== 'Tab' || dialogRef.current === null) return;
    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled])'),
    );
    if (focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="meridian-confirm" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div
        ref={dialogRef}
        className="meridian-confirm__dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="meridian-confirm__title">{title}</h2>
        <p id={descriptionId} className="meridian-confirm__description">{description}</p>
        <div className="meridian-confirm__actions">
          <Button ref={cancelRef} onClick={onCancel}>{cancelLabel}</Button>
          <Button variant="destructive" onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}

interface PendingConfirm extends ConfirmOptions {
  readonly resolve: (confirmed: boolean) => void;
  readonly returnFocus: HTMLElement | null;
}

/**
 * Promise-based confirmation. Render `dialog` once in the component; call
 * `confirm(options)` from any handler. Resolves `true` only on the explicit
 * destructive action.
 */
export function useConfirm(): {
  readonly confirm: (options: ConfirmOptions) => Promise<boolean>;
  readonly dialog: ReactElement | null;
} {
  const [pending, setPending] = useState<PendingConfirm | null>(null);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        const active = document.activeElement;
        setPending({ ...options, resolve, returnFocus: active instanceof HTMLElement ? active : null });
      }),
    [],
  );

  const settle = (confirmed: boolean): void => {
    if (pending === null) return;
    setPending(null);
    pending.resolve(confirmed);
    const opener = pending.returnFocus;
    // Restore focus after the dialog unmounts. A cancel returns to the opener.
    // A confirmed delete usually removes the opener's row, so focus goes to
    // the stable main region instead of being dropped on <body>.
    queueMicrotask(() => focusFallback(confirmed ? null : opener));
  };

  const dialog =
    pending === null ? null : (
      <ConfirmDialog
        title={pending.title}
        description={pending.description}
        confirmLabel={pending.confirmLabel}
        {...(pending.cancelLabel !== undefined ? { cancelLabel: pending.cancelLabel } : {})}
        onConfirm={() => settle(true)}
        onCancel={() => settle(false)}
      />
    );

  return { confirm, dialog };
}
