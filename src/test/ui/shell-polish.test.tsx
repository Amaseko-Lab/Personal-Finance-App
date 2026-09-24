// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { AppShell } from '../../app/shell/AppShell';
import { AppearancePanel } from '../../app/theme/AppearancePanel';
import { applyThemePreference, readThemePreference, saveThemePreference, THEME_KEY } from '../../app/theme/theme';

beforeEach(() => { localStorage.clear(); delete document.documentElement.dataset.theme; });
afterEach(() => { cleanup(); });

function shell(path: string): void {
  render(<MemoryRouter initialEntries={[path]}><AppShell hideTelemetry={true}><p>content</p></AppShell></MemoryRouter>);
}

describe('navigation polish (roadmap Stage 19)', () => {
  it('marks only the active link as the current page', () => {
    shell('/budget');
    const current = screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page');
    // The desktop sidebar and the mobile tab bar each render the Budget link.
    expect(current.map((a) => a.textContent)).toEqual(['Budget', 'Budget']);
  });

  it('opens the mobile More menu with the secondary destinations and closes it on Escape', async () => {
    const user = userEvent.setup();
    shell('/');
    const button = screen.getByRole('button', { name: 'More' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    await user.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('navigation', { name: 'More destinations' });
    expect(within(menu).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Reports', '/reports'],
      ['Investments', '/investments'],
      ['Assistant', '/assistant'],
      ['Settings', '/settings'],
    ]);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('navigation', { name: 'More destinations' })).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('closes the More menu after navigating and shows it is where you are', async () => {
    const user = userEvent.setup();
    shell('/');
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(within(screen.getByRole('navigation', { name: 'More destinations' })).getByRole('link', { name: 'Reports' }));
    expect(screen.queryByRole('navigation', { name: 'More destinations' })).toBeNull();
    expect(screen.getByRole('button', { name: 'More' }).className).toContain('meridian-more__button--active');
  });
});

describe('theme preference', () => {
  it('stores light or dark on this device and applies it to the document; system clears both', () => {
    expect(readThemePreference()).toBe('system');
    saveThemePreference('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    saveThemePreference('system');
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(document.documentElement.dataset.theme).toBeUndefined();
    localStorage.setItem(THEME_KEY, 'neon');
    expect(readThemePreference()).toBe('system');
    applyThemePreference('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('is chosen from Settings → Appearance', async () => {
    const user = userEvent.setup();
    render(<AppearancePanel />);
    expect((screen.getByRole('radio', { name: 'Match this device' }) as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
  });
});
