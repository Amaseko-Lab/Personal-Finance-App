// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { RouteLoading } from '../../app/App';
import { LoadingState } from '../../components/ui';
import { PRIMARY_NAV, SECONDARY_NAV } from '../../app/shell/nav';

afterEach(cleanup);

function at(path: string): void {
  render(<MemoryRouter initialEntries={[path]}><RouteLoading /></MemoryRouter>);
}

describe('route loading fallback', () => {
  const pages: ReadonlyArray<readonly [string, string]> = [
    ...[...PRIMARY_NAV, ...SECONDARY_NAV].map((s): readonly [string, string] => [s.path, s.id === 'assistant' ? 'Ask about your money' : s.label]),
    ['/net-worth', 'Net worth'],
  ];

  it.each(pages)('%s shows its page title, with loading said to screen readers', (path, title) => {
    at(path);
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1.textContent).toBe(`${title}, loading…`);
    expect(h1.className).not.toContain('visually-hidden');
  });

  it('shows a plain "Loading…" for an unknown path', () => {
    at('/nowhere');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Loading…');
  });

  it('is one busy polite region with the page shape', () => {
    at('/budget');
    const region = screen.getByRole('heading', { level: 1 }).parentElement!;
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.querySelectorAll('.meridian-skeleton')).toHaveLength(4);
  });
});

describe('boot loading state', () => {
  it('shows the title, a visible status line, then the shape', () => {
    render(<LoadingState title="Budget" status="Opening your local database…" shape={true} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Budget');
    expect(screen.getByText('Opening your local database…').tagName).toBe('P');
    expect(document.querySelectorAll('.meridian-skeleton')).toHaveLength(4);
  });
});
