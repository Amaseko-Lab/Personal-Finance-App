/**
 * Application root: Store bootstrap → router → AppShell.
 *
 * The Store is opened once by {@link bootStore} and provided through
 * {@link StoreProvider}; every route below therefore shares one coherent
 * persistence lifecycle. Routes that need the Store render only once it is
 * ready (or show the explicit failure), so no component ever opens its own
 * database.
 *
 * {@link DataRevisionProvider} sits above every fact-reading surface. A restore
 * replaces the live database, so it bumps the revision and every mounted
 * surface re-reads the Store through the narrow invalidation contract.
 */

import { lazy, Suspense, type ReactElement } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router';
import { AppShell } from './shell/AppShell';
import { StoreProvider, StoreReady } from './store/StoreProvider';
import { DataRevisionProvider } from './store/data-revision';
import { bootStore, onStoreHandedOver } from './store/boot';
import { StoreFailure } from './store/StoreFailure';
import { PRIMARY_NAV, SECONDARY_NAV } from './shell/nav';
import { useIsPhone } from './shell/useIsPhone';
import { LoadingState } from '../components/ui';
import { OverviewProvider } from './overview/OverviewProvider';
import { OverviewRoute } from './overview/OverviewRoute';
import { SyncProvider } from './sync/SyncProvider';
import { ErrorBoundary } from './ErrorBoundary';
import { CaptureNotificationNavigation } from './CaptureNotificationNavigation';
import { OwedReminderBridge } from './owed/OwedReminderBridge';

// Roadmap Stage 20: every page except the Overview (the landing page) loads
// on demand. The service worker
// precaches every chunk, so offline use is unaffected.
const AddRoute = lazy(() => import('./transactions/AddScreen').then((m) => ({ default: m.AddRoute })));
const TransactionsRoute = lazy(() => import('./transactions/TransactionsRoute').then((m) => ({ default: m.TransactionsRoute })));
const BillsRoute = lazy(() => import('./recurring/BillsRoute').then((m) => ({ default: m.BillsRoute })));
const OwedRoute = lazy(() => import('./owed/OwedRoute').then((m) => ({ default: m.OwedRoute })));
const BudgetRoute = lazy(() => import('./budget/BudgetRoute').then((m) => ({ default: m.BudgetRoute })));
const GoalsRoute = lazy(() => import('./goals/GoalsRoute').then((m) => ({ default: m.GoalsRoute })));
const PlanRoute = lazy(() => import('./plan/PlanRoute').then((m) => ({ default: m.PlanRoute })));
const NetWorthRoute = lazy(() => import('./net-worth/NetWorthRoute').then((m) => ({ default: m.NetWorthRoute })));
const ReportsRoute = lazy(() => import('./reports/ReportsRoute').then((m) => ({ default: m.ReportsRoute })));
const InvestmentsRoute = lazy(() => import('./investments/InvestmentsRoute').then((m) => ({ default: m.InvestmentsRoute })));
const AssistantRoute = lazy(() => import('./assistant/AssistantRoute').then((m) => ({ default: m.AssistantRoute })));
const MoreRoute = lazy(() => import('./more/MorePage').then((m) => ({ default: m.MoreRoute })));
const SettingsPage = lazy(() => import('./sections/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const DesignSystemPage = lazy(() => import('./sections/DesignSystemPage').then((m) => ({ default: m.DesignSystemPage })));

/**
 * The h1 each page renders, by path, so the loading screen's heading does not
 * change when the page arrives. Nav labels, except where the page differs.
 */
const PAGE_TITLES: ReadonlyMap<string, string> = new Map([
  ...[...PRIMARY_NAV, ...SECONDARY_NAV].map((s): [string, string] => [s.path, s.label]),
  ['/net-worth', 'Net worth'],
  ['/add', 'New transaction'],
  ['/assistant', 'Ask about your money'],
  ['/more', 'More'],
  ['/bills', 'Upcoming bills'],
]);

function usePageTitle(): string | undefined {
  const path = useLocation().pathname;
  // The phone home's h1 is the chosen month, which is not known until the Store opens.
  const phoneHome = useIsPhone() && path === '/';
  return phoneHome ? undefined : PAGE_TITLES.get(path);
}

export function RouteLoading(): ReactElement {
  const title = usePageTitle();
  return <LoadingState title="Loading…" hideTitle={true} {...(title !== undefined ? { pageTitle: title } : {})} shape={true} />;
}

/** Gate: children render only once the Store is ready; failure is explicit. */
export function StoreGate({ children }: { readonly children: ReactElement }): ReactElement {
  const title = usePageTitle();
  return (
    <StoreReady
      loading={<LoadingState title="Opening your local database…" {...(title !== undefined ? { pageTitle: title } : {})} shape={true} />}
      failed={(error, retry) => <StoreFailure error={error} retry={retry} />}
    >
      {children}
    </StoreReady>
  );
}

export default function App(): ReactElement {
  return (
    <ErrorBoundary>
    <StoreProvider boot={bootStore} onHandOver={onStoreHandedOver}>
      <DataRevisionProvider>
        <SyncProvider>
        <BrowserRouter>
          <CaptureNotificationNavigation />
          <OwedReminderBridge />
          <OverviewProvider>
            <AppShell>
              <ErrorBoundary>
              <Suspense fallback={<RouteLoading />}>
              <Routes>
                <Route
                  path="/"
                  element={
                    <StoreGate>
                      <OverviewRoute />
                    </StoreGate>
                  }
                />
                <Route
                  path="/net-worth"
                  element={
                    <StoreGate>
                      <NetWorthRoute />
                    </StoreGate>
                  }
                />
                <Route
                  path="/reports"
                  element={
                    <StoreGate>
                      <ReportsRoute />
                    </StoreGate>
                  }
                />
                <Route
                  path="/investments"
                  element={
                    <StoreGate>
                      <InvestmentsRoute />
                    </StoreGate>
                  }
                />
                <Route
                  path="/transactions"
                  element={
                    <StoreGate>
                      <TransactionsRoute />
                    </StoreGate>
                  }
                />
                <Route
                  path="/add"
                  element={
                    <StoreGate>
                      <AddRoute />
                    </StoreGate>
                  }
                />
                <Route
                  path="/bills"
                  element={
                    <StoreGate>
                      <BillsRoute />
                    </StoreGate>
                  }
                />
                <Route
                  path="/owed"
                  element={
                    <StoreGate>
                      <OwedRoute />
                    </StoreGate>
                  }
                />
                <Route
                  path="/budget"
                  element={
                    <StoreGate>
                      <BudgetRoute />
                    </StoreGate>
                  }
                />
                <Route
                  path="/goals"
                  element={
                    <StoreGate>
                      <GoalsRoute />
                    </StoreGate>
                  }
                />
                <Route
                  path="/plan"
                  element={
                    <StoreGate>
                      <PlanRoute />
                    </StoreGate>
                  }
                />
                <Route
                  path="/assistant"
                  element={
                    <StoreGate>
                      <AssistantRoute />
                    </StoreGate>
                  }
                />
                {/* The phone More page; it reads no Store facts of its own (its live lines come from the overview when ready). */}
                <Route path="/more" element={<MoreRoute />} />
                <Route
                  path="/settings/:section?"
                  element={
                    <StoreGate><SettingsPage /></StoreGate>
                  }
                />
                {/* Developer-only design-system preview (isolated from production IA). */}
                <Route path="/design-system" element={<DesignSystemPage />} />
                <Route path="*" element={<Navigate to="/" replace={true} />} />
              </Routes>
              </Suspense>
              </ErrorBoundary>
            </AppShell>
          </OverviewProvider>
        </BrowserRouter>
        </SyncProvider>
      </DataRevisionProvider>
    </StoreProvider>
    </ErrorBoundary>
  );
}
