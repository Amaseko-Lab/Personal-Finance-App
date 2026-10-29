import type { ReactElement } from 'react';
import './StatusText.css';

/** A status line that may need the person. Attention carries a "!" glyph as well as colour, and wraps (a Badge does not). */
export function StatusText({ text, attention }: { readonly text: string; readonly attention: boolean }): ReactElement {
  if (!attention) return <>{text}</>;
  return (
    <span className="meridian-status-text">
      <span aria-hidden="true" className="meridian-status-text__glyph">!</span>
      <span className="meridian-visually-hidden">Needs attention: </span>
      {text}
    </span>
  );
}
