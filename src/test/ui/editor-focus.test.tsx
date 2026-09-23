// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState, type ReactElement } from 'react';
import { useEditorFocus } from '../../components/ui';

afterEach(cleanup);

function Editor({ onClose }: { readonly onClose: () => void }): ReactElement {
  const ref = useEditorFocus<HTMLHeadingElement>();
  return (
    <section>
      <h2 ref={ref} tabIndex={-1}>Editing</h2>
      <button type="button" onClick={onClose}>Close editor</button>
    </section>
  );
}

function Harness({ removeOpenerOnClose = false }: { readonly removeOpenerOnClose?: boolean }): ReactElement {
  const [open, setOpen] = useState(false);
  const [openerPresent, setOpenerPresent] = useState(true);
  return (
    <main id="main-content" tabIndex={-1}>
      {openerPresent && <button type="button" onClick={() => setOpen(true)}>Open editor</button>}
      <button type="button">Elsewhere</button>
      {open && (
        <Editor
          onClose={() => {
            setOpen(false);
            if (removeOpenerOnClose) setOpenerPresent(false);
          }}
        />
      )}
    </main>
  );
}

describe('useEditorFocus', () => {
  it('moves focus into the editor when it opens and back to the opener when it closes', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open editor' });
    await user.click(opener);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Editing' }));

    await user.click(screen.getByRole('button', { name: 'Close editor' }));
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('falls back to the main region when the opener is gone, never to <body>', async () => {
    const user = userEvent.setup();
    render(<Harness removeOpenerOnClose={true} />);
    await user.click(screen.getByRole('button', { name: 'Open editor' }));
    await user.click(screen.getByRole('button', { name: 'Close editor' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('main')));
  });

  it('restores focus to the opener under StrictMode double effects', async () => {
    const user = userEvent.setup();
    render(
      <StrictMode>
        <Harness />
      </StrictMode>,
    );
    const opener = screen.getByRole('button', { name: 'Open editor' });
    await user.click(opener);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Editing' }));
    await user.click(screen.getByRole('button', { name: 'Close editor' }));
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});
