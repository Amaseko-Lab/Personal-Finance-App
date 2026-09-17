import type { ReactElement } from 'react';
import { useStore } from '../store/StoreProvider';
import { PageHeader } from '../shell/AppShell';
import { Button } from '../../components/ui';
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
        context={formatMonthLabel(selected)}
        actions={
          <div className="meridian-budget__month-nav">
            <Button variant="secondary" size="sm" onClick={gotoPreviousMonth} aria-label="Previous month">
              ←
            </Button>
            <Button variant="secondary" size="sm" onClick={gotoNextMonth} aria-label="Next month">
              →
            </Button>
            <Button variant="ghost" size="sm" onClick={gotoCurrentMonth}>
              This month
            </Button>
          </div>
        }
      />
      <BudgetPage data={budget} />
    </>
  );
}