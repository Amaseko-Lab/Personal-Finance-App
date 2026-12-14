// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { OverviewRoute } from '../../app/overview/OverviewRoute';
vi.mock('../../app/overview/OverviewProvider', () => ({ useOverview: () => ({
  model: null, loading: true, error: null, selected: '2026-09', gotoMonth: vi.fn(),
  gotoPreviousMonth: vi.fn(), gotoNextMonth: vi.fn(), reload: vi.fn(),
}) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it.each([true, false])('renders the mobile home only when phone matchMedia is %s', (phone) => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: phone && query === '(max-width: 767px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  render(<MemoryRouter><OverviewRoute /></MemoryRouter>);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(phone ? /^Home\. Good / : /^Overview$/);
});
it('uses the desktop Overview when matchMedia is unavailable', () => {
  vi.stubGlobal('matchMedia', undefined);
  render(<MemoryRouter><OverviewRoute /></MemoryRouter>);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Overview');
});
