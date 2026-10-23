/**
 * Meter — a quiet horizontal progress bar (roadmap Stage 17).
 *
 * The fill width comes from an exact basis-point value computed upstream
 * (never from floating money). Values above 100% are shown full, with the
 * `over` tone; the exact figure is always in `valueText`, which is also the
 * accessible value.
 */

import type { ReactElement } from 'react';
import './Meter.css';

/** `meter` is the neutral budget fill under 90% used; `accent` is for goals. */
export type MeterTone = 'accent' | 'meter' | 'positive' | 'attention' | 'negative';

export interface MeterProps {
  /** Accessible name, e.g. "Groceries budget used". */
  readonly label: string;
  /** Progress in basis points (10 000 = 100%); null renders an empty track. */
  readonly valueBp: bigint | number | null;
  /** The exact human value, e.g. "82.50% used". */
  readonly valueText: string;
  readonly tone?: MeterTone;
  readonly testId?: string;
}

export function Meter({ label, valueBp, valueText, tone = 'accent', testId }: MeterProps): ReactElement {
  const bp = valueBp === null ? 0 : Number(valueBp);
  const percent = Math.max(0, Math.min(100, bp / 100));
  return (
    <div
      className={`meridian-meter meridian-meter--${tone}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      aria-valuetext={valueText}
      data-testid={testId}
    >
      <span className="meridian-meter__fill" style={{ transform: `scaleX(${percent / 100})` }} />
    </div>
  );
}
