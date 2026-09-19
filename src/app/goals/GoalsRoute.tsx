import type { ReactElement } from 'react';
import type { Month } from '../../domain/budget/month';
import { useStore } from '../store/StoreProvider';
import { GoalsPage } from './GoalsPage';
import { useGoals } from './useGoals';

export interface GoalsRouteProps {
  readonly initialMonth?: Month;
}

export function GoalsRoute({ initialMonth }: GoalsRouteProps): ReactElement {
  const store = useStore();
  const data = useGoals(store, initialMonth);
  return <GoalsPage data={data} />;
}
