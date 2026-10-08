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
import { BrowserRouter, Routes, Route, Navigate } from 'react-router';
import { AppShell } from './shell/AppShell';
import { StoreProvider, StoreReady } from './store/StoreProvider';
import { DataRevisionProvider } from './store/data-revision';
import { bootStore } from './store/boot';
import { Button, ErrorNote, Skeleton } from '../components/ui';
import { OverviewProvider } from './overview/OverviewProvider';
import { OverviewRoute } from './overview/OverviewRoute';
import { SyncProvider } from './sync/SyncProvider';

// Roadmap Stage 20: every page except the Overview (the landing page, which
// the shell's telemetry rail needs anyway) loads on demand. The service worker
// precaches every chunk, so offline use is unaffected.
const TransactionsRoute = lazy(() => import('./transactions/TransactionsRoute').then((m) => ({ default: m.TransactionsRoute })));
const BudgetRoute = lazy(() => import('./budget/BudgetRoute').then((m) => ({ default: m.BudgetRoute })));
const GoalsRoute = lazy(() => import('./goals/GoalsRoute').then((m) => ({ default: m.GoalsRoute })));
const PlanRoute = lazy(() => import('./plan/PlanRoute').then((m) => ({ default: m.PlanRoute })));
const NetWorthRoute = lazy(() => import('./net-worth/NetWorthRoute').then((m) => ({ default: m.NetWorthRoute })));
const ReportsRoute = lazy(() => import('./reports/ReportsRoute').then((m) => ({ default: m.ReportsRoute })));
const InvestmentsRoute = lazy(() => import('./investments/InvestmentsRoute').then((m) => ({ default: m.InvestmentsRoute })));
const AssistantRoute = lazy(() => import('./assistant/AssistantRoute').then((m) => ({ default: m.AssistantRoute })));
const SettingsPage = lazy(() => import('./sections/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const DesignSystemPage = lazy(() => import('./sections/DesignSystemPage').then((m) => ({ default: m.DesignSystemPage })));

function RouteLoading(): ReactElement {
  return (
    <div className="meridian-store-state" aria-busy="true" aria-live="polite">
      <span className="meridian-visually-hidden">Loading…</span>
      <Skeleton width="40%" height={28} />
      <Skeleton width="100%" height={200} />
    </div>
  );
}

/** Gate: children render only once the Store is ready; failure is explicit. */
function StoreGate({ children }: { readonly children: ReactElement }): ReactElement {
  return (
    <StoreReady
      loading={
        <div className="meridian-store-state" aria-busy="true" aria-live="polite">
          Opening your local database…
        </div>
      }
      failed={(error, retry) => (
        <div className="meridian-store-state">
          <ErrorNote
            title="Your local database could not be opened"
            detail={`${error.message} Nothing has been written or lost — the app refuses to run on non-durable storage rather than pretend to save your data.`}
          />
          <div className="meridian-store-state__actions">
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          </div>
        </div>
      )}
    >
      {children}
    </StoreReady>
  );
}

export default function App(): ReactElement {
  return (
    <StoreProvider boot={bootStore}>
      <DataRevisionProvider>
        <SyncProvider>
        <BrowserRouter>
          <OverviewProvider>
            <AppShell>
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
                <Route
                  path="/settings"
                  element={
                    <StoreGate><SettingsPage /></StoreGate>
                  }
                />
                {/* Developer-only design-system preview (isolated from production IA). */}
                <Route path="/design-system" element={<DesignSystemPage />} />
                <Route path="*" element={<Navigate to="/" replace={true} />} />
              </Routes>
              </Suspense>
            </AppShell>
          </OverviewProvider>
        </BrowserRouter>
        </SyncProvider>
      </DataRevisionProvider>
    </StoreProvider>
  );
}
