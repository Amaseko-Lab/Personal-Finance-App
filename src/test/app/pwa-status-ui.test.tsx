// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PwaStatusBanner } from '../../app/pwa/PwaStatus';
import type { PwaState } from '../../app/pwa/lifecycle';

const online: PwaState = {
  network: 'online',
  support: 'ready',
  controlled: true,
  updateAvailable: false,
  updateActivating: false,
  error: null,
};

afterEach(() => cleanup());

describe('PwaStatusBanner', () => {
  it('explains that a controlled offline app uses local data without cloud sync', () => {
    render(<PwaStatusBanner state={{ ...online, network: 'offline' }} onRetry={vi.fn()} onUpdate={vi.fn()} />);

    expect(screen.getByTestId('pwa-status').getAttribute('data-pwa-kind')).toBe('offline-ready');
    const status = screen.getByRole('status').textContent ?? '';
    expect(status).toContain('Offline');
    expect(status).toContain('cached app shell');
    expect(status).toContain('Cloud sync is not enabled');
  });

  it('does not overclaim a cached shell when offline before service-worker control', () => {
    render(<PwaStatusBanner state={{ ...online, network: 'offline', controlled: false }} onRetry={vi.fn()} onUpdate={vi.fn()} />);

    expect(screen.getByTestId('pwa-status').getAttribute('data-pwa-kind')).toBe('offline-unconfirmed');
    const status = screen.getByRole('status').textContent ?? '';
    expect(status).toContain('not confirmed cached');
    expect(status).toContain('reconnect before reloading');
  });

  it('lets the user activate a waiting update and does not reload automatically', async () => {
    const onUpdate = vi.fn();
    render(<PwaStatusBanner state={{ ...online, updateAvailable: true }} onRetry={vi.fn()} onUpdate={onUpdate} />);
    const user = userEvent.setup();

    expect(screen.getByTestId('pwa-status').getAttribute('data-pwa-kind')).toBe('update');
    await user.click(screen.getByRole('button', { name: 'Reload to update' }));
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it('reports registration failure separately from Store/OPFS failure and offers retry', async () => {
    const onRetry = vi.fn();
    render(<PwaStatusBanner state={{ ...online, support: 'failed', error: 'worker script unavailable' }} onRetry={onRetry} onUpdate={vi.fn()} />);
    const user = userEvent.setup();

    expect(screen.getByTestId('pwa-status').getAttribute('data-pwa-kind')).toBe('registration-failed');
    const status = screen.getByRole('status').textContent ?? '';
    expect(status.toLowerCase()).toContain('offline application support could not be registered');
    expect(status).toContain('worker script unavailable');
    await user.click(screen.getByRole('button', { name: 'Retry offline support' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('stays out of the document when the app is online and there is no update/error', () => {
    const { container } = render(<PwaStatusBanner state={online} onRetry={vi.fn()} onUpdate={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });
});
