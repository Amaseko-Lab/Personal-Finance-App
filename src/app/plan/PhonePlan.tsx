/**
 * Phone Plan in the approved board's look (meridian-ds/board/Plan.dc.html), keeping the
 * long-term projections the owner asked to keep (see meridian-ds/DESIGN.md, "Owner's
 * exceptions"). The board's gradient forecast card holds the projection chart, and the
 * plan's milestones use the board's list rows ("What the plan includes").
 */

import type { ReactElement, ReactNode } from 'react';
import { useId } from 'react';
import type { Money } from '../../domain/money/money';
import { plainAmount } from '../overview/MobileHome';
import './PhonePlan.css';

/** "SGD 79,050" or "SGD -1,200.50": the board's currency-then-figure money, signed when negative. */
export function boardMoney(currency: string, value: Money): string {
  return `${currency} ${value.isNegative() ? '-' : ''}${plainAmount(value)}`;
}

export function horizonLabel(years: number): string {
  return `Net worth in ${years} year${years === 1 ? '' : 's'}, if you stick to your plan`;
}

export interface PlanHeroProps {
  readonly years: number;
  readonly finalMonth: string;
  readonly currency: string;
  readonly finalNetWorth: Money;
  readonly todayNetWorth: Money;
  readonly realNetWorth: Money;
  /** "Independent by Oct 2041", or null when independence is not reached within the horizon. */
  readonly independence: string | null;
  readonly chart: ReactNode;
}

export function PlanHero({ years, finalMonth, currency, finalNetWorth, todayNetWorth, realNetWorth, independence, chart }: PlanHeroProps): ReactElement {
  const negative = finalNetWorth.isNegative();
  return (
    <section className="m-card m-card--hero phone-plan__hero" aria-label="Forecast" data-testid="plan-final">
      <span className="phone-plan__label">{horizonLabel(years)}</span>
      <span className="phone-plan__figure">
        <span className="phone-plan__currency">{currency}</span>
        <span className={`phone-plan__amount${negative ? ' phone-plan__amount--negative' : ''}`} data-testid="plan-final-net-worth">
          {negative ? '-' : ''}{plainAmount(finalNetWorth)}
        </span>
      </span>
      <span className="phone-plan__meta">
        <span>{finalMonth}</span>
        <span>{boardMoney(currency, realNetWorth)} in today&apos;s money</span>
      </span>
      <span className="phone-plan__meta">Today {boardMoney(currency, todayNetWorth)}</span>
      <div className="phone-plan__chart">{chart}</div>
      <span className={`phone-plan__fi${independence === null ? ' phone-plan__fi--short' : ''}`}>
        <span className="phone-plan__fi-dot" aria-hidden="true" />
        {independence ?? `Not independent within ${years} year${years === 1 ? '' : 's'}`}
      </span>
    </section>
  );
}

export interface PhoneMilestone {
  readonly key: string;
  readonly kind: string;
  readonly when: string;
  readonly label: string;
  readonly sub: string;
}

const WARNING_KINDS = new Set(['cash-depleted', 'investments-depleted', 'cpf-short']);

export function PhoneMilestones({ milestones }: { readonly milestones: readonly PhoneMilestone[] }): ReactElement {
  const titleId = useId();
  return (
    <section className="phone-plan__section" aria-labelledby={titleId}>
      <h2 id={titleId} className="phone-plan__section-title">What the plan includes</h2>
      {milestones.length === 0 ? (
        <p className="m-card phone-plan__empty">No milestones within the horizon.</p>
      ) : (
        <ol className="m-card phone-plan__list" data-testid="plan-milestones">
          {milestones.map((m) => (
            <li key={m.key} className="phone-plan__row" data-kind={m.kind}>
              <span className={`phone-plan__when${WARNING_KINDS.has(m.kind) ? ' phone-plan__when--warning' : ''}`}>{m.when}</span>
              <span className="phone-plan__row-text">
                <span className="phone-plan__row-name">{m.label}</span>
                <span className="phone-plan__row-sub">{m.sub}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="phone-plan__note">Change the assumptions or add events to see how these move.</p>
    </section>
  );
}
