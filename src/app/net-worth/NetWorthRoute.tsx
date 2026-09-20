/**
 * The `/net-worth` route entry — a non-primary deep link reached from the
 * Overview net-worth section (it is deliberately absent from `nav.ts`).
 */

import type { ReactElement } from 'react';
import { useStore } from '../store/StoreProvider';
import { NetWorthPage } from './NetWorthPage';
import { useNetWorth } from './useNetWorth';

export function NetWorthRoute(): ReactElement {
  const store = useStore();
  // useNetWorth is recreated rarely; keep it stable for the route lifetime.
  const data = useNetWorth(store);
  return <NetWorthPage data={data} />;
}