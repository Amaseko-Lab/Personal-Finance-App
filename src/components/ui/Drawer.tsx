/**
 * Drawer — a modal bottom sheet, on `vaul` (itself on Radix Dialog). For the
 * mobile month picker, the More sheet and the add and scan sheets.
 *
 * Radix gives the dialog behaviour: it is named by its title, focus moves
 * into it and stays there, Escape or a tap on the backdrop closes it, and
 * focus returns to the control that opened it. vaul adds drag-to-dismiss.
 * vaul's own CSS is not loaded (the CSP blocks it, see inline-style-guard);
 * the rules it needs are in Drawer.css.
 *
 * Controlled: the caller owns `open` and opens it from its own button.
 */

import { useRef, type ReactElement, type ReactNode } from 'react';
import { Drawer as Vaul } from 'vaul';
import { mainContent } from './focus';
import { useOverlayBack } from './overlayBack';
import './Popover.css'; // the shared fade keyframes
import './Drawer.css';

export interface DrawerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Heading that names the sheet. */
  readonly title: string;
  /** Keep the title for screen readers only, when the sheet's opener already says it. */
  readonly hideTitle?: boolean;
  readonly description?: string | undefined;
  readonly children: ReactNode;
}

export function Drawer({ open, onOpenChange, title, hideTitle = false, description, children }: DrawerProps): ReactElement {
  // There is no vaul Trigger (the caller opens it), so remember the opener for focus on close.
  const opener = useRef<HTMLElement | null>(null);
  // Android Back closes the topmost sheet.
  useOverlayBack(open, () => onOpenChange(false));
  return (
    // vaul leaves focus outside the sheet unless `autoFocus` is set.
    <Vaul.Root open={open} onOpenChange={onOpenChange} autoFocus>
      <Vaul.Portal>
        <Vaul.Overlay className="meridian-drawer-overlay" />
        {/* Without a description, say so explicitly so Radix does not point aria-describedby at nothing. */}
        <Vaul.Content
          className="meridian-drawer"
          {...(description === undefined ? { 'aria-describedby': undefined } : {})}
          onOpenAutoFocus={() => {
            const active = document.activeElement;
            opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // Focus already moved on, e.g. to the new page after a link in the sheet: leave it there.
            const active = document.activeElement;
            if (active instanceof HTMLElement && active !== document.body && active.isConnected && !active.closest('.meridian-drawer')) {
              opener.current = null;
              return;
            }
            const target = opener.current !== null && opener.current.isConnected ? opener.current : mainContent();
            opener.current = null;
            target?.focus();
          }}
        >
          <div className="meridian-drawer__handle" aria-hidden="true" />
          <Vaul.Title className={hideTitle ? 'meridian-visually-hidden' : 'meridian-drawer__title'}>{title}</Vaul.Title>
          {description !== undefined && <Vaul.Description className="meridian-drawer__description">{description}</Vaul.Description>}
          <div className="meridian-drawer__body">{children}</div>
        </Vaul.Content>
      </Vaul.Portal>
    </Vaul.Root>
  );
}
