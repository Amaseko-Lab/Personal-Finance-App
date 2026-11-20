/**
 * A 100 % composition bar with a legend (roadmap Stage 14).
 *
 * Segments take the categorical series tokens in fixed order (never cycled);
 * past six items the rest fold into one "Other" segment in the neutral series
 * colour. Callers can supply stable token colours for individual identities;
 * the folded Other run remains neutral. Segments have a 2 px surface gap. Every item is also in
 * the legend with its exact value and its share (supplied by the caller from
 * the exact values), so identity and magnitude never depend on colour or on
 * hovering. Items that cannot be a share (zero or a net refund) are listed in
 * words below the bar. Geometry comes from `compositionGeometry`; no money is
 * computed here.
 */

import { useMemo, useState, type ReactElement } from 'react';
import type { Money } from '../../domain/money/money';
import { compositionGeometry } from '../../viz/selectors';
import { exactSignedCellText } from '../../viz/format';
import './charts.css';

export interface CompositionItem {
  readonly id: string;
  readonly label: string;
  readonly value: Money;
  /** Exact share text for the legend (e.g. `42.10%`), or `null` when not a share. */
  readonly shareText: string | null;
  /** Optional stable identity colour, supplied as a design-token reference. */
  readonly color?: string;
}

export interface CompositionBarProps {
  readonly items: readonly CompositionItem[];
  readonly title: string;
  /** Items beyond this many fold into "Other" in the bar (the legend lists them all). */
  readonly maxSegments?: number;
  readonly otherLabel?: string;
  readonly testId?: string;
  /**
   * When set, the legend (label, exact value, share for every item) sits in a
   * closed disclosure with this summary, for pages that already list the same
   * rows visibly. It stays in the page for assistive technology and search.
   */
  readonly legendDisclosure?: string;
}

const SLOTS = 6;

export function CompositionBar({ items, title, maxSegments = SLOTS, otherLabel = 'Other', testId, legendDisclosure }: CompositionBarProps): ReactElement {
  const cap = Math.min(maxSegments, SLOTS);
  const slotOf = useMemo(() => {
    const map = new Map<string, number>();
    let slot = 0;
    for (const item of items) {
      if (!item.value.isPositive()) continue;
      map.set(item.id, slot < cap ? slot : -1);
      slot += 1;
    }
    return map;
  }, [items, cap]);
  const geometry = useMemo(() => compositionGeometry(items.map((i) => ({ id: i.id, value: i.value }))), [items]);
  const [active, setActive] = useState<string | null>(null);
  // Adjacent "Other" segments merge into one visual run.
  const runs = useMemo(() => {
    const out: { id: string; slot: number; start: number; end: number; ids: string[] }[] = [];
    for (const segment of geometry.segments) {
      const slot = slotOf.get(segment.id) ?? -1;
      const last = out[out.length - 1];
      if (slot === -1 && last !== undefined && last.slot === -1) {
        last.end = segment.end;
        last.ids.push(segment.id);
      } else {
        out.push({ id: slot === -1 ? 'other' : segment.id, slot, start: segment.start, end: segment.end, ids: [segment.id] });
      }
    }
    return out;
  }, [geometry, slotOf]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i] as const)), [items]);
  const excluded = geometry.excluded.map((id) => byId.get(id)!).filter((i) => i !== undefined);

  const legend = (
    <ul className="meridian-composition__legend">
      {items.map((item) => {
        const slot = slotOf.get(item.id);
        const swatch = slot === undefined ? 'none' : slot === -1 ? 'other' : String(slot + 1);
        return (
          <li key={item.id} className={active === item.id || (slot === -1 && active === 'other') ? 'is-active' : undefined}>
            <span className={`meridian-composition__swatch meridian-series-${swatch}`} style={{ backgroundColor: slot === undefined || slot === -1 ? undefined : item.color }} aria-hidden="true" />
            <span className="meridian-composition__label">{item.label}</span>
            <span className="meridian-composition__value">{exactSignedCellText(item.value)}</span>
            <span className="meridian-composition__share">{item.shareText ?? '—'}</span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="meridian-composition" data-testid={testId}>
      <div className="meridian-composition__bar" role="img" aria-label={`${title}: ${items.filter((i) => i.shareText !== null).map((i) => `${i.label} ${i.shareText}`).join(', ')}`}>
        {runs.map((run) => {
          const label = run.slot === -1 ? `${otherLabel} (${run.ids.length})` : byId.get(run.id)!.label;
          return (
            <span
              key={run.id}
              className={`meridian-composition__segment meridian-series-${run.slot === -1 ? 'other' : run.slot + 1}`}
              style={{ backgroundColor: run.slot === -1 ? undefined : byId.get(run.id)?.color, left: `${(run.start * 100).toFixed(3)}%`, width: `${((run.end - run.start) * 100).toFixed(3)}%` }}
              onPointerEnter={() => setActive(run.id)}
              onPointerLeave={() => setActive((c) => (c === run.id ? null : c))}
              title={label}
            >
              {active === run.id && <span className="meridian-composition__tip" aria-hidden="true">{label}</span>}
            </span>
          );
        })}
      </div>
      {legendDisclosure === undefined ? legend : (
        <details className="meridian-composition__disclosure">
          <summary>{legendDisclosure}</summary>
          {legend}
        </details>
      )}
      {excluded.length > 0 && (
        <p className="meridian-composition__note">
          Not drawn as a share (zero or a net refund): {excluded.map((i) => i.label).join(', ')}.
        </p>
      )}
    </div>
  );
}
