// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pencil } from 'lucide-react';
import { IconButton, InfoTip } from '../../components/ui';

afterEach(cleanup);

it('IconButton keeps the replaced words as its accessible name', async () => {
  const onClick = vi.fn();
  render(<IconButton icon={Pencil} label="Edit Daily" tip="Edit" text="2" onClick={onClick} />);
  const button = screen.getByRole('button', { name: 'Edit Daily' });
  expect(button.textContent).toBe('2');
  expect(button.className).toContain('meridian-icon-btn');
  await userEvent.setup().click(button);
  expect(onClick).toHaveBeenCalledTimes(1);
});

it('InfoTip shows its note in place and hides it again', async () => {
  const user = userEvent.setup();
  render(<InfoTip label="sync">Encrypted on this device before upload.</InfoTip>);
  const button = screen.getByRole('button', { name: 'About sync' });
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('note')).toBeNull();
  await user.click(button);
  const note = screen.getByRole('note');
  expect(note.textContent).toBe('Encrypted on this device before upload.');
  expect(button.getAttribute('aria-controls')).toBe(note.id);
  await user.click(button);
  expect(screen.queryByRole('note')).toBeNull();
});
