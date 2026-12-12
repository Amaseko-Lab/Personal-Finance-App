/**
 * Automatic daily-close prices for holdings that have a symbol.
 *
 * Rules (see docs/architecture/FINANCIAL_ENGINE.md):
 *   - prices are exact: the close text goes through `UnitPrice.fromDecimalString`;
 *   - a price is only ever INSERTed for a date with no price yet, so a manual
 *     price (or an earlier fetch) is never replaced;
 *   - a quote in another currency than the holding is flagged and not saved,
 *     never converted;
 *   - a bar dated today in the exchange's time zone is skipped (not final);
 *   - each holding is all-or-nothing, and one failing symbol never blocks the
 *     others;
 *   - the "last fetched" day is recorded once the request got through, unless a
 *     problem that a retry could fix (no internet, key, limit, unreadable
 *     reply) occurred. Permanent per-holding problems (unknown or ambiguous
 *     symbol, currency mismatch) do not count, or one bad holding would refetch
 *     everything on every visit and burn the daily quota.
 * Only symbols and the person's own key leave the device.
 */

import { UnitPrice, createHoldingPrice, type Holding, type HoldingPrice } from '../../domain/investments';
import type { Store } from '../../store';
import { fetchDailyCloses, requestKey, type DailyCloses, type FetchImpl, type PriceFailure, type PriceRequest } from '../../market/twelve-data';
import { mapSymbol } from '../../market/symbols';
import type { PriceSettingsStore } from '../../market/price-settings';

/** A Refresh press within this long of the last attempt does nothing. */
export const REFRESH_COOLDOWN_MS = 60_000;
/** Trading days asked for: the first sync backfills about this many. */
export const BACKFILL_DAYS = 30;

export type FlagReason = PriceFailure | 'ambiguous-symbol' | 'currency-mismatch';

export type HoldingOutcome =
  | { readonly holdingId: string; readonly name: string; readonly symbol: string; readonly status: 'updated'; readonly added: number }
  | { readonly holdingId: string; readonly name: string; readonly symbol: string; readonly status: 'unchanged' }
  | { readonly holdingId: string; readonly name: string; readonly symbol: string; readonly status: 'flagged'; readonly reason: FlagReason; readonly message: string };

export type SyncResult =
  | { readonly status: 'skipped'; readonly reason: 'no-key' | 'already-today' | 'cooldown' | 'no-holdings' }
  | { readonly status: 'done'; readonly allOk: boolean; readonly added: number; readonly outcomes: readonly HoldingOutcome[] };

export interface SyncOptions {
  /** Refresh button: run even if prices were already fetched today (still limited by the cooldown). */
  readonly force?: boolean;
  readonly fetchImpl?: FetchImpl;
}

/** Plain-language text for a failure; `symbol` is the holding's own text. */
export function failureMessage(reason: FlagReason, symbol: string): string {
  switch (reason) {
    case 'offline': return 'No internet. Prices not changed.';
    case 'bad-key': return 'Twelve Data did not accept the key.';
    case 'rate-limit': return 'Daily limit reached; try tomorrow.';
    case 'unknown-symbol': return `Twelve Data does not know ${symbol}.`;
    case 'bad-response': return `Twelve Data sent prices for ${symbol} that could not be read. Prices not changed.`;
    case 'ambiguous-symbol': return `Cannot tell which market ${symbol} is on. Use a US ticker such as ANT, or D05.SI for Singapore.`;
    case 'currency-mismatch': return `Currency mismatch for ${symbol}: the quote is in a different currency than this holding. No price saved.`;
  }
}

const PERMANENT: ReadonlySet<FlagReason> = new Set<FlagReason>(['unknown-symbol', 'ambiguous-symbol', 'currency-mismatch']);

const lastAttempt = new WeakMap<PriceSettingsStore, number>();

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function localDay(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The calendar day it is `now` in `timeZone`; falls back to the local day for an unknown zone. */
export function dayInZone(now: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return localDay(now);
  }
}

function flag(holding: Holding, symbol: string, reason: FlagReason): HoldingOutcome {
  return { holdingId: holding.id, name: holding.name, symbol, status: 'flagged', reason, message: failureMessage(reason, symbol) };
}

/** The prices to record for one holding, or the reason none can be. */
function buildPrices(holding: Holding, closes: DailyCloses, now: Date): { readonly prices: HoldingPrice[] } | { readonly reason: FlagReason } {
  if (closes.currency !== holding.currency) return { reason: 'currency-mismatch' };
  const today = dayInZone(now, closes.exchangeTz);
  const prices: HoldingPrice[] = [];
  try {
    for (const bar of closes.bars) {
      if (bar.date >= today) continue;
      prices.push(createHoldingPrice({ holdingId: holding.id, date: bar.date, price: UnitPrice.fromDecimalString(bar.closeText, holding.currency) }));
    }
  } catch {
    return { reason: 'bad-response' };
  }
  return { prices };
}

export async function syncPrices(store: Store, settings: PriceSettingsStore, now: Date, options: SyncOptions = {}): Promise<SyncResult> {
  const { key, lastFetch } = settings.getSnapshot();
  if (key === undefined) return { status: 'skipped', reason: 'no-key' };
  if (options.force !== true && lastFetch?.date === localDay(now)) return { status: 'skipped', reason: 'already-today' };
  const previous = lastAttempt.get(settings);
  if (previous !== undefined && now.getTime() - previous < REFRESH_COOLDOWN_MS) return { status: 'skipped', reason: 'cooldown' };
  if (options.force === true && lastFetch !== null && now.getTime() - lastFetch.at < REFRESH_COOLDOWN_MS) return { status: 'skipped', reason: 'cooldown' };

  const holdings = (await store.holdings.list()).filter((h) => h.symbol !== undefined && h.symbol.trim() !== '');
  const active: Holding[] = [];
  for (const holding of holdings) {
    const account = await store.accounts.get(holding.accountId);
    if (account !== undefined && account.archived !== true) active.push(holding);
  }
  if (active.length === 0) return { status: 'skipped', reason: 'no-holdings' };

  lastAttempt.set(settings, now.getTime());
  const outcomes: HoldingOutcome[] = [];
  const mapped: { readonly holding: Holding; readonly request: PriceRequest }[] = [];
  for (const holding of active) {
    const symbol = holding.symbol!.trim();
    const result = mapSymbol(symbol);
    if (result.ok) mapped.push({ holding, request: result.value });
    else outcomes.push(flag(holding, symbol, 'ambiguous-symbol'));
  }

  const results = mapped.length === 0 ? new Map() : await fetchDailyCloses(mapped.map((m) => m.request), key, options.fetchImpl, BACKFILL_DAYS);
  for (const { holding, request } of mapped) {
    const symbol = holding.symbol!.trim();
    const result = results.get(requestKey(request));
    if (result === undefined || !result.ok) {
      outcomes.push(flag(holding, symbol, result === undefined ? 'bad-response' : result.failure));
      continue;
    }
    const built = buildPrices(holding, result.data, now);
    if ('reason' in built) {
      outcomes.push(flag(holding, symbol, built.reason));
      continue;
    }
    try {
      // One transaction per holding: all of its new prices, or none.
      const added = await store.transaction(async (tx) => {
        let count = 0;
        for (const price of built.prices) {
          if ((await tx.holdingPrices.get(holding.id, String(price.date))) !== undefined) continue;
          await tx.holdingPrices.upsert(price);
          count += 1;
        }
        return count;
      });
      outcomes.push(added > 0
        ? { holdingId: holding.id, name: holding.name, symbol, status: 'updated', added }
        : { holdingId: holding.id, name: holding.name, symbol, status: 'unchanged' });
    } catch {
      outcomes.push(flag(holding, symbol, 'bad-response'));
    }
  }

  const allOk = outcomes.every((o) => o.status !== 'flagged');
  const retryable = outcomes.some((o) => o.status === 'flagged' && !PERMANENT.has(o.reason));
  if (!retryable) settings.setLastFetch({ date: localDay(now), at: now.getTime() });
  const added = outcomes.reduce((sum, o) => sum + (o.status === 'updated' ? o.added : 0), 0);
  return { status: 'done', allOk, added, outcomes };
}
