/**
 * Runs the daily price fetch for the Investments page: once when the page
 * opens (it skips itself when prices were already fetched today or there is no
 * key), and again when the person presses Refresh. No timers, no polling.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Store } from '../../store';
import { priceSettingsStore, usePriceSettings, type PriceSettingsStore, type LastPriceFetch } from '../../market/price-settings';
import type { FetchImpl } from '../../market/twelve-data';
import { syncPrices, type HoldingOutcome, type SyncResult } from './price-sync';

export interface PriceSyncState {
  readonly hasKey: boolean;
  readonly running: boolean;
  readonly lastFetch: LastPriceFetch | null;
  /** The latest run's per-holding problems (empty when none or not run yet). */
  readonly flagged: readonly Extract<HoldingOutcome, { status: 'flagged' }>[];
  /** True after a Refresh that was skipped because one just ran. */
  readonly coolingDown: boolean;
  readonly refresh: () => void;
}

export function usePriceSync(
  store: Store,
  onChanged: () => void,
  options: { readonly settingsStore?: PriceSettingsStore; readonly fetchImpl?: FetchImpl; readonly now?: () => Date } = {},
): PriceSyncState {
  const settingsStore = options.settingsStore ?? priceSettingsStore();
  const settings = usePriceSettings(settingsStore);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SyncResult | null>(null);
  const inFlight = useRef(false);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const fetchImpl = options.fetchImpl;
  const nowFn = options.now;

  const run = useCallback(async (force: boolean): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRunning(true);
    try {
      const next = await syncPrices(store, settingsStore, nowFn?.() ?? new Date(), { force, ...(fetchImpl !== undefined ? { fetchImpl } : {}) });
      setResult(next);
      if (next.status === 'done' && next.added > 0) changed.current();
    } catch {
      setResult(null);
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
    flagged: result?.status === 'done' ? result.outcomes.filter((o): o is Extract<HoldingOutcome, { status: 'flagged' }> => o.status === 'flagged') : [],
    coolingDown: result?.status === 'skipped' && result.reason === 'cooldown',
    refresh: () => void run(true),
  };
}
