// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MonthNav } from '../../components/ui/MonthNav';
import { month, nextMonth, previousMonth } from '../../domain/budget/month';
import { formatMonth } from '../../app/format/dates';

afterEach(cleanup);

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
});
