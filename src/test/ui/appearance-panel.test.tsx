// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppearancePanel } from '../../app/theme/AppearancePanel';
import { ACCENT_KEY } from '../../app/theme/accent';
import { TEXT_SIZE_KEY } from '../../app/theme/text-size';

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.accent;
  delete document.documentElement.dataset.textSize;
});
afterEach(() => { cleanup(); });

describe('Settings › Appearance', () => {
  it('has an Appearance heading and no Theme control (Meridian is dark only)', () => {
    render(<AppearancePanel />);
    expect(screen.getByRole('heading', { level: 2, name: 'Appearance' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Theme' })).toBeNull();
    expect(screen.queryByRole('radio', { name: /light|match this device/i })).toBeNull();
  });

  describe('accent colour', () => {
    it('is a radio group of Indigo (selected), Mint, Sky, Iris, Rose, Lime and Brass', () => {
      render(<AppearancePanel />);
      const group = screen.getByRole('group', { name: 'Accent colour' });
      const radios = within(group).getAllByRole('radio') as HTMLInputElement[];
      expect(radios.map((radio) => radio.labels?.[0]?.textContent?.trim())).toEqual(['Indigo', 'Mint', 'Sky', 'Iris', 'Rose', 'Lime', 'Brass']);
      expect(radios.map((radio) => radio.checked)).toEqual([true, false, false, false, false, false, false]);
    });

    it('shows a check icon on the selected option only', () => {
      render(<AppearancePanel />);
      const group = screen.getByRole('group', { name: 'Accent colour' });
      expect(group.querySelectorAll('[data-check]')).toHaveLength(1);
      expect((screen.getByRole('radio', { name: 'Indigo' }) as HTMLInputElement).labels![0]!.querySelector('[data-check]')).not.toBeNull();
    });

    it('applies a choice at once, saves it on this device, and moves the check', async () => {
      const user = userEvent.setup();
      render(<AppearancePanel />);
      await user.click(screen.getByRole('radio', { name: 'Sky' }));
      expect(document.documentElement.dataset.accent).toBe('sky');
      expect(localStorage.getItem(ACCENT_KEY)).toBe('sky');
      expect((screen.getByRole('radio', { name: 'Sky' }) as HTMLInputElement).checked).toBe(true);
      const group = screen.getByRole('group', { name: 'Accent colour' });
      expect(group.querySelectorAll('[data-check]')).toHaveLength(1);
      expect((screen.getByRole('radio', { name: 'Sky' }) as HTMLInputElement).labels![0]!.querySelector('[data-check]')).not.toBeNull();
    });

    it('moves with the arrow keys, like any radio group', async () => {
      const user = userEvent.setup();
      render(<AppearancePanel />);
      screen.getByRole('radio', { name: 'Indigo' }).focus();
      await user.keyboard('{ArrowDown}');
      expect(document.documentElement.dataset.accent).toBe('mint');
    });

    it('starts on the saved accent', () => {
      localStorage.setItem(ACCENT_KEY, 'rose');
      render(<AppearancePanel />);
      expect((screen.getByRole('radio', { name: 'Rose' }) as HTMLInputElement).checked).toBe(true);
    });

    it('says what the accent colours and that money colours stay put', () => {
      render(<AppearancePanel />);
      expect(screen.getByText('Colours buttons, links, the selected page and goal progress. Money colours stay the same so numbers keep their meaning.')).toBeTruthy();
    });

    it('has a live preview with a selected page, a primary button, a goal meter and a positive amount', () => {
      render(<AppearancePanel />);
      const preview = screen.getByTestId('accent-preview');
      for (const part of ['nav', 'button', 'meter', 'amount']) {
        expect(preview.querySelector(`[data-preview="${part}"]`), part).not.toBeNull();
      }
      // The amount carries a sign and an arrow, never colour alone.
      expect(preview.querySelector('[data-preview="amount"]')!.textContent).toMatch(/^\+/);
      expect(preview.querySelector('[data-preview="amount"] svg')).not.toBeNull();
    });
  });

  describe('text size', () => {
    it('is a radio group of Small, Medium (selected), Large and Extra large', () => {
      render(<AppearancePanel />);
      const group = screen.getByRole('group', { name: 'Text size' });
      const radios = within(group).getAllByRole('radio') as HTMLInputElement[];
      expect(radios.map((radio) => radio.labels?.[0]?.textContent?.trim())).toEqual(['Small', 'Medium', 'Large', 'Extra large']);
      expect(radios.map((radio) => radio.checked)).toEqual([false, true, false, false]);
    });

    it('renders each option label at its own size, 15, 17, 19 and 21px', () => {
      render(<AppearancePanel />);
      const sizes = ['Small', 'Medium', 'Large', 'Extra large'].map((name) => {
        const label = (screen.getByRole('radio', { name }) as HTMLInputElement).labels![0]!;
        return (label.querySelector('[data-size-label]') as HTMLElement).style.fontSize;
      });
      expect(sizes).toEqual(['15px', '17px', '19px', '21px']);
    });

    it('applies a choice at once and saves it on this device', async () => {
      const user = userEvent.setup();
      render(<AppearancePanel />);
      await user.click(screen.getByRole('radio', { name: 'Extra large' }));
      expect(document.documentElement.dataset.textSize).toBe('xl');
      expect(localStorage.getItem(TEXT_SIZE_KEY)).toBe('xl');
      expect((screen.getByRole('radio', { name: 'Extra large' }) as HTMLInputElement).checked).toBe(true);
    });

    it('has one preview line that follows the choice', async () => {
      const user = userEvent.setup();
      render(<AppearancePanel />);
      const preview = screen.getByTestId('text-size-preview');
      expect(preview.textContent).toContain('Medium');
      await user.click(screen.getByRole('radio', { name: 'Large' }));
      expect(screen.getByTestId('text-size-preview').textContent).toContain('Large');
    });

    it('starts on the saved size', () => {
      localStorage.setItem(TEXT_SIZE_KEY, 's');
      render(<AppearancePanel />);
      expect((screen.getByRole('radio', { name: 'Small' }) as HTMLInputElement).checked).toBe(true);
    });
  });

  it('says the choices are saved on this device', () => {
    render(<AppearancePanel />);
    expect(screen.getByText('Saved on this device.')).toBeTruthy();
  });
});
