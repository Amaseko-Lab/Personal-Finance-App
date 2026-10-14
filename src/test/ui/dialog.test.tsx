// @vitest-environment jsdom
// Repository Stage 16 — the Dialog / ConfirmDialog primitives and the focus
// helpers. jsdom has no HTMLDialogElement.showModal, so these tests exercise
// the attribute fallback plus (with a stub) the showModal path; real modality
// (inert background, Tab containment) is proven against the production build
// by e2e/keyboard.spec.ts.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { StrictMode, useRef, useState, type ReactElement } from 'react';
import { render, screen, cleanup, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Dialog } from '../../components/ui/Dialog';
import {
  focusFirstField,
  focusFirstInvalid,
  useReturnFocus,
} from '../../components/ui/focus';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Harness({
  onConfirm,
  busy = false,
  error = null,
  removeOpenerOnConfirm = false,
  withFinalFocus = false,
}: {
  readonly onConfirm: () => void;
  readonly busy?: boolean;
  readonly error?: string | null;
  readonly removeOpenerOnConfirm?: boolean;
  readonly withFinalFocus?: boolean;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  return (
    <main id="main-content" tabIndex={-1}>
      {!gone && <button onClick={() => setOpen(true)}>Delete sample</button>}
      <p ref={status} tabIndex={-1}>
        status
      </p>
      <ConfirmDialog
        open={open}
        title="Delete sample?"
        confirmLabel="Delete sample"
        busy={busy}
        error={error}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          onConfirm();
          if (removeOpenerOnConfirm) {
            setGone(true);
            setOpen(false);
          }
        }}
        {...(withFinalFocus ? { finalFocus: () => status.current } : {})}
      >
        <p>“Sample record” and its history are removed. This cannot be undone.</p>
      </ConfirmDialog>
    </main>
  );
}

describe('ConfirmDialog — the destructive-confirmation contract', () => {
  it('is an alertdialog named by its question and described by the object and consequence', async () => {
    const user = userEvent.setup();
    render(<Harness onConfirm={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Delete sample' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete sample?' });
    const described = document.getElementById(dialog.getAttribute('aria-describedby')!)!;
    expect(described.textContent).toContain('“Sample record” and its history are removed');
    // Explicit, named destructive action — never an "OK".
    expect(within(dialog).getByRole('button', { name: 'Delete sample' }).className).toContain('meridian-btn--destructive');
    expect(within(dialog).queryByRole('button', { name: 'OK' })).toBeNull();
  });

  it('focuses Cancel first, so Enter straight after opening cancels and deletes nothing', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    const opener = screen.getByRole('button', { name: 'Delete sample' });
    await user.click(opener);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    await user.keyboard('{Enter}');
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // Focus returns to the control that opened the dialog.
    expect(document.activeElement).toBe(opener);
  });

  it('Escape cancels without confirming and restores focus to the opener', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    const opener = screen.getByRole('button', { name: 'Delete sample' });
    await user.click(opener);
    await user.keyboard('{Escape}');
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('runs onConfirm exactly once, even when the destructive button is activated repeatedly', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    await user.click(screen.getByRole('button', { name: 'Delete sample' }));
    const confirm = screen.getAllByRole('button', { name: 'Delete sample' }).at(-1)!;
    await user.click(confirm);
    await user.click(confirm);
    await user.dblClick(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('ignores Escape and Cancel while the write is in flight, without dropping focus', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const { rerender } = render(<Harness onConfirm={onConfirm} />);
    await user.click(screen.getByRole('button', { name: 'Delete sample' }));
    rerender(<Harness onConfirm={onConfirm} busy={true} />);
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel.getAttribute('aria-disabled')).toBe('true');
    expect((cancel as HTMLButtonElement).disabled).toBe(false);
    await user.keyboard('{Escape}');
    await user.click(cancel);
    expect(screen.getByRole('alertdialog')).toBeDefined();
  });

  it('shows a failure inside the dialog as an alert and allows another attempt', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const { rerender } = render(<Harness onConfirm={onConfirm} />);
    await user.click(screen.getByRole('button', { name: 'Delete sample' }));
    const confirm = screen.getAllByRole('button', { name: 'Delete sample' }).at(-1)!;
    await user.click(confirm);
    rerender(<Harness onConfirm={onConfirm} busy={true} />);
    rerender(<Harness onConfirm={onConfirm} busy={false} error="That record was not deleted." />);
    expect(screen.getByRole('alert').textContent).toBe('That record was not deleted.');
    await user.click(screen.getAllByRole('button', { name: 'Delete sample' }).at(-1)!);
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it('after a confirmed deletion removes the opener, focus goes to finalFocus, else to main', async () => {
    const user = userEvent.setup();
    render(<Harness onConfirm={vi.fn()} removeOpenerOnConfirm={true} withFinalFocus={true} />);
    await user.click(screen.getByRole('button', { name: 'Delete sample' }));
    await user.click(screen.getAllByRole('button', { name: 'Delete sample' }).at(-1)!);
    await waitFor(() => expect(document.activeElement?.textContent).toBe('status'));
    cleanup();

    render(<Harness onConfirm={vi.fn()} removeOpenerOnConfirm={true} />);
    await user.click(screen.getByRole('button', { name: 'Delete sample' }));
    await user.click(screen.getAllByRole('button', { name: 'Delete sample' }).at(-1)!);
    await waitFor(() => expect(document.activeElement?.id).toBe('main-content'));
  });
});

describe('Dialog — native modal path', () => {
  it('uses showModal()/close() when the engine provides them', async () => {
    const proto = HTMLDialogElement.prototype as unknown as {
      showModal?: () => void;
      close?: () => void;
    };
    const showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    const close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    });
    const originalShow = proto.showModal;
    const originalClose = proto.close;
    proto.showModal = showModal;
    proto.close = close;
    try {
      function Modal(): ReactElement {
        const [open, setOpen] = useState(false);
        return (
          <>
            <button onClick={() => setOpen(true)}>Open</button>
            <Dialog open={open} labelledBy="t" onDismiss={() => setOpen(false)}>
              <h2 id="t">Import transactions</h2>
              <button>First</button>
            </Dialog>
          </>
        );
      }
      const user = userEvent.setup();
      render(<Modal />);
      await user.click(screen.getByRole('button', { name: 'Open' }));
      expect(showModal).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('dialog', { name: 'Import transactions' })).toBeDefined();
      // No initialFocus given → the first focusable control.
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
      await user.keyboard('{Escape}');
      expect(close).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open' }));
    } finally {
      if (originalShow === undefined) delete proto.showModal;
      else proto.showModal = originalShow;
      if (originalClose === undefined) delete proto.close;
      else proto.close = originalClose;
    }
  });
});

describe('Dialog — page scroll lock', () => {
  const locked = (): boolean => document.documentElement.classList.contains('meridian-dialog-open');
  const modal = (open: boolean): ReactElement => (
    <Dialog open={open} label="Scroll lock" onDismiss={vi.fn()}><button>Close</button></Dialog>
  );

  it('locks only while open and releases on close, including repeated opens', () => {
    const { rerender } = render(modal(false));
    expect(locked()).toBe(false);
    for (let i = 0; i < 2; i++) {
      rerender(modal(true));
      expect(locked()).toBe(true);
      rerender(modal(false));
      expect(locked()).toBe(false);
    }
  });

  it('keeps the page locked until both dialogs close, even when the first unmounts', () => {
    const first = render(modal(true));
    const second = render(modal(true));
    expect(locked()).toBe(true);
    first.unmount();
    expect(locked()).toBe(true);
    second.rerender(modal(false));
    expect(locked()).toBe(false);
  });

  it('closes the native modal and releases its lock when unmounted while open in StrictMode', () => {
    const { unmount } = render(<StrictMode>{modal(true)}</StrictMode>);
    const dialog = screen.getByRole('dialog', { name: 'Scroll lock' });
    expect(locked()).toBe(true);
    unmount();
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(locked()).toBe(false);
  });

  it('ignores a queued native close event from before the dialog reopened', () => {
    const onDismiss = vi.fn();
    const view = (open: boolean): ReactElement => (
      <Dialog open={open} label="Reopened" onDismiss={onDismiss}><button>Close</button></Dialog>
    );
    const { rerender } = render(view(true));
    const dialog = screen.getByRole('dialog');
    rerender(view(false));
    rerender(view(true));
    // Native close() queues this event: it can arrive after showModal().
    fireEvent(dialog, new Event('close'));
    expect(locked()).toBe(true);
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('releases the lock when the browser closes the dialog', () => {
    const onDismiss = vi.fn();
    render(<Dialog open={true} label="Browser close" onDismiss={onDismiss}><button>Close</button></Dialog>);
    const dialog = screen.getByRole('dialog');
    dialog.removeAttribute('open');
    fireEvent(dialog, new Event('close'));
    expect(locked()).toBe(false);
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});

describe('Dialog — naming', () => {
  it('can keep an established accessible name with `label` instead of a heading id', async () => {
    function Wizard(): ReactElement {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Import CSV</button>
          <Dialog open={open} label="Import transactions from CSV" onDismiss={() => setOpen(false)}>
            <h2>Import transactions</h2>
            <input aria-label="CSV file" type="file" />
          </Dialog>
        </>
      );
    }
    const user = userEvent.setup();
    render(<Wizard />);
    const opener = screen.getByRole('button', { name: 'Import CSV' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Import transactions from CSV' });
    expect(dialog.getAttribute('aria-labelledby')).toBeNull();
    // Initial focus: the first focusable control inside.
    expect(document.activeElement).toBe(screen.getByLabelText('CSV file'));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('does not close on Escape while it is not dismissible', async () => {
    const onDismiss = vi.fn();
    const user = userEvent.setup();
    render(
      <Dialog open={true} label="Busy" onDismiss={onDismiss} dismissible={false}>
        <button>Working…</button>
      </Dialog>,
    );
    screen.getByRole('button', { name: 'Working…' }).focus();
    await user.keyboard('{Escape}');
    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Busy' })).toBeDefined();
  });
});

describe('focus helpers', () => {
  it('focusFirstField skips disabled and hidden controls', () => {
    render(
      <form aria-label="f">
        <input type="hidden" name="h" />
        <input aria-label="disabled" disabled />
        <select aria-label="Account">
          <option>a</option>
        </select>
      </form>,
    );
    expect(focusFirstField(screen.getByRole('form'))).toBe(true);
    expect(document.activeElement).toBe(screen.getByLabelText('Account'));
  });

  it('focusFirstInvalid prefers the first aria-invalid field, else the error summary', () => {
    render(
      <form aria-label="f">
        <input aria-label="Date" />
        <input aria-label="Amount" aria-invalid="true" />
        <input aria-label="Memo" aria-invalid="true" />
        <div tabIndex={-1} data-testid="summary">
          error
        </div>
      </form>,
    );
    const summary = screen.getByTestId('summary');
    expect(focusFirstInvalid(screen.getByRole('form'), summary)).toBe(true);
    expect(document.activeElement).toBe(screen.getByLabelText('Amount'));
    screen.getByLabelText('Amount').removeAttribute('aria-invalid');
    screen.getByLabelText('Memo').removeAttribute('aria-invalid');
    expect(focusFirstInvalid(screen.getByRole('form'), summary)).toBe(true);
    expect(document.activeElement).toBe(summary);
  });

  it('useReturnFocus returns focus to the opener after the editor closes, else to the fallback', async () => {
    function Editor(): ReactElement {
      const [open, setOpen] = useState(false);
      const [openerGone, setOpenerGone] = useState(false);
      const returnFocus = useReturnFocus();
      const heading = useRef<HTMLHeadingElement>(null);
      return (
        <main id="main-content" tabIndex={-1}>
          <h2 ref={heading} tabIndex={-1}>
            Section
          </h2>
          {!openerGone && (
            <button
              onClick={() => {
                returnFocus.capture();
                setOpen(true);
              }}
            >
              Edit
            </button>
          )}
          {open && (
            <>
              <button
                onClick={() => {
                  setOpen(false);
                  returnFocus.restore();
                }}
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setOpen(false);
                  setOpenerGone(true);
                  returnFocus.restore(() => heading.current);
                }}
              >
                Remove
              </button>
            </>
          )}
        </main>
      );
    }
    const user = userEvent.setup();
    render(<Editor />);
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit' })));
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Section' })));
  });
});
