// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MonthNav } from '../../components/ui/MonthNav';
import { month, nextMonth, previousMonth } from '../../domain/budget/month';
import { formatMonth } from '../../app/format/dates';

// Only Date is faked, so user-event's timers still run: "today" is October 2026.
beforeEach(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 21, 12));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function MonthNavHarness() {
  const [value, setValue] = useState(month('2026-08'));
  return (
    <MonthNav
      id="test-month"
      label="Test month controls"
      value={value}
      display={formatMonth(value)}
      onPrevious={() => setValue(previousMonth(value))}
      onNext={() => setValue(nextMonth(value))}
      onSelect={setValue}
      onCurrent={() => setValue(month('2026-08'))}
    />
  );
}

describe('MonthNav', () => {
  it('uses the Drawer on phone, focusing the selected month and restoring the trigger', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    try {
      const user = userEvent.setup();
      render(<MonthNavHarness />);
      const trigger = screen.getByRole('button', { name: 'Choose month, August 2026' });
      await user.click(trigger);
      const picker = screen.getByRole('dialog', { name: 'Choose a month' });
      expect(picker.className).toContain('meridian-drawer');
      expect(document.activeElement).toBe(within(picker).getByRole('button', { name: 'August 2026' }));
      await user.click(within(picker).getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(document.activeElement).toBe(trigger));
    } finally { vi.unstubAllGlobals(); }
  });
  it('updates only the month label in a polite live region when stepping months', async () => {
    const user = userEvent.setup();
    const { container } = render(<MonthNavHarness />);
    const label = screen.getByText('August 2026');
    expect(label.getAttribute('aria-live')).toBe('polite');
    expect(label.getAttribute('aria-atomic')).toBe('true');
    expect(container.querySelectorAll('[aria-live]')).toHaveLength(1);
    expect(label.querySelector('button, input')).toBeNull();
    for (const button of screen.getAllByRole('button')) {
      expect(button.closest('[aria-live]')).toBeNull();
    }

    const previous = screen.getByRole('button', { name: 'Previous month' });
    await user.click(previous);
    expect(screen.getByText('July 2026')).toBe(label);
    expect(document.activeElement).toBe(previous);

    const next = screen.getByRole('button', { name: 'Next month' });
    await user.click(next);
    expect(screen.getByText('August 2026')).toBe(label);
    await user.click(next);
    expect(screen.getByText('September 2026')).toBe(label);
    expect(document.activeElement).toBe(next);
  });

  it('opens a month picker from the month button, on the selected month', async () => {
    const user = userEvent.setup();
    render(<MonthNavHarness />);
    const trigger = screen.getByRole('button', { name: 'Choose month, August 2026' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    trigger.focus();
    await user.keyboard('{Enter}');

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const picker = screen.getByRole('dialog', { name: 'Choose a month' });
    expect(picker.className).toContain('meridian-popover');
    const grid = within(picker).getByRole('group', { name: 'Months in 2026' });
    expect(within(grid).getAllByRole('button')).toHaveLength(12);
    const august = within(grid).getByRole('button', { name: 'August 2026' });
    expect(august.textContent).toBe('Aug');
    expect(august.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(august);
    const october = within(grid).getByRole('button', { name: 'October 2026' });
    expect(october.getAttribute('aria-current')).toBe('date');
    expect(october.getAttribute('aria-pressed')).toBe('false');
    expect(august.getAttribute('aria-current')).toBeNull();
  });

  it('steps the year, picks a month, closes and returns focus to the month button', async () => {
    const user = userEvent.setup();
    render(<MonthNavHarness />);
    const trigger = screen.getByRole('button', { name: 'Choose month, August 2026' });
    await user.click(trigger);
    const picker = screen.getByRole('dialog', { name: 'Choose a month' });
    await user.click(within(picker).getByRole('button', { name: 'Previous year' }));
    await user.click(within(picker).getByRole('button', { name: 'Previous year' }));
    expect(within(picker).getByRole('group', { name: 'Months in 2024' })).toBeDefined();
    expect(within(picker).getByRole('button', { name: 'August 2024' }).getAttribute('aria-pressed')).toBe('false');
    await user.click(within(picker).getByRole('button', { name: 'Next year' }));
    await user.click(within(picker).getByRole('button', { name: 'March 2025' }));

    expect(screen.queryByRole('dialog', { name: 'Choose a month' })).toBeNull();
    expect(screen.getByText('March 2025')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Choose month, March 2025' })).toBe(trigger);
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on Escape and on Close without changing the month, returning focus each time', async () => {
    const user = userEvent.setup();
    render(<MonthNavHarness />);
    const trigger = screen.getByRole('button', { name: 'Choose month, August 2026' });
    await user.click(trigger);
    await user.click(within(screen.getByRole('dialog', { name: 'Choose a month' })).getByRole('button', { name: 'Next year' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Reopening starts from the selected month's year again.
    await user.click(trigger);
    const picker = screen.getByRole('dialog', { name: 'Choose a month' });
    expect(within(picker).getByRole('group', { name: 'Months in 2026' })).toBeDefined();
    await user.click(within(picker).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByText('August 2026')).toBeDefined();
  });

  it("uses the page's onCurrent for This month in the picker", async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    render(
      <MonthNav id="m" label="Months" value="2026-08" display="August 2026" onPrevious={() => {}} onNext={() => {}}
        onSelect={(m) => calls.push(`select ${m}`)} onCurrent={() => calls.push('current')} />,
    );
    await user.click(screen.getByRole('button', { name: 'Choose month, August 2026' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Choose a month' })).getByRole('button', { name: 'This month' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls).toEqual(['current']);
  });

  it('picks today from the picker when the page has no onCurrent', async () => {
    const user = userEvent.setup();
    const picked: string[] = [];
    render(<MonthNav id="m" label="Months" value="2026-08" display="August 2026" onPrevious={() => {}} onNext={() => {}} onSelect={(m) => picked.push(m)} />);
    expect(screen.queryByRole('button', { name: 'This month' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Choose month, August 2026' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Choose a month' })).getByRole('button', { name: 'This month' }));
    expect(picked).toEqual(['2026-10']);
  });

  it('on a phone, This month lives only in the picker; without a picker it stays beside the stepper', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    try {
      render(<MonthNavHarness />);
      expect(screen.queryByRole('button', { name: 'This month' })).toBeNull();
      cleanup();
      render(<MonthNav id="m" label="Months" value="2026-08" display="August 2026" onPrevious={() => {}} onNext={() => {}} onCurrent={() => {}} />);
      expect(screen.getByRole('button', { name: 'This month' })).toBeDefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows the month as plain text, with no picker, when the page cannot jump', () => {
    render(<MonthNav id="m" label="Months" value="2026-08" display="August 2026" onPrevious={() => {}} onNext={() => {}} />);
    expect(screen.getByText('August 2026').closest('button')).toBeNull();
    expect(screen.queryByRole('button', { name: /Choose month/ })).toBeNull();
  });
});

describe('MonthNav phone structure', () => {
  it('lays the arrows in the stepper columns around the flexible month label', () => {
    render(<MonthNavHarness />);
    const stepper = document.querySelector('.meridian-month-nav__stepper')!;
    expect(stepper.parentElement!.className).toContain('meridian-month-nav');
    // Previous, month, next: MonthNav.css gives the two arrows 48px columns on a phone.
    const [previous, label, next] = Array.from(stepper.children) as HTMLElement[];
    expect(previous!.getAttribute('aria-label')).toBe('Previous month');
    expect(previous!.className).toContain('meridian-btn--sm');
    expect(label!.className).toContain('meridian-month-nav__trigger');
    expect(next!.getAttribute('aria-label')).toBe('Next month');
    expect(next!.className).toContain('meridian-btn--sm');
  });
});
