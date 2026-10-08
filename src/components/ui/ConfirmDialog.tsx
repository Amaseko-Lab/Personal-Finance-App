/**
 * ConfirmDialog — the one confirmation for ordinary destructive actions
 * (UX_RULES §4: destructive actions confirm up-front).
 *
 * Contract (repository Stage 16):
 *   - an `alertdialog` named by `title` and described by `children`, which
 *     must name the object and the consequence;
 *   - **Cancel has initial focus**, so Enter/Space straight after opening
 *     cancels — the destructive button is never the default;
 *   - the destructive button names the action (never just "OK") and is styled
 *     destructive as well as labelled (never colour alone);
 *   - Escape and Cancel call `onCancel` and nothing is written; focus returns
 *     to the control that opened the dialog;
 *   - `onConfirm` runs at most once per confirmation: repeated activation is
 *     ignored until the caller reports `busy` finished (failure) or closes the
 *     dialog (success). While busy the buttons are `aria-disabled` (not
 *     `disabled`), so focus is not dropped out of the dialog;
 *   - a failure stays in the dialog as an alert; `finalFocus` decides where
 *     focus lands after a confirmed deletion removed the opener.
 *
 * Specialised, stronger gates (the typed REPLACE of a backup restore) do not
 * use this component.
 */

import { useEffect, useId, useRef, type ReactElement, type ReactNode } from 'react';
import { Button } from './Button';
import { Dialog } from './Dialog';

export interface ConfirmDialogProps {
  readonly open: boolean;
  /** The question, naming the action: "Delete transaction?". */
  readonly title: string;
  /** Names the object and the consequence. */
  readonly children: ReactNode;
  /** The destructive action, e.g. "Delete transaction". */
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  readonly busy?: boolean;
  readonly error?: string | null;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly finalFocus?: () => HTMLElement | null;
}

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  busy = false,
  error = null,
  onConfirm,
  onCancel,
  finalFocus,
}: ConfirmDialogProps): ReactElement {
  const titleId = useId();
  const descriptionId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirming = useRef(false);

  // A confirmation may start again once the dialog reopens or a write ended.
  useEffect(() => {
    if (!busy) confirming.current = false;
  }, [busy, open]);

  const confirm = (): void => {
    if (busy || confirming.current) return;
    confirming.current = true;
    onConfirm();
  };

  return (
    <Dialog
      open={open}
      role="alertdialog"
      labelledBy={titleId}
      describedBy={descriptionId}
      onDismiss={onCancel}
      dismissible={!busy}
      initialFocus={cancelRef}
      {...(finalFocus !== undefined ? { finalFocus } : {})}
    >
      <h2 id={titleId} className="meridian-dialog__title">
        {title}
      </h2>
      <div id={descriptionId} className="meridian-dialog__body">
        {children}
      </div>
      {error !== null && (
        <p className="meridian-dialog__error" role="alert">
          {error}
        </p>
      )}
      <div className="meridian-dialog__actions">
        <Button
          ref={cancelRef}
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy) onCancel();
          }}
        >
          {cancelLabel}
        </Button>
        <Button variant="destructive" aria-disabled={busy || undefined} onClick={confirm}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
