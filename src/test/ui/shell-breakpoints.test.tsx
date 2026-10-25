// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AppShell } from '../../app/shell/AppShell';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

for (const width of [375, 767, 768, 1023, 1024, 1440]) {
  it(`selects phone navigation only below 768px (${width}px)`, () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 767px)' && width < 768,
      media: query, addEventListener: () => {}, removeEventListener: () => {},
    }));
    render(<MemoryRouter><AppShell hideTelemetry><p>Content</p></AppShell></MemoryRouter>);
    expect(screen.queryAllByRole('button', { name: 'More' })).toHaveLength(width < 768 ? 1 : 0);
    expect(document.querySelector('.meridian-tabbar') !== null).toBe(width < 768);
    expect(screen.getAllByRole('navigation', { name: 'Primary navigation' })).toHaveLength(width < 768 ? 2 : 1);
  });
}
