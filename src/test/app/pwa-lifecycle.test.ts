import { describe, expect, it, vi } from 'vitest';
import {
  createPwaController,
  type PwaEnvironment,
  type PwaRegistration,
  type PwaServiceWorker,
  type PwaServiceWorkerContainer,
  type PwaWindow,
} from '../../app/pwa/lifecycle';

type WindowEvent = 'online' | 'offline' | 'visibilitychange';
type RegistrationEvent = 'updatefound';
type WorkerEvent = 'statechange';

class FakeWindow implements PwaWindow {
  navigatorOnLine = true;
  private readonly listeners = new Map<WindowEvent, Set<() => void>>();

  addEventListener(type: WindowEvent, listener: () => void): void {
    const listeners = this.listeners.get(type) ?? new Set<() => void>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: WindowEvent, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: WindowEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }
}

class FakeWorker implements PwaServiceWorker {
  state: PwaServiceWorker['state'] = 'installing';
  readonly postMessage = vi.fn<(message: unknown) => void>();
  private readonly listeners = new Set<() => void>();

  addEventListener(type: WorkerEvent, listener: () => void): void {
    if (type === 'statechange') this.listeners.add(listener);
  }

  removeEventListener(type: WorkerEvent, listener: () => void): void {
    if (type === 'statechange') this.listeners.delete(listener);
  }

  setState(state: PwaServiceWorker['state']): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}

class FakeRegistration implements PwaRegistration {
  installing: PwaServiceWorker | null = null;
  waiting: PwaServiceWorker | null = null;
  active: PwaServiceWorker | null = null;
  readonly update = vi.fn(async () => undefined);
  private readonly listeners = new Set<() => void>();

  addEventListener(type: RegistrationEvent, listener: () => void): void {
    if (type === 'updatefound') this.listeners.add(listener);
  }

  removeEventListener(type: RegistrationEvent, listener: () => void): void {
    if (type === 'updatefound') this.listeners.delete(listener);
  }

  emitUpdateFound(): void {
    for (const listener of this.listeners) listener();
  }
}

class FakeServiceWorkerContainer implements PwaServiceWorkerContainer {
  controller: PwaServiceWorker | null = null;
  readonly registration: FakeRegistration;
  readonly register = vi.fn(async () => this.registration);
  private readonly listeners = new Set<() => void>();

  constructor(registration: FakeRegistration) {
    this.registration = registration;
  }

  addEventListener(type: 'controllerchange', listener: () => void): void {
    if (type === 'controllerchange') this.listeners.add(listener);
  }

  removeEventListener(type: 'controllerchange', listener: () => void): void {
    if (type === 'controllerchange') this.listeners.delete(listener);
  }

  emitControllerChange(): void {
    for (const listener of this.listeners) listener();
  }
}

function environment(
  production: boolean,
  window: FakeWindow,
  serviceWorker?: PwaServiceWorkerContainer,
): PwaEnvironment {
  const base: Omit<PwaEnvironment, 'serviceWorker'> = {
    production,
    window,
    reload: vi.fn(),
  };
  return serviceWorker === undefined ? base : { ...base, serviceWorker };
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('PWA lifecycle', () => {
  it('tracks browser offline and online transitions without requiring a service worker', () => {
    const window = new FakeWindow();
    const controller = createPwaController(environment(false, window));

    expect(controller.state).toMatchObject({ network: 'online', support: 'unsupported' });
    window.navigatorOnLine = false;
    window.emit('offline');
    expect(controller.state.network).toBe('offline');
    window.navigatorOnLine = true;
    window.emit('online');
    expect(controller.state.network).toBe('online');

    controller.dispose();
  });

  it('surfaces registration failure without changing the Store lifecycle', async () => {
    const window = new FakeWindow();
    const serviceWorker: PwaServiceWorkerContainer = {
      controller: null,
      register: vi.fn(async () => { throw new Error('worker script unavailable'); }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const controller = createPwaController(environment(true, window, serviceWorker));

    await settle();

    expect(controller.state.support).toBe('failed');
    expect(controller.state.error).toContain('worker script unavailable');
    controller.dispose();
  });

  it('registers with cache bypass and exposes a waiting update without reloading', async () => {
    const window = new FakeWindow();
    const registration = new FakeRegistration();
    const serviceWorker = new FakeServiceWorkerContainer(registration);
    const active = new FakeWorker();
    registration.active = active;
    serviceWorker.controller = active;
    const waiting = new FakeWorker();
    registration.waiting = waiting;
    const env = environment(true, window, serviceWorker);
    const controller = createPwaController(env);

    await settle();

    expect(serviceWorker.register).toHaveBeenCalledWith('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
    expect(controller.state).toMatchObject({
      support: 'ready',
      controlled: true,
      updateAvailable: true,
    });
    expect(env.reload).not.toHaveBeenCalled();

    controller.dispose();
  });

  it('activates an update only after the user action and reloads once on controllerchange', async () => {
    const window = new FakeWindow();
    const registration = new FakeRegistration();
    const serviceWorker = new FakeServiceWorkerContainer(registration);
    const active = new FakeWorker();
    registration.active = active;
    serviceWorker.controller = active;
    const waiting = new FakeWorker();
    registration.waiting = waiting;
    const env = environment(true, window, serviceWorker);
    const controller = createPwaController(env);

    await settle();
    controller.activateUpdate();

    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(controller.state.updateActivating).toBe(true);
    expect(env.reload).not.toHaveBeenCalled();
    registration.waiting = null;
    registration.active = waiting;
    serviceWorker.controller = waiting;
    serviceWorker.emitControllerChange();
    expect(controller.state).toMatchObject({
      updateAvailable: false,
      updateActivating: false,
      reloadRequired: true,
    });
    expect(env.reload).toHaveBeenCalledTimes(1);
    serviceWorker.emitControllerChange();
    expect(env.reload).toHaveBeenCalledTimes(1);

    controller.dispose();
  });

  it('offers a manual reload after another tab activates the waiting update', async () => {
    const registration = new FakeRegistration();
    const serviceWorker = new FakeServiceWorkerContainer(registration);
    const active = new FakeWorker();
    const waiting = new FakeWorker();
    registration.active = active;
    registration.waiting = waiting;
    serviceWorker.controller = active;
    const env = environment(true, new FakeWindow(), serviceWorker);
    const controller = createPwaController(env);
    await settle();
    expect(controller.state.updateAvailable).toBe(true);

    registration.waiting = null;
    registration.active = waiting;
    serviceWorker.controller = waiting;
    serviceWorker.emitControllerChange();

    expect(controller.state).toMatchObject({
      controlled: true,
      updateAvailable: false,
      updateActivating: false,
      reloadRequired: true,
    });
    expect(env.reload).not.toHaveBeenCalled();
    controller.activateUpdate();
    expect(env.reload).toHaveBeenCalledTimes(1);
    expect(waiting.postMessage).not.toHaveBeenCalled();
    serviceWorker.emitControllerChange();
    expect(env.reload).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it('reloads if another tab activates before the controllerchange event is delivered', async () => {
    const registration = new FakeRegistration();
    const serviceWorker = new FakeServiceWorkerContainer(registration);
    const active = new FakeWorker();
    const waiting = new FakeWorker();
    registration.active = active;
    registration.waiting = waiting;
    serviceWorker.controller = active;
    const env = environment(true, new FakeWindow(), serviceWorker);
    const controller = createPwaController(env);
    await settle();

    registration.waiting = null;
    registration.active = waiting;
    serviceWorker.controller = waiting;
    controller.activateUpdate();

    expect(env.reload).toHaveBeenCalledTimes(1);
    expect(waiting.postMessage).not.toHaveBeenCalled();
    expect(controller.state).toMatchObject({ updateAvailable: false, reloadRequired: true });
    serviceWorker.emitControllerChange();
    expect(env.reload).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it('does not reload without a waiting update or a changed controller', async () => {
    const registration = new FakeRegistration();
    const serviceWorker = new FakeServiceWorkerContainer(registration);
    serviceWorker.controller = new FakeWorker();
    const env = environment(true, new FakeWindow(), serviceWorker);
    const controller = createPwaController(env);
    await settle();

    serviceWorker.emitControllerChange();
    controller.activateUpdate();

    expect(controller.state).toMatchObject({ updateAvailable: false, reloadRequired: false });
    expect(env.reload).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('treats the first-ever install as offline readiness, not an update, and never reloads', async () => {
    const window = new FakeWindow();
    const registration = new FakeRegistration();
    const serviceWorker = new FakeServiceWorkerContainer(registration);
    const installing = new FakeWorker();
    registration.installing = installing;
    const env = environment(true, window, serviceWorker);
    const controller = createPwaController(env);

    await settle();
    expect(controller.state).toMatchObject({ support: 'ready', controlled: false, updateAvailable: false });

    installing.setState('installed');
    installing.setState('activated');
    serviceWorker.controller = installing;
    serviceWorker.emitControllerChange(); // clients.claim() on first activation

    expect(controller.state).toMatchObject({ controlled: true, updateAvailable: false, reloadRequired: false });
    controller.activateUpdate();
    expect(env.reload).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('announces an update discovered mid-session only once the new worker has installed', async () => {
    const window = new FakeWindow();
    const registration = new FakeRegistration();
    const serviceWorker = new FakeServiceWorkerContainer(registration);
    const active = new FakeWorker();
    registration.active = active;
    serviceWorker.controller = active;
    const env = environment(true, window, serviceWorker);
    const controller = createPwaController(env);
    await settle();

    const incoming = new FakeWorker();
    registration.installing = incoming;
    registration.emitUpdateFound();
    expect(controller.state.updateAvailable).toBe(false);

    incoming.setState('installed');
    registration.installing = null;
    registration.waiting = incoming;
    expect(controller.state.updateAvailable).toBe(true);
    expect(incoming.postMessage).not.toHaveBeenCalled();
    expect(env.reload).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('keeps the current version open and reports failure when the waiting worker becomes redundant', async () => {
    const window = new FakeWindow();
    const registration = new FakeRegistration();
    const serviceWorker = new FakeServiceWorkerContainer(registration);
    const active = new FakeWorker();
    registration.active = active;
    serviceWorker.controller = active;
    const env = environment(true, window, serviceWorker);
    const controller = createPwaController(env);
    await settle();

    const incoming = new FakeWorker();
    registration.installing = incoming;
    registration.emitUpdateFound();
    incoming.setState('installed');
    registration.waiting = incoming;

    controller.activateUpdate();
    expect(controller.state.updateActivating).toBe(true);
    incoming.setState('redundant');

    expect(controller.state).toMatchObject({ support: 'failed', updateActivating: false });
    expect(controller.state.error).toContain('current version remains open');
    serviceWorker.emitControllerChange();
    expect(env.reload).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('does not check for updates while offline and checks again when the network returns', async () => {
    const window = new FakeWindow();
    const registration = new FakeRegistration();
    const serviceWorker = new FakeServiceWorkerContainer(registration);
    const controller = createPwaController(environment(true, window, serviceWorker));
    await settle();
    registration.update.mockClear();

    window.navigatorOnLine = false;
    window.emit('offline');
    window.emit('visibilitychange');
    expect(registration.update).not.toHaveBeenCalled();

    window.navigatorOnLine = true;
    window.emit('online');
    expect(registration.update).toHaveBeenCalledTimes(1);
    window.emit('visibilitychange');
    expect(registration.update).toHaveBeenCalledTimes(2);
    controller.dispose();
  });

  it('retries a failed registration on request and recovers', async () => {
    const window = new FakeWindow();
    const registration = new FakeRegistration();
    const serviceWorker = new FakeServiceWorkerContainer(registration);
    serviceWorker.register.mockRejectedValueOnce(new Error('offline during first visit'));
    const controller = createPwaController(environment(true, window, serviceWorker));
    await settle();
    expect(controller.state.support).toBe('failed');

    controller.retryRegistration();
    expect(controller.state).toMatchObject({ support: 'registering', error: null });
    await settle();

    expect(serviceWorker.register).toHaveBeenCalledTimes(2);
    expect(controller.state).toMatchObject({ support: 'ready', error: null });
    controller.dispose();
  });

  it('launches offline from an existing controlling worker without attempting an update check', async () => {
    const window = new FakeWindow();
    window.navigatorOnLine = false;
    const registration = new FakeRegistration();
    const serviceWorker = new FakeServiceWorkerContainer(registration);
    const active = new FakeWorker();
    active.state = 'activated';
    registration.active = active;
    serviceWorker.controller = active;
    const controller = createPwaController(environment(true, window, serviceWorker));

    expect(controller.state).toMatchObject({ network: 'offline', controlled: true, support: 'registering' });
    await settle();

    expect(controller.state).toMatchObject({ network: 'offline', controlled: true, support: 'ready', updateAvailable: false });
    expect(registration.update).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('does not register a service worker outside the production build', async () => {
    const window = new FakeWindow();
    const serviceWorker = new FakeServiceWorkerContainer(new FakeRegistration());
    const controller = createPwaController(environment(false, window, serviceWorker));
    await settle();

    expect(serviceWorker.register).not.toHaveBeenCalled();
    expect(controller.state.support).toBe('unsupported');
    controller.dispose();
  });
});
