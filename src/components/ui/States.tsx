/**
 * Calm state primitives: EmptyState, ErrorNote, Loading (skeleton row).
 * Financial-app states say cause + fix (UX_RULES §4) — never bare "no data".
 */

import type { ReactElement, ReactNode } from 'react';
import './States.css';

export interface EmptyStateProps {
  /** What is missing, plainly ("No transactions yet"). */
  readonly title: string;
  /** The action that fixes it, as copy + optional CTA. */
  readonly guidance?: ReactNode;
  readonly action?: ReactNode;
}

export function EmptyState({ title, guidance, action }: EmptyStateProps): ReactElement {
  return (
    <div className="meridian-empty">
      <div className="meridian-empty__title">{title}</div>
      {guidance !== undefined && <div className="meridian-empty__guidance">{guidance}</div>}
      {action !== undefined && <div className="meridian-empty__action">{action}</div>}
    </div>
  );
}

export interface ErrorNoteProps {
  /** Cause, in the app's voice. */
  readonly title: string;
  /** The fix, concretely. */
  readonly detail?: ReactNode;
  /**
   * Render the title as a heading when the note is the page's main content
   * (e.g. the Store could not open), so the page still has a structure.
   */
  readonly titleAs?: 'h1' | 'h2';
}

export function ErrorNote({ title, detail, titleAs }: ErrorNoteProps): ReactElement {
  const Title = titleAs ?? 'div';
  return (
    <div className="meridian-error" role="alert">
      <span aria-hidden="true" className="meridian-error__glyph">
        !
      </span>
      <div>
        <Title className="meridian-error__title">{title}</Title>
        {detail !== undefined && <div className="meridian-error__detail">{detail}</div>}
      </div>
    </div>
  );
}

/** Skeleton placeholder block for >1s operations (UX_RULES §7). */
export function Skeleton({ width = '100%', height = 14 }: { readonly width?: number | string; readonly height?: number }): ReactElement {
  return <span className="meridian-skeleton" style={{ width, height }} aria-hidden="true" />;
}
