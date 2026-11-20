/**
 * Runs the daily price fetch for the Investments page: once when the page
 * opens (it skips itself when prices were already fetched today or there is no
 * key), and again when the person presses Refresh. No timers, no polling.
 *
 * The latest run's per-holding problems are kept for the life of the page
 * session (per settings store), so opening Investments again, when the fetch
 * skips itself, still shows them.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Store } from '../../store';
import { priceSettingsStore, usePriceSettings, type PriceSettingsStore, type LastPriceFetch } from '../../market/price-settings';
import type { FetchImpl } from '../../market/twelve-data';
import { syncPrices, type HoldingOutcome } from './price-sync';

type Flagged = Extract<HoldingOutcome, { status: 'flagged' }>;

export interface PriceSyncState {
  readonly hasKey: boolean;
  readonly running: boolean;
  readonly lastFetch: LastPriceFetch | null;
  /** The latest run's per-holding problems (empty when none or not run yet). */
  readonly flagged: readonly Flagged[];
  /** True after a Refresh that was skipped because one just ran. */
  readonly coolingDown: boolean;
  readonly refresh: () => void;
}

const lastFlagged = new WeakMap<PriceSettingsStore, readonly Flagged[]>();

export function usePriceSync(
  store: Store,
  onChanged: () => void,
  options: { readonly settingsStore?: PriceSettingsStore; readonly fetchImpl?: FetchImpl; readonly now?: () => Date } = {},
): PriceSyncState {
  const settingsStore = options.settingsStore ?? priceSettingsStore();
  const settings = usePriceSettings(settingsStore);
  const [running, setRunning] = useState(false);
  const [flagged, setFlagged] = useState<readonly Flagged[]>(() => lastFlagged.get(settingsStore) ?? []);
  const [coolingDown, setCoolingDown] = useState(false);
  const inFlight = useRef(false);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const fetchImpl = options.fetchImpl;
  const nowFn = options.now;

  const run = useCallback(async (force: boolean): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRunning(true);
    setCoolingDown(false);
    try {
      const next = await syncPrices(store, settingsStore, nowFn?.() ?? new Date(), { force, ...(fetchImpl !== undefined ? { fetchImpl } : {}) });
      if (next.status === 'done') {
        const problems = next.outcomes.filter((o): o is Flagged => o.status === 'flagged');
        lastFlagged.set(settingsStore, problems);
        setFlagged(problems);
        if (next.added > 0) changed.current();
      } else {
        // A skipped run keeps what the last real run found.
        setCoolingDown(next.reason === 'cooldown');
      }
    } catch {
      // The status keeps showing the last known state.
    } finally {
      inFlight.current = false;
      setRunning(false);
    }
  }, [store, settingsStore, fetchImpl, nowFn]);

  useEffect(() => {
    void run(false);
  }, [run]);

  return {
    hasKey: settings.key !== undefined,
    running,
    lastFetch: settings.lastFetch,
    flagged,
    coolingDown,
    refresh: () => void run(true),
  };
}
