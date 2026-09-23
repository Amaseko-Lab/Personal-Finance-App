/**
 * The `/reports` route entry — a non-primary deep link (like `/net-worth`)
 * reached from the Overview month-flow section and the sidebar's secondary
 * navigation; the primary navigation stays at its five items.
 */

import type { ReactElement } from 'react';
import { useStore } from '../store/StoreProvider';
import { ReportsPage } from './ReportsPage';
import { useReports } from './useReports';

export function ReportsRoute(): ReactElement {
  const store = useStore();
  const data = useReports(store);
  return <ReportsPage data={data} />;
}
