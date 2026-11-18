/**
 * Dialog — the modal surface primitive, on the native `<dialog>` element.
 *
 * `showModal()` gives real modality in every supported engine: the dialog is
 * in the top layer, everything behind it is inert (no pointer, keyboard or
 * assistive-technology interaction), and Tab stays inside it. No dependency.
 *
 * Behaviour contract (UX_RULES §1/§3, repository Stage 16):
 *   - named by a heading the caller renders (`labelledBy`) or, where an
 *     established accessible name must be kept, by `label`; optionally
 *     described (`describedBy`); `role` is `dialog` or `alertdialog`;
 *   - on open it remembers the opener and focuses `initialFocus` (else its
 *     first focusable control, else itself);
 *   - Escape and platform close requests call `onDismiss` — unless
 *     `dismissible` is false (e.g. while a write is in flight);
 *   - on close focus goes to `finalFocus()` when it returns an element, else
 *     back to the opener if it is still in the document, else to `main`.
 *
 * Where `showModal` is missing (jsdom, very old engines) it falls back to the
 * `open` attribute with the same focus and Escape handling.
 */

import {
  useEffect,
  useRef,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import { mainContent } from './focus';
import { useOverlayBack } from './overlayBack';
import './Dialog.css';

interface DialogBaseProps {
  readonly open: boolean;
  /** Id of the element inside the dialog that describes it. */
  readonly describedBy?: string;
  readonly role?: 'dialog' | 'alertdialog';
  /** Escape / platform close request. */
  readonly onDismiss: () => void;
  /** False while dismissal must not happen (e.g. a write is in flight). */
  readonly dismissible?: boolean;
  readonly initialFocus?: RefObject<HTMLElement | null>;
  /** Where focus goes on close when the opener is no longer the right place. */
  readonly finalFocus?: () => HTMLElement | null;
  /**
   * Replaces the default `meridian-dialog` surface class, for a surface that
   * keeps its own established geometry (the Import CSV sheet).
   */
  readonly className?: string;
  readonly children: ReactNode;
}

/** A dialog is always named: by a heading inside it, or by an explicit label. */
export type DialogProps = DialogBaseProps &
  (
    | { /** Id of the heading inside the dialog that names it. */ readonly labelledBy: string; readonly label?: undefined }
    | { /** Accessible name, when the visible heading is shorter. */ readonly label: string; readonly labelledBy?: undefined }
  );

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

// A set makes acquisition/release idempotent, including StrictMode cleanup.
// Closing one modal must not unlock the page behind another modal.
const scrollLocks = new Set<HTMLDialogElement>();

function lockScroll(dialog: HTMLDialogElement): void {
  scrollLocks.add(dialog);
  document.documentElement.classList.add('meridian-dialog-open');
}

function unlockScroll(dialog: HTMLDialogElement): void {
  if (scrollLocks.delete(dialog) && scrollLocks.size === 0) {
    document.documentElement.classList.remove('meridian-dialog-open');
  }
}

function show(dialog: HTMLDialogElement): void {
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

function hide(dialog: HTMLDialogElement): void {
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

export function Dialog({
  open,
  labelledBy,
  label,
  describedBy,
  role = 'dialog',
  onDismiss,
  dismissible = true,
  initialFocus,
  finalFocus,
  className,
  children,
}: DialogProps): ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  // Latest callbacks, read from effects/listeners without re-running them.
  const latest = useRef({ onDismiss, dismissible, finalFocus, open });
  latest.current = { onDismiss, dismissible, finalFocus, open };
  // Android Back closes the topmost overlay (a no-op while it must not be dismissed).
  useOverlayBack(open, () => {
    if (latest.current.dismissible) latest.current.onDismiss();
  });

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (open && !dialog.hasAttribute('open')) {
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
      show(dialog);
      lockScroll(dialog);
      const target = initialFocus?.current ?? dialog.querySelector<HTMLElement>(FOCUSABLE) ?? dialog;
      target.focus();
    } else if (!open && dialog.hasAttribute('open')) {
      hide(dialog);
      unlockScroll(dialog);
      const target =
        latest.current.finalFocus?.() ??
        (opener.current !== null && opener.current.isConnected ? opener.current : null) ??
        mainContent();
      opener.current = null;
      target?.focus();
    }
  }, [open, initialFocus]);

  // Unmounted while open (e.g. a route change): leave nothing modal behind.
  useEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog !== null && dialog.hasAttribute('open')) hide(dialog);
      if (dialog !== null) unlockScroll(dialog);
    };
  }, []);

  const requestDismiss = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (latest.current.dismissible) latest.current.onDismiss();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>): void => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      requestDismiss(event);
    }
  };

  return (
    <dialog
      ref={ref}
      className={className ?? 'meridian-dialog'}
      role={role === 'alertdialog' ? 'alertdialog' : undefined}
      // Named only while open: a closed dialog stays in the DOM (so it can be
      // shown modally) but must not answer to its label in the meantime.
      aria-labelledby={open ? labelledBy : undefined}
      aria-label={open ? label : undefined}
      aria-describedby={open ? describedBy : undefined}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      // A platform close request that bypassed keydown (e.g. a back gesture).
      onCancel={requestDismiss}
      onClose={() => {
        const dialog = ref.current;
        // Native close events are queued: a previous close may arrive after
        // this element reopened (including StrictMode's effect replay).
        if (dialog === null || dialog.open) return;
        unlockScroll(dialog);
        // Closed by the browser while the app still considers it open.
        if (latest.current.open && latest.current.dismissible) latest.current.onDismiss();
      }}
    >
      {open ? children : null}
    </dialog>
  );
}
