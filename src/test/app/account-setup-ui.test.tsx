// @vitest-environment jsdom
// Stage 16 — the first-account form associates its validation error with the
// field and moves focus there after a failed submit; nothing is written.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccountSetup } from '../../app/transactions/AccountSetup';
import { createMemoryStore, type Store } from '../../store';

let store: Store | undefined;
afterEach(async () => {
  cleanup();
  if (store !== undefined) await store.close();
  store = undefined;
});

describe('AccountSetup — failed submit', () => {
  it('marks the name field invalid, describes the error on it, focuses it and writes nothing', async () => {
    store = await createMemoryStore();
    const onCreated = vi.fn(() => Promise.resolve());
    const user = userEvent.setup();
    render(<AccountSetup store={store} onCreated={onCreated} />);

    await user.click(screen.getByRole('button', { name: 'Create account' }));
    const name = screen.getByLabelText('Account name');
    await waitFor(() => expect(document.activeElement).toBe(name));
    expect(name.getAttribute('aria-invalid')).toBe('true');
    const errorId = (name.getAttribute('aria-describedby') ?? '').split(' ').at(-1)!;
    expect(document.getElementById(errorId)?.textContent).toBe('Give the account a name.');
    expect(await store.accounts.list()).toHaveLength(0);
    expect(onCreated).not.toHaveBeenCalled();

    // Correcting it clears the error and creates exactly one account.
    await user.type(name, 'Everyday');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(async () => expect(await store!.accounts.list()).toHaveLength(1));
    expect(name.getAttribute('aria-invalid')).toBeNull();
  });
});
