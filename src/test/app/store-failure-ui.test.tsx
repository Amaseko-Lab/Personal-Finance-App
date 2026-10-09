// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { AppShell } from '../../app/shell/AppShell';
import { OverviewProvider } from '../../app/overview/OverviewProvider';
import { StoreProvider, StoreReady, type StoreBootOptions } from '../../app/store/StoreProvider';
import { StoreFailure } from '../../app/store/StoreFailure';
import {
  createMemoryStore,
  DatabaseInUseError,
  DatabaseMissingError,
  DatabaseTooNewError,
  DatabaseUnreadableError,
  OPFS_UNAVAILABLE_MESSAGE,
  StorageUnavailableError,
  type Store,
} from '../../store';

/**
 * The store-failure surface and the telemetry rail (design critique
 * 2026-09-30, P1): "open in another tab" is a plain message with a "Use here"
 * takeover, no failure reads with the raw exception text first, and the rail
 * shows an em dash — never $0.00 — whenever there is no Store to read.
 */

afterEach(() => {
  cleanup();
});

type Boot = (options?: StoreBootOptions) => Promise<Store>;

function renderApp(boot: Boot, onHandOver?: (listener: (error: Error) => void) => () => void): void {
  render(
    <StoreProvider boot={boot} {...(onHandOver !== undefined ? { onHandOver } : {})}>
      <MemoryRouter initialEntries={['/']}>
        <OverviewProvider>
          <AppShell>
            <StoreReady loading={<p>Opening…</p>} failed={(error, retry) => <StoreFailure error={error} retry={retry} />}>
              <p>Ledger content</p>
            </StoreReady>
          </AppShell>
        </OverviewProvider>
      </MemoryRouter>
    </StoreProvider>,
  );
}

function rail(): HTMLElement {
  return screen.getByTestId('telemetry-rail');
}

function expectRailUnknown(): void {
  expect(within(rail()).getAllByText('—')).toHaveLength(3);
  expect(within(rail()).getAllByText('not available')).toHaveLength(3);
  expect(rail().textContent).not.toContain('$');
}

describe('store failure surface', () => {
  it('open in another tab: a plain message, and "Use here" asks for a takeover', async () => {
    const boot = vi.fn<Boot>().mockRejectedValueOnce(new DatabaseInUseError('elsewhere')).mockReturnValue(new Promise(() => undefined));
    renderApp(boot);

    expect(await screen.findByText('Meridian is open in another tab')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull(); // not presented as a failure
    expect(screen.queryByText('Ledger content')).toBeNull();
    expectRailUnknown();
    expect(within(rail()).getByText('Figures unavailable')).toBeDefined();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Use here' }));
    expect(boot).toHaveBeenCalledTimes(2);
    expect(boot.mock.calls[1]![0]).toEqual({ takeover: true });
  });

  it('a takeover the other tab did not answer says so, and can be tried again', async () => {
    const boot = vi.fn<Boot>().mockRejectedValue(new DatabaseInUseError('no-response'));
    renderApp(boot);
    expect(await screen.findByText('Meridian is still open in another tab')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Use here' })).toBeDefined();
  });

  it('handed over to another tab: the content goes, the rail empties, "Use here" takes it back', async () => {
    const store = await createMemoryStore();
    let handOver: ((error: Error) => void) | null = null;
    const boot = vi.fn<Boot>().mockResolvedValueOnce(store).mockReturnValue(new Promise(() => undefined));
    renderApp(boot, (listener) => {
      handOver = listener;
      return () => {
        handOver = null;
      };
    });
    expect(await screen.findByText('Ledger content')).toBeDefined();

    act(() => handOver!(new DatabaseInUseError('handed-over')));

    expect(screen.getByText('Meridian is now open in another tab')).toBeDefined();
    expect(screen.queryByText('Ledger content')).toBeNull();
    expectRailUnknown();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Use here' }));
    expect(boot.mock.calls[1]![0]).toEqual({ takeover: true });
    await store.close();
  });

  it('a generic failure leads with plain words; the raw error is only behind "Technical details"', async () => {
    const raw = 'SQLITE_IOERR: disk I/O error (os error 5)';
    renderApp(vi.fn<Boot>().mockRejectedValue(new Error(raw)));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Your local database could not be opened')).toBeDefined();
    const details = alert.querySelector('details');
    expect(details).not.toBeNull();
    expect(details!.textContent).toContain(raw);
    // Outside the disclosure, the raw text does not appear at all.
    const visible = alert.cloneNode(true) as HTMLElement;
    visible.querySelector('details')!.remove();
    expect(visible.textContent).not.toContain('SQLITE_IOERR');
    expect(visible.textContent).toContain('Nothing has been written or lost.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined();
    expectRailUnknown();
  });

  it('no private storage: the written-for-people refusal, with no technical disclosure', async () => {
    renderApp(vi.fn<Boot>().mockRejectedValue(new StorageUnavailableError(OPFS_UNAVAILABLE_MESSAGE)));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(OPFS_UNAVAILABLE_MESSAGE);
    expect(alert.textContent).toContain('Nothing has been written or lost.');
    expect(alert.querySelector('details')).toBeNull();
    expectRailUnknown();
  });

  it('a database from a newer app version says so plainly and offers Reload, not Try again', async () => {
    const raw = 'database schema version 99 is newer than this build supports (8); refusing to open.';
    renderApp(vi.fn<Boot>().mockRejectedValue(new DatabaseTooNewError(raw)));

    const state = await screen.findByTestId('store-too-new');
    expect(within(state).getByText('Your data was saved by a newer version of Meridian')).toBeDefined();
    const visible = state.cloneNode(true) as HTMLElement;
    visible.querySelector('details')!.remove();
    expect(visible.textContent).toContain('Reload to get the latest version.');
    expect(visible.textContent).not.toContain('schema version');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expectRailUnknown();
  });
});

describe('store failure surface: data that is missing or unreadable', () => {
  it('missing data: says so plainly, retries, and starts empty only after a confirmation', async () => {
    const missing = new DatabaseMissingError();
    missing.cause = new Error('DatabaseMissingError: Database missing: /meridian.db is empty');
    const boot = vi.fn<Boot>().mockRejectedValue(missing);
    renderApp(boot);

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Meridian can’t find your data on this device')).toBeDefined();
    expect(alert.textContent).toContain('has not created a new, empty one');
    expect(alert.querySelector('details')!.textContent).toContain('/meridian.db is empty');
    expect(screen.queryByText('Ledger content')).toBeNull();
    expectRailUnknown();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(boot.mock.calls[1]![0]).toBeUndefined();

    // Starting again is never one click: it asks first, and can be cancelled.
    await user.click(await screen.findByRole('button', { name: 'Start again…' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: 'Start with an empty database' })).toBeNull();
    expect(boot).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole('button', { name: 'Start again…' }));
    expect(screen.getByText(/can’t bring the missing data back/)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Start with an empty database' }));
    expect(boot).toHaveBeenCalledTimes(3);
    expect(boot.mock.calls[2]![0]).toEqual({ startFresh: true });
  });

  it('unreadable files: left as they were, what to check, and a retry (never a fresh start)', async () => {
    renderApp(vi.fn<Boot>().mockRejectedValue(new DatabaseUnreadableError(true)));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('They have been left exactly as they were.');
    expect(alert.textContent).toContain('free storage space');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Start again…' })).toBeNull();
  });

  it('unreadable files that are gone afterwards do not claim nothing was lost', async () => {
    renderApp(vi.fn<Boot>().mockRejectedValue(new DatabaseUnreadableError(false)));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('can no longer be found');
    expect(alert.textContent).not.toContain('Nothing has been written or lost');
  });
});

describe('telemetry rail without a Store', () => {
  it('shows em dashes while the Store is still opening', () => {
    renderApp(() => new Promise(() => undefined));
    expectRailUnknown();
    expect(within(rail()).getByText('Loading…')).toBeDefined();
  });
});
