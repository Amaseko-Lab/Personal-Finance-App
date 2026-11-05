import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, Tooltip } from '../../components/ui';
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
              ? 'Update ready.'
              : 'Updated. Reload to use it.'}
        </span>
        <Tooltip content="Reload to update">
          <Button size="sm" className="meridian-pwa-status__icon" aria-label="Reload to update" onClick={onUpdate} disabled={state.updateActivating}>
            <RefreshCw size={18} aria-hidden={true} />
          </Button>
        </Tooltip>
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
          'Offline. Changes are saved on this device.'
        ) : (
          'Offline. Don’t reload until you’re back online.'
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
          Offline mode isn’t available.
          {state.error === null ? '' : ` ${state.error}`}
        </span>
        <Tooltip content="Retry offline support">
          <Button size="sm" className="meridian-pwa-status__icon" aria-label="Retry offline support" onClick={onRetry}>
            <RefreshCw size={18} aria-hidden={true} />
          </Button>
        </Tooltip>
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
