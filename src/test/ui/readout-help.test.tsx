// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Readout, ReadoutRow } from '../../components/ui';

afterEach(cleanup);

describe('Readout help', () => {
  it('puts the Info button in the label with an accessible name, and opens the note under the figure', async () => {
    render(<ReadoutRow><Readout label="Ready to assign" value="$10.00" help={{ name: 'Ready to assign', note: 'Cleared cash not yet set aside.' }} /></ReadoutRow>);
    const label = screen.getByText('Ready to assign').closest('dt')!;
    const help = within(label).getByRole('button', { name: 'About Ready to assign' });
    expect(help.className).toContain('meridian-icon-btn');
    expect(help.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('note')).toBeNull();
    await userEvent.setup().click(help);
    expect(help.getAttribute('aria-expanded')).toBe('true');
    expect(help.getAttribute('aria-controls')).toBe(screen.getByRole('note').id);
    expect(screen.getByRole('note').textContent).toBe('Cleared cash not yet set aside.');
  });

  it('adds nothing without help', () => {
    render(<ReadoutRow><Readout label="Spent" value="$1.00" /></ReadoutRow>);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
