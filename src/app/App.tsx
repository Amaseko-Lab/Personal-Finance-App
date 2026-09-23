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

import type { ReactElement } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router';
import { AppShell } from './shell/AppShell';
import { DesignSystemPage } from './sections/DesignSystemPage';
import { StoreProvider, StoreReady } from './store/StoreProvider';
import { DataRevisionProvider } from './store/data-revision';
import { bootStore } from './store/boot';
import { TransactionsRoute } from './transactions/TransactionsRoute';
import { Button, ErrorNote } from '../components/ui';
import { SettingsPage } from './sections/SettingsPage';
import { BudgetRoute } from './budget/BudgetRoute';
import { GoalsRoute } from './goals/GoalsRoute';
import { OverviewProvider } from './overview/OverviewProvider';
import { OverviewRoute } from './overview/OverviewRoute';
import { NetWorthRoute } from './net-worth/NetWorthRoute';
import { ReportsRoute } from './reports/ReportsRoute';
import { InvestmentsRoute } from './investments/InvestmentsRoute';
import { PlanRoute } from './plan/PlanRoute';
import { AssistantRoute } from './assistant/AssistantRoute';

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
        <BrowserRouter>
          <OverviewProvider>
            <AppShell>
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
            </AppShell>
          </OverviewProvider>
        </BrowserRouter>
      </DataRevisionProvider>
    </StoreProvider>
  );
}
