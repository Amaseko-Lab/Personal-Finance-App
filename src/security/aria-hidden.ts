/**
 * Wrapper for `aria-hidden` (1.2.x), aliased by `inlineStyleGuardPlugin` for
 * the Radix primitives (Select, Dialog under the Drawer, modal menus and
 * popovers).
 *
 * Radix calls `hideOthers` while a modal surface is open: everything outside
 * it gets `aria-hidden`, but stays focusable and clickable, which axe reports
 * as aria-hidden-focus (serious). This version also makes exactly those
 * hidden nodes `inert`, so the page behind really is out of reach, and undoes
 * both on close. `hideOthers` leaves live regions (toasts, the month label)
 * uncovered, so nothing inert contains one.
 */

import { hideOthers as hideOthersOnly } from 'aria-hidden/dist/es2015/index.js';

export { inertOthers, supportsInert, suppressOthers } from 'aria-hidden/dist/es2015/index.js';

type Undo = () => void;

export function hideOthers(originalTarget: Element | Element[], parentNode?: HTMLElement, markerName = 'data-aria-hidden'): Undo {
  const undoHide = hideOthersOnly(originalTarget, parentNode, markerName);
  const first = Array.isArray(originalTarget) ? originalTarget[0] : originalTarget;
  const root = parentNode ?? first?.ownerDocument.body;
  const madeInert: Element[] = [];
  root?.querySelectorAll(`[${markerName}]`).forEach((node) => {
    if (node.hasAttribute('inert')) return;
    node.setAttribute('inert', '');
    madeInert.push(node);
  });
  return () => {
    for (const node of madeInert) node.removeAttribute('inert');
    undoHide();
  };
}
