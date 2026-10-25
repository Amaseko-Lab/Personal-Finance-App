import type { ReactElement } from 'react';
import type { Month } from '../../domain/budget/month';
import { useStore } from '../store/StoreProvider';
import { GoalsPage } from './GoalsPage';
import { useGoals } from './useGoals';
import { useOverviewOptional } from '../overview/OverviewProvider';

export interface GoalsRouteProps {
  readonly initialMonth?: Month;
}

export function GoalsRoute({ initialMonth }: GoalsRouteProps): ReactElement {
  const store = useStore();
  const sharedMonth = useOverviewOptional();
  const data = useGoals(store, initialMonth, sharedMonth);
  return <GoalsPage data={data} />;
}
