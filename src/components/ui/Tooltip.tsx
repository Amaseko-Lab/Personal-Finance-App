/**
 * Tooltip — a short visual label on hover or keyboard focus, on
 * `@radix-ui/react-tooltip`. For icon-only buttons and chart points on web.
 *
 * A tooltip is a visual aid, not the accessible name: an icon-only button
 * still needs its own `aria-label`. Radix links the open tooltip to the
 * trigger with `aria-describedby`, and Escape closes it. Touch screens never
 * show it, so nothing may depend on it.
 *
 * The child must be one element that accepts a ref (e.g. `Button`).
 */

import * as RadixTooltip from '@radix-ui/react-tooltip';
import type { ReactElement } from 'react';
import './Popover.css';
import './Tooltip.css';

export interface TooltipProps {
  readonly content: string;
  readonly children: ReactElement;
  readonly side?: 'top' | 'right' | 'bottom' | 'left';
}

export function Tooltip({ content, children, side = 'top' }: TooltipProps): ReactElement {
  return (
    <RadixTooltip.Provider delayDuration={300}>
      <RadixTooltip.Root>
        <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
        <RadixTooltip.Portal>
          <RadixTooltip.Content className="meridian-tooltip" side={side} sideOffset={6} collisionPadding={16}>
            {content}
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  );
}
