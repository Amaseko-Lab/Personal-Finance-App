import type { ReactElement } from 'react';
import { useStore } from '../store/StoreProvider';
import { PageHeader } from '../shell/AppShell';
import { useIsPhone } from '../shell/useIsPhone';
import { MonthNav } from '../../components/ui';
import { type Month } from '../../domain/budget/month';
import { useBudget, currentMonthKey } from './useBudget';
import { formatMonthLabel } from './month-label';
import { monthStatusLine } from '../format/dates';
import { BudgetPage } from './BudgetPage';
import { useOverviewOptional } from '../overview/OverviewProvider';

export function BudgetRoute({ initialMonth }: { readonly initialMonth?: Month }): ReactElement {
  const store = useStore();
  const phone = useIsPhone();
  const sharedMonth = useOverviewOptional();
  const budget = useBudget(store, initialMonth, sharedMonth);
  const { selected, gotoPreviousMonth, gotoNextMonth, gotoMonth } = budget;

  const gotoCurrentMonth = (): void => gotoMonth(currentMonthKey());
  const model = budget.model?.month === selected ? budget.model : null;
  // Same rule as Overview: a month counts as recorded once it has cleared income or spending.
  const recorded = model?.transactions.some(
    (t) => t.status === 'cleared' && t.kind !== 'transfer' && String(t.date).startsWith(selected),
  ) ?? false;

  return (
    <>
      <PageHeader
        title="Budget"
        {...(phone ? { back: 'more' as const } : {})}
        {...(model !== null && budget.error === null && !phone ? { description: monthStatusLine(String(selected), new Date(), recorded) } : {})}
        actions={
          <MonthNav
            id="budget-month"
            label="Budget month controls"
            value={selected}
            display={formatMonthLabel(selected)}
            onPrevious={gotoPreviousMonth}
            onNext={gotoNextMonth}
            onSelect={gotoMonth}
            onCurrent={gotoCurrentMonth}
          />
        }
      />
      <BudgetPage data={budget} />
    </>
  );
}
