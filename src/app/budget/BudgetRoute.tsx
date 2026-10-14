import type { ReactElement } from 'react';
import { useStore } from '../store/StoreProvider';
import { PageHeader } from '../shell/AppShell';
import { MonthNav } from '../../components/ui';
import { type Month } from '../../domain/budget/month';
import { useBudget, currentMonthKey } from './useBudget';
import { formatMonthLabel } from './month-label';
import { BudgetPage } from './BudgetPage';

export function BudgetRoute({ initialMonth }: { readonly initialMonth?: Month }): ReactElement {
  const store = useStore();
  const budget = useBudget(store, initialMonth);
  const { selected, gotoPreviousMonth, gotoNextMonth, gotoMonth } = budget;

  const gotoCurrentMonth = (): void => gotoMonth(currentMonthKey());

  return (
    <>
      <PageHeader
        title="Budget"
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
