/**
 * The `/plan` route entry (roadmap Stage 15) — long-term projections and
 * scenarios, replacing the reserved placeholder.
 */

import type { ReactElement } from 'react';
import { useStore } from '../store/StoreProvider';
import { PlanPage } from './PlanPage';
import { usePlan } from './usePlan';

export function PlanRoute(): ReactElement {
  const store = useStore();
  const data = usePlan(store);
  return <PlanPage data={data} />;
}
