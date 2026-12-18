/**
 * The phone More page (approved board: meridian-ds/board/More.dc.html).
 *
 * More is a main tab, so the page has the big left title like Home, Activity
 * and Ask. Below it, the other destinations in three groups (Investing,
 * Planning, App), each row a coloured icon tile, the page's name, a live or
 * plain second line and a chevron. Pages opened from here have a back button
 * that returns to More.
 */

import type { ReactElement } from 'react';
import { NavLink } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { MOBILE_MORE_NAV, MORE_GROUPS } from '../shell/nav';
import { PageHeader } from '../shell/AppShell';
import { formatMoney } from '../../components/ui/MoneyText';
import { useOverviewOptional } from '../overview/OverviewProvider';
import type { OverviewModel } from '../overview/query';
import { formatMonth } from '../format/dates';
import './MorePage.css';

/**
 * The second line of a More row: a live figure where the overview has one
 * (the portfolio's value, what is left to spend, goals on track, the month the
 * plan forecasts), otherwise a plain description of the page, in the board's words.
 */
export function moreDetail(id: string, model: OverviewModel | null): string {
  switch (id) {
    case 'investments':
      return model?.investments ? formatMoney(model.investments.marketValue) : 'Your holdings and prices';
    case 'budget': {
      const remaining = model?.budgetPulse.remaining;
      if (remaining === undefined) return 'Plan what to spend';
      return remaining.isNegative() ? `${formatMoney(remaining.abs())} over this month` : `${formatMoney(remaining)} left this month`;
    }
    case 'goals': {
      const goals = model?.goalRows;
      if (goals === undefined) return 'Save for what matters';
      if (goals.length === 0) return 'No goals yet';
      const onTrack = goals.filter((goal) => !goal.isOverdue).length;
      return `${onTrack} ${onTrack === 1 ? 'goal' : 'goals'} on track`;
    }
    case 'plan': {
      const month = model === null ? undefined : formatMonth(String(model.asOfDate).slice(0, 7)).split(' ')[0];
      return month === undefined ? 'Your cash forecast' : `Cash forecast for ${month}`;
    }
    case 'reports': return 'Monthly summaries and exports';
    case 'owed': return 'Who owes you, and whom you owe';
    case 'settings': return 'Accounts, look, security and data';
    default: return '';
  }
}

export function MorePage(): ReactElement {
  const model = useOverviewOptional()?.model ?? null;
  return (
    <>
      <PageHeader title="More" />
      <nav aria-label="More destinations" className="meridian-more">
        {MORE_GROUPS.map((group) => (
          <div key={group.id} className="meridian-more__group">
            <h2 id={`more-group-${group.id}`} className="meridian-more__group-title">{group.title}</h2>
            <ul className="meridian-more__list" aria-labelledby={`more-group-${group.id}`}>
              {MOBILE_MORE_NAV.filter((item) => group.items.includes(item.id)).map(({ id, label, path, Icon }) => (
                <li key={id}>
                  <NavLink to={path} aria-label={label} aria-describedby={`more-${id}-detail`} className="meridian-more__row m-press">
                    <span className={`meridian-more__icon meridian-more__icon--${id}`}><Icon size={20} aria-hidden={true} /></span>
                    <span className="meridian-more__text">
                      <span className="meridian-more__label">{label}</span>
                      <span className="meridian-more__detail" id={`more-${id}-detail`}>{moreDetail(id, model)}</span>
                    </span>
                    <ChevronRight size={18} aria-hidden="true" className="meridian-more__chevron" />
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}

export function MoreRoute(): ReactElement {
  return <MorePage />;
}
