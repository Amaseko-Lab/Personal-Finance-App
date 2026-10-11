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
  reloadRequired: false,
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
    expect(status).toContain('Changes are saved here');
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

  it('explains that an activated update only needs a reload and keeps the action enabled', async () => {
    const onUpdate = vi.fn();
    const { rerender } = render(
      <PwaStatusBanner state={{ ...online, updateAvailable: true }} onRetry={vi.fn()} onUpdate={onUpdate} />,
    );
    rerender(
      <PwaStatusBanner state={{ ...online, reloadRequired: true }} onRetry={vi.fn()} onUpdate={onUpdate} />,
    );

    expect(screen.getByRole('status').textContent).toContain('Meridian has updated. Reload to use the new version.');
    expect(screen.getByRole('status').textContent).not.toContain('A new Meridian version is ready.');
    const button = screen.getByRole('button', { name: 'Reload to update' });
    expect(button.hasAttribute('disabled')).toBe(false);
    await userEvent.setup().click(button);
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it('disables the update action while this tab activates the worker', () => {
    render(
      <PwaStatusBanner state={{ ...online, updateAvailable: true, updateActivating: true }} onRetry={vi.fn()} onUpdate={vi.fn()} />,
    );
    expect(screen.getByRole('status').textContent).toContain('Updating Meridian…');
    expect(screen.getByRole('button', { name: 'Reload to update' }).hasAttribute('disabled')).toBe(true);
  });

  it('stays out of the document when the app is online and there is no update/error', () => {
    const { container } = render(<PwaStatusBanner state={online} onRetry={vi.fn()} onUpdate={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });
});
