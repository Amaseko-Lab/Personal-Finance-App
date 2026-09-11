/**
 * Small chrome primitives: Badge/StatusDot, Divider.
 * Badges always pair color with a glyph or dot — never color alone.
 */

import type { ReactElement, ReactNode } from 'react';
import './Badge.css';

export type BadgeTone = 'neutral' | 'positive' | 'negative' | 'attention' | 'info' | 'accent';

const TONE_GLYPH: Readonly<Record<Exclude<BadgeTone, 'neutral'>, string>> = {
  positive: '▲',
  negative: '▼',
  attention: '!',
  info: '·',
  accent: '◆',
};

export interface BadgeProps {
  readonly tone?: BadgeTone;
  readonly children: ReactNode;
}

/** Discreet status chip. Non-neutral tones carry a leading glyph (a11y). */
export function Badge({ tone = 'neutral', children }: BadgeProps): ReactElement {
  const glyph = tone !== 'neutral' ? TONE_GLYPH[tone] : undefined;
  return (
    <span className={`meridian-badge meridian-badge--${tone}`}>
      {glyph !== undefined && (
        <span aria-hidden="true" className="meridian-badge__glyph">
          {glyph}
        </span>
      )}
      {children}
    </span>
  );
}

/** A tiny colored status marker paired with visible text (never color alone). */
export function StatusIndicator({ tone = 'neutral', children }: BadgeProps): ReactElement {
  return (
    <span className={`meridian-status meridian-status--${tone}`}>
      <span aria-hidden="true" className="meridian-status__dot" />
      {children}
    </span>
  );
}

/** Hairline rule. `inset` indents the rule to align with content. */
export function Divider({ inset = false }: { readonly inset?: boolean }): ReactElement {
  return <hr className={`meridian-divider${inset ? ' meridian-divider--inset' : ''}`} />;
}
