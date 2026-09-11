/**
 * Application root: router + AppShell.
 *
 * The Store is intentionally NOT initialized here (§36) — the shell is pure
 * structure. Financial screens arrive in later stages.
 */

import type { ReactElement } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router';
import { AppShell } from './shell/AppShell';
import { DesignSystemPage } from './sections/DesignSystemPage';
import { SectionPlaceholder } from './sections/SectionPlaceholder';

export default function App(): ReactElement {
  return (
    <BrowserRouter>
      <AppShell>
        <Routes>
          <Route
            path="/"
            element={
              <SectionPlaceholder
                title="Overview"
                section="Overview"
                planned="net worth, balances, month income/spending, budget pulse."
              />
            }
          />
          <Route
            path="/transactions"
            element={
              <SectionPlaceholder
                title="Transactions"
                section="Transactions"
                planned="searchable, filterable ledger with add/edit/split."
              />
            }
          />
          <Route
            path="/budget"
            element={
              <SectionPlaceholder
                title="Budget"
                section="Budget"
                planned="monthly envelopes, rollover, over/under."
              />
            }
          />
          <Route
            path="/goals"
            element={
              <SectionPlaceholder
                title="Goals"
                section="Goals"
                planned="savings goals, progress, contribution planning."
              />
            }
          />
          <Route
            path="/plan"
            element={
              <SectionPlaceholder
                title="Plan"
                section="Plan / Projections"
                planned="long-horizon projections and scenarios (post-MVP)."
              />
            }
          />
          <Route
            path="/settings"
            element={
              <SectionPlaceholder
                title="Settings"
                section="Settings"
                planned="accounts, categories, import/export, storage status."
              />
            }
          />
          {/* Developer-only design-system preview (isolated from production IA). */}
          <Route path="/design-system" element={<DesignSystemPage />} />
          <Route path="*" element={<Navigate to="/" replace={true} />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  );
}
