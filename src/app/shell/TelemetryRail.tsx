/**
 * The telemetry rail — "The Instrument" signature element (foundation).
 *
 * A slim, always-visible strip at the top of the workspace showing the
 * instrument's headline readings. It is fed the **one** Overview model shared
 * by the whole app (see `OverviewProvider`), so the rail never queries on its
 * own and always agrees with the Overview page; until that model resolves it
 * degrades to clearly-labelled placeholders. It is deliberately quiet:
 * hairline-framed, tabular numerals, muted labels — no cards, no color noise.
 */

import type { ReactElement } from 'react';
import { Money } from '../../domain/money/money';
import { DEFAULT_CURRENCY, type CurrencyCode } from '../../domain/money/currency';
import { MoneyText } from '../../components/ui/MoneyText';
import './TelemetryRail.css';

export interface TelemetryReading {
  readonly id: string;
  readonly label: string;
  readonly value: Money;
  readonly tone?: 'neutral' | 'positive' | 'negative';
}

export interface TelemetryRailProps {
  readonly readings: readonly TelemetryReading[];
  /** Small analytical metadata line (e.g. "as of 2026-08"). */
  readonly note?: string;
}

/** Placeholder readings — clearly the demo state until the query layer lands. */
export function placeholderReadings(currency: CurrencyCode = DEFAULT_CURRENCY): TelemetryReading[] {
  return [
    { id: 'net-worth', label: 'Net worth', value: Money.fromMinorUnits(0n, currency) },
    { id: 'budget-remaining', label: 'Budget remaining', value: Money.fromMinorUnits(0n, currency) },
    { id: 'month-flow', label: 'Month cash flow', value: Money.fromMinorUnits(0n, currency) },
  ];
}

export function TelemetryRail({ readings, note }: TelemetryRailProps): ReactElement {
  // A named region (every page's headline readings live in a landmark) that
  // takes focus: at compact widths the strip scrolls horizontally, and a
  // keyboard user must be able to scroll it (WCAG 2.1.1).
  return (
    <div
      className="meridian-telemetry"
      data-testid="telemetry-rail"
      role="region"
      aria-label="Live telemetry"
      tabIndex={0}
    >
      {readings.map((r) => (
        <div key={r.id} className="meridian-telemetry__cell">
          <span className="meridian-telemetry__label">{r.label}</span>
          <MoneyText value={r.value} tone={r.tone ?? 'neutral'} />
        </div>
      ))}
      {note !== undefined && (
        <div className="meridian-telemetry__note">{note}</div>
      )}
    </div>
  );
}
