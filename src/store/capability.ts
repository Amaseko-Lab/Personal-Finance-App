/**
 * Browser storage capability + durability status.
 *
 * The Store exposes {@link StorageStatus} so future UI can decide what to show.
 * It deliberately separates three distinct facts that are easy to conflate:
 *
 *  - the **backend** actually in use (`opfs-sahpool` / `memory` / `unavailable`);
 *  - whether **persistent storage is granted** (`navigator.storage.persisted()`),
 *    which reduces eviction risk but is a separate property from "OPFS works";
 *  - the resulting **durability** classification: `durable` | `best_effort` |
 *    `unavailable` | `unknown`.
 *
 * "OPFS works" never equals "data can never be evicted." We surface that gap
 * honestly. Incognito risk is reported as a best-effort `unknown`/`likely`
 * signal — there is no reliable cross-browser incognito detector, so we never
 * claim certainty.
 *
 * These functions are browser-only; in Node (tests) they return an honest
 * `unavailable`/`unknown` shape rather than throwing.
 */

/** Which persistence backend layer is bound to the open connection. */
export type StorageBackend = 'opfs' | 'opfs-sahpool' | 'file' | 'memory' | 'unavailable';

/** Clear durability classification surfaced to the UI. */
export type DurabilityState = 'durable' | 'best_effort' | 'unavailable' | 'unknown';

export interface StorageCapability {
  /** OPFS is supported by this browser/context (secure context + worker). */
  readonly opfsSupported: boolean;
  /** The current document is in a secure context (HTTPS or localhost). */
  readonly secureContext: boolean;
  /** Web Workers are available (required for OPFS VFSes). */
  readonly workerSupported: boolean;
  /** `navigator.storage.persist()` has been granted (best-effort; null=unknown). */
  readonly persistentGranted: boolean | null;
  /** `navigator.storage.persist()` is available to call. */
  readonly persistRequestAvailable: boolean;
  /** Storage quota reported by the browser, in bytes (null = unknown). */
  readonly quotaBytes: number | null;
  /** Storage usage reported by the browser, in bytes (null = unknown). */
  readonly usageBytes: number | null;
}

export interface StorageStatus {
  /** The backend the Store is actually running on. */
  readonly backend: StorageBackend;
  /** The durability classification (OPFS working vs eviction risk are separate). */
  readonly durability: DurabilityState;
  /** The underlying capability facts. */
  readonly capability: StorageCapability;
  /** Best-effort incognito/private-risk signal; never a certainty. */
  readonly privateModeRisk: 'unknown' | 'likely' | 'unlikely';
}

// --- Browser capability detection ------------------------------------------

function hasSecureContext(): boolean {
  try {
    return typeof globalThis.isSecureContext === 'boolean'
      ? globalThis.isSecureContext
      : false;
  } catch {
    return false;
  }
}

function hasWorkerSupport(): boolean {
  return typeof Worker !== 'undefined';
}

function hasOpfsSupport(): boolean {
  // OPFS requires a secure context + StorageManager API. Detecting OPFS itself
  // is best-effort; the authoritative signal is whether the worker could open
  // the OPFS backend (backend !== 'unavailable'). The capability is reported
  // for UI purposes.
  try {
    return (
      hasSecureContext() &&
      hasWorkerSupport() &&
      typeof navigator !== 'undefined' &&
      'storage' in navigator &&
      'getDirectory' in navigator.storage
    );
  } catch {
    return false;
  }
}

async function readPersistedAndEstimate(): Promise<{
  persistentGranted: boolean | null;
  persistRequestAvailable: boolean;
  quotaBytes: number | null;
  usageBytes: number | null;
}> {
  try {
    if (typeof navigator === 'undefined') {
      return { persistentGranted: null, persistRequestAvailable: false, quotaBytes: null, usageBytes: null };
    }
    const storage = navigator.storage;
    const persistRequestAvailable = typeof storage.persist === 'function';
    let persistentGranted: boolean | null = null;
    if (typeof storage.persisted === 'function') {
      persistentGranted = await storage.persisted();
    }
    let quotaBytes: number | null = null;
    let usageBytes: number | null = null;
    if (typeof storage.estimate === 'function') {
      const est = await storage.estimate();
      quotaBytes = typeof est.quota === 'number' ? est.quota : null;
      usageBytes = typeof est.usage === 'number' ? est.usage : null;
    }
    return { persistentGranted, persistRequestAvailable, quotaBytes, usageBytes };
  } catch {
    return { persistentGranted: null, persistRequestAvailable: false, quotaBytes: null, usageBytes: null };
  }
}

/**
 * Request persistent storage via `navigator.storage.persist()` where available.
 * Returns the resulting boolean, or `null` when the API is unavailable. This is
 * an explicit, user-visible action — callers (future UI) decide when to invoke
 * it; the Store never auto-spams it at startup.
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.storage?.persist !== 'function') {
      return null;
    }
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

// --- Status composition -----------------------------------------------------

/**
 * Build a {@link StorageStatus} from the backend a Store is bound to. Browser
 * capability facts are gathered here; in Node (tests) OPFS/persist facts read
 * as unavailable/unknown and the backend itself dominates the classification.
 */
export async function inspectStorage(
  backend: StorageBackend,
): Promise<StorageStatus> {
  const capability = await readCapability(backend);
  return { backend, capability, durability: classifyDurability(backend, capability), privateModeRisk: privateModeRiskOf(backend, capability) };
}

async function readCapability(backend: StorageBackend): Promise<StorageCapability> {
  const secureContext = hasSecureContext();
  const workerSupported = hasWorkerSupport();
  const opfsSupported = hasOpfsSupport();
  const { persistentGranted, persistRequestAvailable, quotaBytes, usageBytes } =
    await readPersistedAndEstimate();

  // The authoritative backend signal wins: if the worker reported a working
  // OPFS backend, OPFS is genuinely supported regardless of the heuristic.
  const backendOpfs = backend === 'opfs' || backend === 'opfs-sahpool';

  return {
    opfsSupported: backendOpfs || opfsSupported,
    secureContext,
    workerSupported,
    persistentGranted,
    persistRequestAvailable,
    quotaBytes,
    usageBytes,
  };
}

function classifyDurability(
  backend: StorageBackend,
  capability: StorageCapability,
): DurabilityState {
  switch (backend) {
    case 'opfs':
    case 'opfs-sahpool':
      // OPFS working is NOT the same as "safe from eviction". If persistent
      // storage is granted we say durable; otherwise best_effort (works now,
      // could be evicted). Unknown grant → we cannot promise durability.
      return capability.persistentGranted === true
        ? 'durable'
        : capability.persistentGranted === false
          ? 'best_effort'
          : 'unknown';
    case 'file':
      return 'durable'; // Node on-disk file backend.
    case 'memory':
      return 'best_effort'; // transient by design (tests / explicit demo).
    case 'unavailable':
      return 'unavailable';
  }
}

function privateModeRiskOf(
  backend: StorageBackend,
  capability: StorageCapability,
): 'unknown' | 'likely' | 'unlikely' {
  try {
    if (typeof navigator === 'undefined') return 'unknown';
    // Safari/Firefox historical heuristic: persistent grant being refused AND
    // estimate reporting null/zero in a secure context is consistent with a
    // reduced-durability private session. Deliberately a best-effort signal.
    const secure = capability.secureContext;
    if (backend === 'opfs' || backend === 'opfs-sahpool') {
      if (secure && capability.persistentGranted === false && capability.quotaBytes === null) {
        return 'likely';
      }
      if (secure) return 'unlikely';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}