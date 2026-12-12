// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

  it('opens the mobile More menu with the secondary destinations and closes it on Escape', async () => {
    const user = userEvent.setup();
    phone();
    shell('/');
    const button = screen.getByRole('button', { name: 'More' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    await user.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('navigation', { name: 'More destinations' });
    // The redesign's order, each row named by its page with a second line that describes it.
    expect(within(menu).getAllByRole('link').map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      ['Portfolio', '/investments'],
      ['Budget', '/budget'],
      ['Goals', '/goals'],
      ['Plan', '/plan'],
      ['Reports', '/reports'],
      ['Settings', '/settings'],
    ]);
    for (const link of within(menu).getAllByRole('link')) {
      const detail = document.getElementById(link.getAttribute('aria-describedby') ?? '');
      expect(detail?.textContent).not.toBe('');
    }
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('navigation', { name: 'More destinations' })).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('closes the More menu after navigating and shows it is where you are', async () => {
    const user = userEvent.setup();
    phone();
    shell('/');
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(within(screen.getByRole('navigation', { name: 'More destinations' })).getByRole('link', { name: 'Reports' }));
    expect(screen.queryByRole('navigation', { name: 'More destinations' })).toBeNull();
    expect(screen.getByRole('button', { name: 'More' }).className).toContain('meridian-nav__link--active');
  });
});
