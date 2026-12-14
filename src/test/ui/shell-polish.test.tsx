// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AppShell } from '../../app/shell/AppShell';

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function phone(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
}

function shell(path: string): void {
  render(<MemoryRouter initialEntries={[path]}><AppShell><p>content</p></AppShell></MemoryRouter>);
}

describe('navigation polish (roadmap Stage 19)', () => {
  it('marks only the active link as the current page', () => {
    shell('/budget');
    const current = screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page');
    expect(current.map((a) => a.textContent)).toEqual(['Budget']);
  });

  it('More is a link to the More page and stays marked on the pages it lists', () => {
    phone();
    shell('/reports');
    const more = screen.getByRole('link', { name: 'More' });
    expect(more.getAttribute('href')).toBe('/more');
    expect(more.className).toContain('meridian-nav__link--active');
  });
});
