/**
 * ScrollRegion — a wrapper for content that may be wider than its box (a data
 * table on a phone, or at a larger text size).
 *
 * A region that scrolls must be reachable by keyboard (WCAG 2.1.1; axe
 * `scrollable-region-focusable`), but one that fits should not add a Tab stop.
 * So the wrapper becomes a labelled, focusable region only while it actually
 * overflows sideways, and goes back to plain content when it stops.
 */

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import './ScrollRegion.css';

export interface ScrollRegionProps {
  readonly className?: string;
  /** Accessible name while the region scrolls. */
  readonly label?: string;
  /** Id of a visible element that names the region (wins over `label`). */
  readonly labelledBy?: string;
  readonly children: ReactNode;
}

export function ScrollRegion({
  className,
  label = 'Table, scrolls sideways',
  labelledBy,
  children,
}: ScrollRegionProps): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const [scrolls, setScrolls] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (element === null || typeof ResizeObserver === 'undefined') return undefined;
    const measure = (): void => setScrolls(element.scrollWidth > element.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.firstElementChild !== null) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, []);

  const regionProps = scrolls
    ? {
        role: 'region',
        tabIndex: 0,
        ...(labelledBy !== undefined ? { 'aria-labelledby': labelledBy } : { 'aria-label': label }),
      }
    : {};

  return (
    <div ref={ref} className={className === undefined ? 'meridian-scroll-region' : `meridian-scroll-region ${className}`} {...regionProps}>
      {children}
    </div>
  );
}
