/**
 * Helpers for the opt-in engine matrix (`e2e/browser-matrix.spec.ts`).
 *
 * Nothing here mocks the Store: the probe only reads what the engine exposes
 * to a dedicated worker, and the OPFS removal only deletes browser APIs inside
 * the real DB worker so the real refusal path runs end to end.
 */

import type { Page } from '@playwright/test';

/** The store-failure screen's title (src/app/App.tsx). */
export const REFUSAL_TITLE = 'Your local database could not be opened';

/**
 * The user-facing refusal (src/store/factory.ts `OPFS_UNAVAILABLE_MESSAGE`),
 * duplicated deliberately: the E2E suite asserts the shipped text, it does not
 * import application code.
 */
export const OPFS_UNAVAILABLE_MESSAGE =
  'This browser does not provide the private on-device storage (the origin-private file system) ' +
  'that Meridian keeps your data in, so it will not open a store that could lose your data. ' +
  'Open Meridian in a current browser that supports it.';

const PROBE_PATH = '/__browser-matrix/opfs-probe';

/**
 * The OPFS APIs missing from a dedicated worker in this engine — the same set
 * the DB worker (and sqlite-wasm's opfs-sahpool VFS) requires. Empty means the
 * engine offers what a durable store needs. Measured in a throwaway worker so
 * the answer reflects the worker context, not the page.
 *
 * The app's CSP (`worker-src 'self'`) forbids a blob: worker, so the probe
 * runs on a bare same-origin page served by the test itself (still a secure
 * localhost context). Navigates the page: call it before loading the app, in
 * a fresh context, so no service worker controls the probe page.
 */
export async function missingWorkerOpfsApis(page: Page): Promise<string[]> {
  await page.context().route(`**${PROBE_PATH}`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>OPFS probe</title>' }),
  );
  await page.goto(PROBE_PATH);
  await page.context().unroute(`**${PROBE_PATH}`);
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const source = `
          const missing = [];
          if (!self.FileSystemHandle) missing.push('FileSystemHandle');
          if (!self.FileSystemDirectoryHandle) missing.push('FileSystemDirectoryHandle');
          if (!(self.FileSystemFileHandle && self.FileSystemFileHandle.prototype &&
                self.FileSystemFileHandle.prototype.createSyncAccessHandle)) {
            missing.push('FileSystemFileHandle.createSyncAccessHandle');
          }
          if (!(self.navigator && self.navigator.storage &&
                typeof self.navigator.storage.getDirectory === 'function')) {
            missing.push('navigator.storage.getDirectory');
          }
          postMessage(missing);`;
        const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        const worker = new Worker(url);
        worker.onmessage = (event: MessageEvent<string[]>) => {
          worker.terminate();
          URL.revokeObjectURL(url);
          resolve(event.data);
        };
        worker.onerror = (event) => {
          worker.terminate();
          URL.revokeObjectURL(url);
          reject(new Error(`OPFS probe worker failed: ${event.message}`));
        };
      }),
  );
}

/**
 * Serve the production DB worker with the origin-private file system APIs
 * deleted from its global scope, so an engine that has OPFS behaves like one
 * that does not. Use with `serviceWorkers: 'block'` so the request reaches the
 * network layer instead of the app's shell cache.
 */
export async function removeOpfsFromDbWorker(page: Page): Promise<void> {
  const prelude =
    ';(() => {' +
    "for (const name of ['FileSystemHandle', 'FileSystemDirectoryHandle', 'FileSystemFileHandle', 'FileSystemSyncAccessHandle']) {" +
    '  try { delete self[name]; } catch {}' +
    '}' +
    'try { if (self.StorageManager) delete self.StorageManager.prototype.getDirectory; } catch {}' +
    '})();\n';
  await page.context().route(/\/assets\/db\.worker-[^/]*\.js(\?.*)?$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: prelude + (await response.text()) });
  });
}
