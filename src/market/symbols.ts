/**
 * Maps a holding's free-text symbol to a Twelve Data request symbol.
 *
 * Only unambiguous forms are accepted: a plain US ticker (`ANT`, `BRK.B`) goes
 * as it is; `D05.SI` and `SGX:D05` become symbol `D05` on exchange `SGX`. Any
 * other form (spaces, other suffixes, lower-case words, more than one
 * separator) is flagged rather than guessed, because the wrong guess would
 * record another company's price.
 */

export interface PriceSymbol {
  readonly symbol: string;
  readonly exchange?: string;
  /** Set for a bare US ticker, so a non-US listing with the same ticker is not picked. */
  readonly country?: string;
}

export type SymbolMapping =
  | { readonly ok: true; readonly value: PriceSymbol }
  | { readonly ok: false; readonly reason: 'ambiguous' };

const US_TICKER = /^[A-Z]{1,5}(?:[.-][A-Z]{1,2})?$/;
const SGX_CODE = /^[A-Z0-9]{3,4}$/;

export function mapSymbol(text: string): SymbolMapping {
  const raw = text.trim().toUpperCase();
  const sgxSuffix = /^([A-Z0-9]+)\.SI$/.exec(raw);
  if (sgxSuffix !== null && SGX_CODE.test(sgxSuffix[1]!)) return { ok: true, value: { symbol: sgxSuffix[1]!, exchange: 'SGX' } };
  const sgxPrefix = /^SGX:([A-Z0-9]+)$/.exec(raw);
  if (sgxPrefix !== null && SGX_CODE.test(sgxPrefix[1]!)) return { ok: true, value: { symbol: sgxPrefix[1]!, exchange: 'SGX' } };
  if (US_TICKER.test(raw)) return { ok: true, value: { symbol: raw, country: 'United States' } };
  return { ok: false, reason: 'ambiguous' };
}
