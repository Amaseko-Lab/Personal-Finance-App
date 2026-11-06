/**
 * IconButton and InfoTip — the icon-only controls of the phone declutter
 * (issue 139).
 *
 * IconButton: a ghost Button showing a lucide icon. The words it replaces
 * stay as its accessible name, and a Tooltip shows them on desktop hover or
 * focus. A 44px target (48px under 768px), with the Button's own focus ring.
 *
 * InfoTip: an Info IconButton that shows a note in place, for text that must
 * stay reachable (privacy, data safety) but is too long to show at once. The
 * note opens inline rather than in a Popover: a Popover portals to <body>,
 * which a native modal <dialog> (the receipt, import and capture sheets)
 * makes inert.
 */

import { forwardRef, useId, useState, type ReactElement, type ReactNode } from 'react';
import { Info, type LucideIcon } from 'lucide-react';
import { Button, type ButtonProps } from './Button';
import { Tooltip } from './Tooltip';
import './IconButton.css';

export interface IconButtonProps extends Omit<ButtonProps, 'children' | 'aria-label'> {
  readonly icon: LucideIcon;
  /** The accessible name: the words the icon replaces. */
  readonly label: string;
  /** Tooltip text when it should be shorter than the name ("Edit" for "Edit Daily"). */
  readonly tip?: string;
  /** Short visible text after the icon, such as a count or one word. */
  readonly text?: ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, tip = label, text, variant = 'ghost', className, ...rest },
  ref,
): ReactElement {
  return (
    <Tooltip content={tip}>
      <Button ref={ref} variant={variant} aria-label={label}
        className={className === undefined ? 'meridian-icon-btn' : `meridian-icon-btn ${className}`} {...rest}>
        <Icon size={22} aria-hidden={true} />
        {text}
      </Button>
    </Tooltip>
  );
});

/** An Info button; tapping it shows `children` in place, as a full-width note under its row. */
export function InfoTip({ label, children }: { readonly label: string; readonly children: ReactNode }): ReactElement {
  const noteId = useId();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton icon={Info} label={`About ${label}`} aria-expanded={open} {...(open ? { 'aria-controls': noteId } : {})}
        onClick={() => setOpen((value) => !value)} />
      {open && <p id={noteId} role="note" className="meridian-info-note">{children}</p>}
    </>
  );
}
