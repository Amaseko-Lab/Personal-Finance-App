/**
 * Browser-facing service-worker lifecycle seam.
 *
 * This module owns only browser/PWA state. It never opens the Store, reads
 * financial facts, or decides whether local data is durable. Those concerns
 * remain in the existing Store lifecycle and OPFS error surface.
 */

export type PwaNetworkState = 'online' | 'offline';
export type PwaSupportState = 'unsupported' | 'registering' | 'ready' | 'failed';
export type PwaWorkerState =
  | 'installing'
  | 'installed'
  | 'activating'
  | 'activated'
  | 'redundant'
  | null;

export interface PwaState {
  readonly network: PwaNetworkState;
  readonly support: PwaSupportState;
  readonly controlled: boolean;
  readonly updateAvailable: boolean;
  readonly updateActivating: boolean;
  readonly error: string | null;
}

export interface PwaWindow {
  readonly navigatorOnLine: boolean;
  addEventListener(type: 'online' | 'offline' | 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'online' | 'offline' | 'visibilitychange', listener: () => void): void;
}

export interface PwaServiceWorker {
  readonly state: PwaWorkerState;
  postMessage(message: unknown): void;
  addEventListener(type: 'statechange', listener: () => void): void;
  removeEventListener(type: 'statechange', listener: () => void): void;
}

export interface PwaRegistration {
  readonly installing: PwaServiceWorker | null;
  readonly waiting: PwaServiceWorker | null;
  readonly active: PwaServiceWorker | null;
  update(): Promise<void>;
  addEventListener(type: 'updatefound', listener: () => void): void;
  removeEventListener(type: 'updatefound', listener: () => void): void;
}

export interface PwaServiceWorkerContainer {
  readonly controller: PwaServiceWorker | null;
  register(
    scriptURL: string,
    options: { readonly scope: string; readonly updateViaCache: 'none' },
  ): Promise<PwaRegistration>;
  addEventListener(type: 'controllerchange', listener: () => void): void;
  removeEventListener(type: 'controllerchange', listener: () => void): void;
}

export interface PwaEnvironment {
  readonly production: boolean;
  readonly window: PwaWindow;
  readonly serviceWorker?: PwaServiceWorkerContainer;
  readonly reload: () => void;
}

export interface PwaController {
  readonly state: PwaState;
  subscribe(listener: (state: PwaState) => void): () => void;
  activateUpdate(): void;
  retryRegistration(): void;
  dispose(): void;
}

type WorkerBinding = {
  readonly worker: PwaServiceWorker;
  readonly listener: () => void;
};

const INITIAL_STATE = (environment: PwaEnvironment): PwaState => ({
  network: environment.window.navigatorOnLine ? 'online' : 'offline',
  support: 'unsupported',
  controlled: environment.serviceWorker?.controller !== null && environment.serviceWorker?.controller !== undefined,
  updateAvailable: false,
  updateActivating: false,
  error: null,
});

/** Create the lifecycle controller used by the global status surface. */
export function createPwaController(environment: PwaEnvironment): PwaController {
  return new PwaLifecycleController(environment);
}

class PwaLifecycleController implements PwaController {
  private _state: PwaState;
  private readonly listeners = new Set<(state: PwaState) => void>();
  private readonly environment: PwaEnvironment;
  private registration: PwaRegistration | null = null;
  private workerBinding: WorkerBinding | null = null;
  private reloadAfterActivation = false;
  private disposed = false;

  private readonly onlineListener = (): void => {
    this.setState({ network: 'online' });
    this.checkForUpdate();
  };

  private readonly offlineListener = (): void => {
    this.setState({ network: 'offline' });
  };

  private readonly visibilityListener = (): void => {
    this.checkForUpdate();
  };

  private readonly controllerChangeListener = (): void => {
    this.setState({ controlled: true, updateActivating: false });
    if (!this.reloadAfterActivation) return;
    this.reloadAfterActivation = false;
    try {
      this.environment.reload();
    } catch (error: unknown) {
      this.setState({
        support: 'failed',
        updateActivating: false,
        error: errorMessage(error, 'The new Meridian version activated, but reload failed.'),
      });
    }
  };

  constructor(environment: PwaEnvironment) {
    this.environment = environment;
    this._state = INITIAL_STATE(environment);
    environment.window.addEventListener('online', this.onlineListener);
    environment.window.addEventListener('offline', this.offlineListener);
    environment.window.addEventListener('visibilitychange', this.visibilityListener);

    if (!environment.production || environment.serviceWorker === undefined) return;
    this.setState({ support: 'registering' });
    environment.serviceWorker.addEventListener('controllerchange', this.controllerChangeListener);
    void this.register();
  }

  get state(): PwaState {
    return this._state;
  }

  subscribe(listener: (state: PwaState) => void): () => void {
    this.listeners.add(listener);
    listener(this._state);
    return () => this.listeners.delete(listener);
  }

  activateUpdate(): void {
    const waiting = this.registration?.waiting;
    if (waiting === null || waiting === undefined || this._state.updateActivating) return;

    this.reloadAfterActivation = true;
    this.setState({ updateActivating: true, error: null });
    try {
      waiting.postMessage({ type: 'SKIP_WAITING' });
    } catch (error: unknown) {
      this.reloadAfterActivation = false;
      this.setState({
        support: 'failed',
        updateActivating: false,
        error: errorMessage(error, 'Meridian could not activate the available update.'),
      });
    }
  }

  retryRegistration(): void {
    if (!this.environment.production || this.environment.serviceWorker === undefined) return;
    if (this._state.support === 'registering') return;
    this.setState({ support: 'registering', error: null });
    void this.register();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.environment.window.removeEventListener('online', this.onlineListener);
    this.environment.window.removeEventListener('offline', this.offlineListener);
    this.environment.window.removeEventListener('visibilitychange', this.visibilityListener);
    this.environment.serviceWorker?.removeEventListener('controllerchange', this.controllerChangeListener);
    if (this.registration !== null) {
      this.registration.removeEventListener('updatefound', this.updateFoundListener);
    }
    this.unbindWorker();
    this.listeners.clear();
  }

  private readonly updateFoundListener = (): void => {
    this.bindWorker(this.registration?.installing ?? null);
  };

  private async register(): Promise<void> {
    const serviceWorker = this.environment.serviceWorker;
    if (serviceWorker === undefined || this.disposed) return;

    try {
      const registration = await serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
      });
      if (this.disposed) return;
      this.registration = registration;
      registration.addEventListener('updatefound', this.updateFoundListener);
      this.setState({
        support: 'ready',
        controlled: serviceWorker.controller !== null,
        error: null,
      });
      this.bindWorker(registration.installing);
      if (registration.waiting !== null) {
        this.setState({ updateAvailable: true });
      }
      this.checkForUpdate();
    } catch (error: unknown) {
      if (this.disposed) return;
      this.setState({
        support: 'failed',
        error: errorMessage(error, 'Meridian could not register its offline application shell.'),
      });
    }
  }

  private bindWorker(worker: PwaServiceWorker | null): void {
    this.unbindWorker();
    if (worker === null) return;
    const listener = (): void => {
      if (worker.state === 'installed') {
        if (this.environment.serviceWorker?.controller !== null) {
          this.setState({ updateAvailable: true });
        } else {
          this.setState({ controlled: this.environment.serviceWorker?.controller !== null });
        }
      } else if (worker.state === 'redundant' && this._state.updateActivating) {
        this.reloadAfterActivation = false;
        this.setState({
          support: 'failed',
          updateActivating: false,
          error: 'Meridian could not activate the available update. The current version remains open.',
        });
      }
    };
    this.workerBinding = { worker, listener };
    worker.addEventListener('statechange', listener);
    listener();
  }

  private unbindWorker(): void {
    if (this.workerBinding === null) return;
    this.workerBinding.worker.removeEventListener('statechange', this.workerBinding.listener);
    this.workerBinding = null;
  }

  private checkForUpdate(): void {
    if (this.disposed || this._state.network === 'offline' || this.registration === null) return;
    void this.registration.update().catch(() => undefined);
  }

  private setState(patch: Partial<PwaState>): void {
    if (this.disposed) return;
    this._state = { ...this._state, ...patch };
    for (const listener of this.listeners) listener(this._state);
  }
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}

/** Adapt the real browser globals to the narrow, testable lifecycle seam. */
export function createBrowserPwaEnvironment(): PwaEnvironment {
  const serviceWorker =
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? (navigator.serviceWorker as unknown as PwaServiceWorkerContainer)
      : undefined;
  const environment: Omit<PwaEnvironment, 'serviceWorker'> = {
    production: import.meta.env.PROD,
    window: {
      navigatorOnLine: typeof navigator === 'undefined' ? true : navigator.onLine,
      addEventListener: (type, listener) => {
        window.addEventListener(type, listener);
      },
      removeEventListener: (type, listener) => {
        window.removeEventListener(type, listener);
      },
    },
    reload: () => window.location.reload(),
  };
  return serviceWorker === undefined ? environment : { ...environment, serviceWorker };
}
