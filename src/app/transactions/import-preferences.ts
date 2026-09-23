/**
 * Remembered CSV column mappings (roadmap Stage 13).
 *
 * A bank's export keeps the same header row month after month, so the mapping
 * a user chose once is remembered per header signature and offered again.
 * Only column names and parsing choices are stored — never file contents,
 * amounts or any other financial data — in `localStorage`, which is a UI
 * preference store here. Every access is guarded: an unavailable store simply
 * means nothing is remembered.
 */

import type { AmountOrientation, ColumnMapping, CsvAmountFormat, CsvDateFormat, CsvDelimiter } from '../../import';

export const CSV_MAPPINGS_KEY = 'meridian.import.csvMappings.v1';
const MAX_REMEMBERED = 20;

export interface SavedCsvMapping {
  readonly mapping: ColumnMapping;
  readonly orientation: AmountOrientation;
  readonly dateFormat: CsvDateFormat;
  readonly amountFormat: CsvAmountFormat;
}

/** Stable identity of a header row under one delimiter. */
export function headerSignature(headers: readonly string[], delimiter: CsvDelimiter): string {
  return JSON.stringify([delimiter, ...headers]);
}

type Stored = Record<string, SavedCsvMapping & { readonly savedAt: number }>;

function readAll(): Stored {
  try {
    const raw = localStorage.getItem(CSV_MAPPINGS_KEY);
    if (raw === null) return {};
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Stored) : {};
  } catch {
    return {};
  }
}

function isStringOrUndefined(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

/** The remembered mapping for these headers, only if it still fits them. */
export function loadSavedMapping(headers: readonly string[], delimiter: CsvDelimiter): SavedCsvMapping | null {
  const entry = readAll()[headerSignature(headers, delimiter)];
  if (entry === undefined || typeof entry !== 'object' || entry === null) return null;
  const m = entry.mapping as Partial<ColumnMapping> | undefined;
  if (m === undefined || typeof m.date !== 'string' || typeof m.memo !== 'string' || typeof m.amount !== 'string') return null;
  if (![m.status, m.externalId, m.debit, m.credit].every(isStringOrUndefined)) return null;
  const used = [m.date, m.memo, m.amount, m.status, m.externalId, m.debit, m.credit].filter((v): v is string => typeof v === 'string' && v !== '');
  if (used.some((header) => !headers.includes(header))) return null;
  return {
    mapping: {
      date: m.date, memo: m.memo, amount: m.amount,
      ...(m.status !== undefined ? { status: m.status } : {}),
      ...(m.externalId !== undefined ? { externalId: m.externalId } : {}),
      ...(m.debit !== undefined ? { debit: m.debit } : {}),
      ...(m.credit !== undefined ? { credit: m.credit } : {}),
    },
    orientation: entry.orientation === 'positive-is-expense' ? 'positive-is-expense' : 'positive-is-income',
    dateFormat: entry.dateFormat ?? 'iso-or-us',
    amountFormat: entry.amountFormat ?? 'plain',
  };
}

/** Remember a mapping; returns false when the preference store is unavailable. */
export function saveMapping(headers: readonly string[], delimiter: CsvDelimiter, saved: SavedCsvMapping, now: number = Date.now()): boolean {
  try {
    const all = readAll();
    all[headerSignature(headers, delimiter)] = { ...saved, savedAt: now };
    const entries = Object.entries(all).sort((a, b) => b[1].savedAt - a[1].savedAt).slice(0, MAX_REMEMBERED);
    localStorage.setItem(CSV_MAPPINGS_KEY, JSON.stringify(Object.fromEntries(entries)));
    return true;
  } catch {
    return false;
  }
}

/** Forget every remembered mapping. */
export function clearSavedMappings(): void {
  try {
    localStorage.removeItem(CSV_MAPPINGS_KEY);
  } catch {
    // Nothing remembered is the same outcome.
  }
}
