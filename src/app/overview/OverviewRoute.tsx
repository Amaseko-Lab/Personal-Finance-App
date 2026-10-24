/**
 * The `/` (Overview) route entry.
 *
 * Deliberately thin: the data is already owned and shared by
 * {@link OverviewProvider} (mounted above {@link AppShell} so the telemetry
 * rail and the page always read the same model). This route just hands that
 * one context to the page.
 */

import type { ReactElement } from 'react';
import { useOverview } from './OverviewProvider';
import { OverviewPage } from './OverviewPage';
import { MobileHome } from './MobileHome';
import { useIsPhone } from '../shell/useIsPhone';

export function OverviewRoute(): ReactElement {
  const data = useOverview();
  const phone = useIsPhone();
  return phone ? <MobileHome data={data} /> : <OverviewPage data={data} />;
}
