import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Button } from '../../components/ui';
import {
  createBrowserPwaEnvironment,
  createPwaController,
  type PwaController,
  type PwaState,
} from './lifecycle';
import './PwaStatus.css';

export interface PwaStatusBannerProps {
  readonly state: PwaState;
  readonly onRetry: () => void;
  readonly onUpdate: () => void;
}

/**
 * A non-blocking, honest status surface for the application shell. It does not
 * describe the Store: OPFS/database failures remain owned by StoreGate.
 */
export function PwaStatusBanner({ state, onRetry, onUpdate }: PwaStatusBannerProps): ReactElement | null {
  if (state.updateAvailable || state.reloadRequired) {
    return (
      <div
        className="meridian-pwa-status meridian-pwa-status--update"
        data-pwa-kind="update"
        data-testid="pwa-status"
        role="status"
        aria-live="polite"
      >
        <span>
          {state.updateActivating
            ? 'Updating Meridian…'
            : state.updateAvailable
              ? 'A new Meridian version is ready.'
              : 'Meridian has updated. Reload to use the new version.'}
        </span>
        <Button size="sm" onClick={onUpdate} disabled={state.updateActivating}>
          Reload to update
        </Button>
      </div>
    );
  }

  if (state.network === 'offline') {
    const controlled = state.controlled && state.support === 'ready';
    return (
      <div
        className={`meridian-pwa-status meridian-pwa-status--${controlled ? 'offline-ready' : 'offline-unconfirmed'}`}
        data-pwa-kind={controlled ? 'offline-ready' : 'offline-unconfirmed'}
        data-testid="pwa-status"
        role="status"
        aria-live="polite"
      >
        {controlled ? (
          'Offline — using Meridian’s cached app shell and this device’s local data. Changes are saved here and sync when you’re back online, if sync is on.'
        ) : (
          'Offline — this app shell is not confirmed cached. Stay on this page; reconnect before reloading.'
        )}
      </div>
    );
  }

  if (state.support === 'failed') {
    return (
      <div
        className="meridian-pwa-status meridian-pwa-status--failure"
        data-pwa-kind="registration-failed"
        data-testid="pwa-status"
        role="status"
        aria-live="polite"
      >
        <span>
          Offline application support could not be registered. Local data remains available in this session.
          {state.error === null ? '' : ` ${state.error}`}
        </span>
        <Button size="sm" onClick={onRetry}>
          Retry offline support
        </Button>
      </div>
    );
  }

  return null;
}

/** Global shell status surface plus the browser lifecycle subscription. */
export function PwaStatus(): ReactElement {
  const [state, setState] = useState<PwaState>(() => initialState());
  const controller = useRef<PwaController | null>(null);

  useEffect(() => {
    const nextController = createPwaController(createBrowserPwaEnvironment());
    controller.current = nextController;
    const unsubscribe = nextController.subscribe(setState);
    return () => {
      unsubscribe();
      nextController.dispose();
      controller.current = null;
    };
  }, []);

  const onRetry = useCallback(() => controller.current?.retryRegistration(), []);
  const onUpdate = useCallback(() => controller.current?.activateUpdate(), []);

  return <PwaStatusBanner state={state} onRetry={onRetry} onUpdate={onUpdate} />;
}

function initialState(): PwaState {
  const environment = createBrowserPwaEnvironment();
  return {
    network: environment.window.navigatorOnLine ? 'online' : 'offline',
    support: environment.production && environment.serviceWorker !== undefined ? 'registering' : 'unsupported',
    controlled: environment.serviceWorker?.controller !== null && environment.serviceWorker?.controller !== undefined,
    updateAvailable: false,
    updateActivating: false,
    reloadRequired: false,
    error: null,
  };
}
