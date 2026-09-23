// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactElement } from 'react';
import { useConfirm } from '../../components/ui';

afterEach(cleanup);

function Harness(): ReactElement {
  const { confirm, dialog } = useConfirm();
  const [result, setResult] = useState('none');
  return (
    <div>
      {dialog}
      <button
        type="button"
        onClick={() => {
          void confirm({ title: 'Delete thing?', description: 'It is removed for good.', confirmLabel: 'Delete thing' }).then(
            (ok) => setResult(ok ? 'confirmed' : 'cancelled'),
          );
        }}
      >
        Open
      </button>
      <output>{result}</output>
    </div>
  );
}

describe('ConfirmDialog / useConfirm', () => {
  it('is a labelled, described modal alertdialog that focuses the safe action', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));

    const dialog = screen.getByRole('alertdialog', { name: 'Delete thing?' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const describedBy = dialog.getAttribute('aria-describedby');
    expect(describedBy && document.getElementById(describedBy)?.textContent).toBe('It is removed for good.');
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
  });

  it('resolves true only on the explicit destructive action', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByRole('button', { name: 'Delete thing' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('confirmed')).toBeDefined();
  });

  it('Enter on the initially focused control cancels rather than deletes', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.keyboard('{Enter}');
    expect(screen.getByText('cancelled')).toBeDefined();
  });

  it('cancels on Escape and on the backdrop, and returns focus to the opener', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open' });

    await user.click(opener);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('cancelled')).toBeDefined();
    await waitFor(() => expect(document.activeElement).toBe(opener));

    await user.click(opener);
    const backdrop = screen.getByRole('alertdialog').parentElement!;
    await user.pointer({ keys: '[MouseLeft]', target: backdrop });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('keeps Tab and Shift+Tab inside the dialog', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('alertdialog');
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    const destroy = within(dialog).getByRole('button', { name: 'Delete thing' });

    await user.tab();
    expect(document.activeElement).toBe(destroy);
    await user.tab();
    expect(document.activeElement).toBe(cancel);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(destroy);
  });
});
