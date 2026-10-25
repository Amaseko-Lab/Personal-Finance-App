/**
 * The telemetry rail — "The Instrument" signature element (foundation).
 *
 * A slim, always-visible strip at the top of the workspace showing the
 * instrument's headline readings. It is fed the **one** Overview model shared
 * by the whole app (see `OverviewProvider`), so the rail never queries on its
 * own and always agrees with the Overview page. Without that model (loading,
 * or the Store failed to open) every reading is an em dash, never a $0.00 that
 * reads like a real balance. It is deliberately quiet: one wrapping text row,
 * tabular numerals, muted labels — no cards, no color noise.
 */

import type { ReactElement, ReactNode } from 'react';
import type { Money } from '../../domain/money/money';
import { MoneyText } from '../../components/ui/MoneyText';
import './TelemetryRail.css';

export interface TelemetryReading {
  readonly id: string;
  readonly label: string;
  /** `null` when the figure is not known (shown as an em dash). */
  readonly value: Money | null;
  readonly tone?: 'neutral' | 'positive' | 'negative';
  /** Distinguish a fresh ledger from loading or unavailable figures. */
  readonly unknownLabel?: string;
}

export interface TelemetryRailProps {
  readonly readings: readonly TelemetryReading[];
  /** Small metadata line, e.g. which month the monthly readings cover. */
  readonly note?: ReactNode;
}

/** The readings with no figures yet: shown while loading or when the Store is unavailable. */
export function placeholderReadings(unknownLabel = 'not available'): TelemetryReading[] {
  return [
    { id: 'net-worth', label: 'Net worth', value: null, unknownLabel },
    { id: 'budget-remaining', label: 'Left to spend', value: null, unknownLabel },
    { id: 'month-flow', label: 'Cash flow', value: null, unknownLabel },
  ];
}

export function TelemetryRail({ readings, note }: TelemetryRailProps): ReactElement {
  return (
    <div className="meridian-telemetry" data-testid="telemetry-rail" role="group" aria-label="Key figures">
      {readings.map((r) => (
        <div key={r.id} className="meridian-telemetry__cell" role="group"
          aria-label={r.value === null ? `${r.label}: ${r.unknownLabel ?? 'not available'}` : r.label}>
          <span className="meridian-telemetry__label">{r.label}</span>
          {r.value === null ? (
            <span className="num meridian-telemetry__unknown">
              <span aria-hidden="true">—</span>
              <span className="meridian-visually-hidden">{r.unknownLabel ?? 'not available'}</span>
            </span>
          ) : (
            <MoneyText value={r.value} tone={r.tone ?? 'neutral'} />
          )}
        </div>
      ))}
      {note !== undefined && (
        <div className="meridian-telemetry__note">{note}</div>
      )}
    </div>
  );
}
