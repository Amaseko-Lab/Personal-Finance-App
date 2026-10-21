/**
 * Popover — a non-modal raised panel anchored to its trigger, on
 * `@radix-ui/react-popover`.
 *
 * Radix gives the behaviour: the trigger carries `aria-expanded` and
 * `aria-controls`, the panel is a named `dialog`, focus moves into it on open,
 * Escape and a click outside close it, and focus returns to the trigger.
 * This wrapper only adds the Meridian surface, motion and a required name.
 *
 * Use `PopoverTrigger asChild` around a `Button`.
 */

import * as RadixPopover from '@radix-ui/react-popover';
import { forwardRef, type ReactElement } from 'react';
import './Popover.css';

export const Popover = RadixPopover.Root;
export const PopoverTrigger = RadixPopover.Trigger;
export const PopoverClose = RadixPopover.Close;

type ContentProps = Omit<RadixPopover.PopoverContentProps, 'aria-label' | 'aria-labelledby'>;

/** A popover panel is always named: by a heading inside it, or by an explicit label. */
export type PopoverContentProps = ContentProps &
  (
    | { /** Id of the heading inside the panel that names it. */ readonly labelledBy: string; readonly label?: undefined }
    | { /** Accessible name of the panel. */ readonly label: string; readonly labelledBy?: undefined }
  );

export const PopoverContent = /* @__PURE__ */ forwardRef<HTMLDivElement, PopoverContentProps>(function PopoverContent(
  { label, labelledBy, className, sideOffset = 6, collisionPadding = 16, ...rest },
  ref,
): ReactElement {
  return (
    <RadixPopover.Portal>
      <RadixPopover.Content
        ref={ref}
        aria-label={label}
        aria-labelledby={labelledBy}
        className={className === undefined ? 'meridian-popover' : `meridian-popover ${className}`}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        {...rest}
      />
    </RadixPopover.Portal>
  );
});
