/**
 * InlineSheet — a bottom sheet drawn inside an open `Dialog`.
 *
 * `Drawer` portals to <body>, which a modal <dialog> makes inert, so a sheet
 * that opens from inside a dialog (the category picker on Transaction details,
 * the field editors on the purchase review) is drawn here instead, in the
 * dialog's own top layer. It is a modal dialog of its own: named by its
 * title, focus moves to the title on open and back to the opener on close,
 * Escape, Android Back and a tap on the scrim close it, and the caller marks
 * the rest of the dialog `inert` while it is open.
 */

import { useEffect, useId, useRef, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { useOverlayBack } from './overlayBack';
import './Popover.css'; // the shared fade keyframes
import './InlineSheet.css';

export interface InlineSheetProps {
  readonly title: string;
  /** One line under the title, e.g. where a pre-filled value came from. */
  readonly note?: string | undefined;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

export function InlineSheet({ title, note, onClose, children }: InlineSheetProps): ReactElement {
  const titleId = useId();
  const noteId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  useOverlayBack(true, onClose);
  useEffect(() => {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    heading.current?.focus();
    return () => {
      const target = opener.current;
      // The opener is still there after a pick (e.g. the row it changed): give focus back.
      if (target !== null && target.isConnected) requestAnimationFrame(() => { if (target.isConnected) target.focus(); });
    };
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Escape') return;
    // Close only the sheet, not the dialog around it.
    event.stopPropagation();
    event.preventDefault();
    onClose();
  };
  return (
    <div className="meridian-inline-sheet">
      <button type="button" className="meridian-inline-sheet__scrim" aria-label={`Close ${title}`} tabIndex={-1} onClick={onClose} />
      <section role="dialog" aria-modal="true" aria-labelledby={titleId} {...(note !== undefined ? { 'aria-describedby': noteId } : {})}
        className="meridian-inline-sheet__panel" onKeyDown={onKeyDown}>
        <span className="meridian-inline-sheet__handle" aria-hidden="true" />
        <h2 id={titleId} ref={heading} tabIndex={-1} className="meridian-inline-sheet__title">{title}</h2>
        {note !== undefined && <p id={noteId} className="meridian-inline-sheet__note">{note}</p>}
        <div className="meridian-inline-sheet__body">{children}</div>
      </section>
    </div>
  );
}

export interface SheetOption {
  readonly id: string;
  readonly label: string;
  readonly hint?: string | undefined;
  /** Drawn before the label, e.g. a category's colour dot. */
  readonly lead?: ReactNode;
}

/** A one-tap list of choices for an InlineSheet; the current one is marked and announced as pressed. */
export function SheetOptions({ options, selected, onPick, label }: {
  readonly options: readonly SheetOption[];
  readonly selected: string | undefined;
  readonly onPick: (id: string) => void;
  readonly label: string;
}): ReactElement {
  return (
    <ul className="meridian-sheet-options" aria-label={label}>
      {options.map((o) => (
        <li key={o.id}>
          <button type="button" className="meridian-sheet-options__item m-press" aria-pressed={o.id === selected} onClick={() => onPick(o.id)}>
            {o.lead}
            <span className="meridian-sheet-options__label">{o.label}{o.hint !== undefined && <small>{o.hint}</small>}</span>
            {o.id === selected && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>}
          </button>
        </li>
      ))}
    </ul>
  );
}
