// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { EmptyState, ErrorNote, LoadingState } from '../../components/ui';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { StoreFailure } from '../../app/store/StoreFailure';
import { TransactionsRoute } from '../../app/transactions/TransactionsRoute';
import {
  createMemoryStore,
  DatabaseInUseError,
  DatabaseMissingError,
  DatabaseTooNewError,
  DatabaseUnreadableError,
  StorageUnavailableError,
} from '../../store';

/**
 * Loading and failure screens stand in for the whole page, so each has exactly
 * one `h1` naming the page or the problem (and never two on a page).
 */

afterEach(() => {
  cleanup();
});

function h1s(): HTMLElement[] {
  return screen.getAllByRole('heading', { level: 1 });
}

describe('shared state components', () => {
  it('EmptyState title is an h2 by default and an h1 on request', () => {
    const { rerender } = render(<EmptyState title="Nothing here" />);
    expect(screen.getByRole('heading', { level: 2, name: 'Nothing here' })).toBeTruthy();
    expect(screen.queryAllByRole('heading', { level: 1 })).toHaveLength(0);
    rerender(<EmptyState title="Nothing here" headingLevel="h1" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Nothing here' })).toBeTruthy();
  });

  it('ErrorNote renders its title as a heading only when asked', () => {
    const { rerender } = render(<ErrorNote title="Broken" />);
    expect(screen.queryAllByRole('heading')).toHaveLength(0);
    rerender(<ErrorNote title="Broken" headingLevel="h1" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Broken' })).toBeTruthy();
  });

  it('LoadingState names the loading in one h1, visible or hidden', () => {
    const { rerender } = render(<LoadingState title="Opening…" />);
    expect(h1s()).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 }).className).not.toContain('visually-hidden');
    rerender(<LoadingState title="Opening…" hideTitle={true} />);
    expect(h1s()).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 }).className).toContain('visually-hidden');
  });
});

describe('StoreFailure', () => {
  const cases: ReadonlyArray<readonly [string, Error, string]> = [
    ['open in another tab', new DatabaseInUseError('elsewhere'), 'Meridian is open in another tab'],
    ['missing data', new DatabaseMissingError(), 'Meridian can’t find your data on this device'],
    ['too new', new DatabaseTooNewError('too new'), 'Your data was saved by a newer version of Meridian'],
    ['unreadable', new DatabaseUnreadableError(true), 'Your local database could not be opened'],
    ['no storage', new StorageUnavailableError('no storage'), 'Your local database could not be opened'],
    ['unknown', new Error('boom'), 'Your local database could not be opened'],
  ];

  it.each(cases)('%s has exactly one h1 naming the problem', (_name, error, title) => {
    render(<StoreFailure error={error} retry={vi.fn()} />);
    const headings = h1s();
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe(title);
  });
});

describe('TransactionsRoute', () => {
  async function renderRoute(list: () => Promise<never[]>): Promise<void> {
    const store = await createMemoryStore();
    vi.spyOn(store.accounts, 'list').mockImplementation(list as never);
    render(
      <StoreProvider boot={async () => store}>
        <MemoryRouter initialEntries={['/transactions']}>
          <StoreReady loading={<p>Opening…</p>} failed={(error, retry) => <StoreFailure error={error} retry={retry} />}>
            <TransactionsRoute />
          </StoreReady>
        </MemoryRouter>
      </StoreProvider>,
    );
  }

  it('loading state has one h1', async () => {
    await renderRoute(() => new Promise<never[]>(() => undefined));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Loading transactions…' })).toBeTruthy());
    expect(h1s()).toHaveLength(1);
  });

  it('failure state has one h1 naming the problem', async () => {
    await renderRoute(() => Promise.reject(new Error('disk')));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'We couldn\'t read your accounts' })).toBeTruthy());
    expect(h1s()).toHaveLength(1);
  });

  it('first-run setup keeps the single page h1 and an h2 empty-state title', async () => {
    await renderRoute(async () => []);
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Add your first account' })).toBeTruthy());
    expect(h1s()).toHaveLength(1);
    expect(h1s()[0]?.textContent).toBe('Transactions');
  });
});
