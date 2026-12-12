/**
 * The `/investments` route entry (Stage 15) — a non-primary destination, like
 * `/reports` and `/net-worth`: reached from the sidebar's secondary navigation
 * and from the Overview account balances; the primary navigation stays at five.
 */

import type { ReactElement } from 'react';
import { useStore } from '../store/StoreProvider';
import { InvestmentsPage } from './InvestmentsPage';
import { useInvestments } from './useInvestments';
import { usePriceSync } from './usePriceSync';

export function InvestmentsRoute(): ReactElement {
  const store = useStore();
  const data = useInvestments(store);
  const prices = usePriceSync(store, data.retry);
  return <InvestmentsPage data={data} prices={prices} />;
}
