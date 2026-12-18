// @vitest-environment jsdom
// Design round 3, batch 5: under 768px the bottom bar is MOBILE_NAV.
import { describe, it, expect, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { AppShell, KEYBOARD_MIN_HEIGHT } from '../../app/shell/AppShell';
import { ASSISTANT_NAV, MOBILE_MORE_NAV, MOBILE_NAV, PRIMARY_NAV, SECONDARY_NAV } from '../../app/shell/nav';

function Where(): React.ReactElement {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}:{JSON.stringify(location.state)}</p>;
}

function renderShell(path: string): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell>
        <Routes><Route path="*" element={<Where />} /></Routes>
      </AppShell>
    </MemoryRouter>,
  );
}

function tabbar(): HTMLElement {
  return screen.getAllByRole('navigation', { name: 'Primary navigation' })[1]!;
}

// jsdom has no pointer capture; vaul calls these on press.
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
});

describe('phone navigation (MOBILE_NAV)', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('holds Home, Activity, Add, Ask and More; More holds the rest and nothing is lost', () => {
    expect(MOBILE_NAV.map((item) => item.label)).toEqual(['Home', 'Activity', 'Add', 'Ask', 'More']);
    expect(MOBILE_MORE_NAV.map((item) => item.label)).toEqual(['Portfolio', 'Budget', 'Goals', 'Plan', 'Reports', 'Money owed', 'Settings']);
    const reachable = new Set([...MOBILE_NAV, ...MOBILE_MORE_NAV].map((item) => item.path));
    for (const item of [...PRIMARY_NAV, ...SECONDARY_NAV, ASSISTANT_NAV]) expect(reachable.has(item.path), item.label).toBe(true);
  });

  it('renders the phone bar; More is a link to the More page', () => {
    renderShell('/assistant');
    const bar = tabbar();
    expect(within(bar).getByRole('link', { name: 'Ask' }).getAttribute('aria-current')).toBe('page');
    expect(within(bar).getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBeNull();
    expect(within(bar).queryByRole('link', { name: 'Budget' })).toBeNull();
    expect(within(bar).getByRole('link', { name: 'More' }).getAttribute('href')).toBe('/more');
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });

  it('Add opens the Add screen, which is full screen with no bottom bar', async () => {
    const user = userEvent.setup();
    renderShell('/');
    await user.click(within(tabbar()).getByRole('button', { name: 'Add' }));
    expect(screen.getByTestId('where').textContent).toBe('/add:null');
    expect(screen.getAllByRole('navigation', { name: 'Primary navigation' })).toHaveLength(1);
    expect(document.querySelector('.meridian-shell')?.hasAttribute('data-capture')).toBe(true);
  });

  it('has no top chrome and no floating Assistant on a phone: the page leads, Ask is the tab (#139, round 4)', () => {
    renderShell('/');
    expect(document.querySelector('header')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Assistant' })).toBeNull();
    expect(within(tabbar()).getByRole('link', { name: 'Ask' }).getAttribute('href')).toBe('/assistant');
  });

  it('Add is the pill in line with the other items, named "Add" for screen readers', () => {
    renderShell('/');
    const add = within(tabbar()).getByRole('button', { name: 'Add' });
    expect(add.hasAttribute('data-nav-add')).toBe(true);
    expect([...add.children].map((child) => child.className)).toEqual(['meridian-nav__add-pill', 'meridian-nav__label']);
    expect(add.querySelector('.meridian-nav__add-icon')).toBeNull();
  });

  it('is icons only, as on the approved board: each tab keeps its name, the icon sits in the pill slot', () => {
    renderShell('/transactions');
    const bar = tabbar();
    for (const name of ['Home', 'Activity', 'Ask', 'More']) {
      const link = within(bar).getByRole('link', { name });
      expect(link.querySelector('.meridian-nav__icon > svg')).not.toBeNull();
      expect(link.querySelector('.meridian-nav__label')?.textContent).toBe(name);
    }
    expect(within(bar).getByRole('link', { name: 'Activity' }).className).toContain('meridian-nav__link--active');
  });

  it('More opens the More page, not a sheet (approved board: More.dc.html)', async () => {
    const user = userEvent.setup();
    renderShell('/');
    await user.click(within(tabbar()).getByRole('link', { name: 'More' }));
    expect(screen.getByTestId('where').textContent).toBe('/more:null');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(tabbar()).getByRole('link', { name: 'More' }).getAttribute('aria-current')).toBe('page');
  });

  it('marks More while on a page it lists', () => {
    renderShell('/budget');
    const more = within(tabbar()).getByRole('link', { name: 'More' });
    expect(more.className).toContain('meridian-nav__link--active');
    expect(more.getAttribute('aria-current')).toBeNull();
  });

  it('marks More on a deeper Settings page too', () => {
    renderShell('/settings/accounts');
    expect(within(tabbar()).getByRole('link', { name: 'More' }).className).toContain('meridian-nav__link--active');
  });
});

describe('phone tab bar and the on-screen keyboard', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('marks the shell while a text field has focus, so the fixed bar can step aside, and clears it after', async () => {
    render(
      <MemoryRouter initialEntries={['/x']}>
        <AppShell>
          <Routes><Route path="*" element={<form><label>Name<input type="text" /></label><label><input type="checkbox" />Agree</label></form>} /></Routes>
        </AppShell>
      </MemoryRouter>,
    );
    const shell = document.querySelector('.meridian-shell')!;
    expect(shell.hasAttribute('data-typing')).toBe(false);
    const user = userEvent.setup();
    await user.click(screen.getByRole('textbox', { name: 'Name' }));
    expect(shell.hasAttribute('data-typing')).toBe(true);
    // A checkbox does not open a keyboard.
    await user.click(screen.getByRole('checkbox', { name: 'Agree' }));
    await vi.waitFor(() => expect(shell.hasAttribute('data-typing')).toBe(false));
  });

  it('brings the bar back when the keyboard closes but the field keeps focus (Android Back)', async () => {
    vi.stubGlobal('visualViewport', undefined);
    const resize = (height: number): void => {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
      window.dispatchEvent(new Event('resize'));
    };
    resize(800);
    render(
      <MemoryRouter initialEntries={['/x']}>
        <AppShell>
          <Routes><Route path="*" element={<label>Ask<input type="text" /></label>} /></Routes>
        </AppShell>
      </MemoryRouter>,
    );
    const shell = document.querySelector('.meridian-shell')!;
    const field = screen.getByRole('textbox', { name: 'Ask' });
    await userEvent.setup().click(field);
    expect(shell.hasAttribute('data-typing')).toBe(true);
    resize(800 - KEYBOARD_MIN_HEIGHT - 120); // keyboard up
    expect(document.activeElement).toBe(field);
    resize(800); // keyboard down, field still focused
    expect(document.activeElement).not.toBe(field);
    await vi.waitFor(() => expect(shell.hasAttribute('data-typing')).toBe(false));
  });

  it('marks the shell once the page scrolls, so top bars become a card', async () => {
    renderShell('/');
    const shell = document.querySelector('.meridian-shell')!;
    expect(shell.hasAttribute('data-scrolled')).toBe(false);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 40 });
    window.dispatchEvent(new Event('scroll'));
    await vi.waitFor(() => expect(shell.hasAttribute('data-scrolled')).toBe(true));
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    window.dispatchEvent(new Event('scroll'));
    await vi.waitFor(() => expect(shell.hasAttribute('data-scrolled')).toBe(false));
  });
});

describe('More page second lines', () => {
  it('describes each page in the board\'s words, with live figures when the overview has them', async () => {
    const { moreDetail } = await import('../../app/more/MorePage');
    expect(moreDetail('plan', null)).toBe('Your cash forecast');
    expect(moreDetail('budget', null)).toBe('Plan what to spend');
    expect(moreDetail('reports', null)).toBe('Monthly summaries and exports');
    expect(moreDetail('settings', null)).toBe('Accounts, look, security and data');
    const { Money } = await import('../../domain/money');
    const model = {
      asOfDate: '2026-12-14',
      investments: { marketValue: Money.fromDecimalString('1234.50', 'USD') },
      budgetPulse: { remaining: Money.fromDecimalString('-20.00', 'USD') },
      goalRows: [{ isOverdue: false }, { isOverdue: true }],
    } as unknown as Parameters<typeof moreDetail>[1];
    expect(moreDetail('investments', model)).toBe('$1,234.50');
    expect(moreDetail('budget', model)).toBe('$20.00 over this month');
    expect(moreDetail('goals', model)).toBe('1 goal on track');
    expect(moreDetail('plan', model)).toBe('Cash forecast for December');
  });
});
