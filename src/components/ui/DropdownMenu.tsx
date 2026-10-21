/**
 * DropdownMenu — a menu of actions behind a button, on
 * `@radix-ui/react-dropdown-menu`.
 *
 * Radix gives the WAI-ARIA menu button pattern: Enter, Space or Arrow Down
 * opens the menu with focus on an item, arrow keys and typeahead move through
 * the items, Escape closes it and focus returns to the trigger. This wrapper
 * adds the Meridian surface, motion and a destructive item tone.
 *
 * Use `DropdownMenuTrigger asChild` around a `Button`.
 */

import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { forwardRef, type ReactElement } from 'react';
import './Popover.css';
import './DropdownMenu.css';

/**
 * Not modal: Radix's modal mode hides the rest of the page with `aria-hidden`
 * while it stays focusable (axe: aria-hidden-focus). A menu still closes on
 * Escape, Tab or a click outside, and returns focus to its trigger.
 */
export function DropdownMenu({ modal = false, ...rest }: RadixMenu.DropdownMenuProps): ReactElement {
  return <RadixMenu.Root modal={modal} {...rest} />;
}

export const DropdownMenuTrigger = RadixMenu.Trigger;

export const DropdownMenuContent = /* @__PURE__ */ forwardRef<HTMLDivElement, RadixMenu.DropdownMenuContentProps>(function DropdownMenuContent(
  { className, sideOffset = 6, collisionPadding = 16, ...rest },
  ref,
): ReactElement {
  return (
    <RadixMenu.Portal>
      <RadixMenu.Content
        ref={ref}
        className={className === undefined ? 'meridian-menu' : `meridian-menu ${className}`}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        {...rest}
      />
    </RadixMenu.Portal>
  );
});

export interface DropdownMenuItemProps extends RadixMenu.DropdownMenuItemProps {
  /** `destructive` for an item that deletes or discards. */
  readonly tone?: 'default' | 'destructive';
}

export const DropdownMenuItem = /* @__PURE__ */ forwardRef<HTMLDivElement, DropdownMenuItemProps>(function DropdownMenuItem(
  { tone = 'default', className, ...rest },
  ref,
): ReactElement {
  const classes = ['meridian-menu__item'];
  if (tone === 'destructive') classes.push('meridian-menu__item--destructive');
  if (className !== undefined) classes.push(className);
  return <RadixMenu.Item ref={ref} className={classes.join(' ')} {...rest} />;
});

export function DropdownMenuSeparator(): ReactElement {
  return <RadixMenu.Separator className="meridian-menu__separator" />;
}
