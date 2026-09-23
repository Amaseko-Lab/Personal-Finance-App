/**
 * QIF (Quicken Interchange Format) adapter (roadmap Stage 13).
 *
 * Supports the cash-account register types banks still export:
 * `!Type:Bank`, `!Type:Cash`, `!Type:CCard`, `!Type:Oth A`, `!Type:Oth L`.
 * Investment (`!Type:Invst`), memorized-transaction and list sections are
 * rejected as unsupported rather than half-read.
 *
 * Fields used: `D` date, `T` (or `U`) amount, `P` payee, `M` memo, `N` check
 * number, `C` cleared flag. Split lines (`S`/`E`/`$`) are not imported as
 * splits — the parent amount is imported once and the row carries a note, so a
 * split is never synthesized from a file.
 *
 * Semantics (documented, never guessed):
 *   - Amounts are signed from the account's side: positive is money in
 *     (`income`), negative is money out (`expense`). `,` thousands separators
 *     are accepted (QIF writes them); everything else is the strict decimal
 *     grammar.
 *   - QIF dates are ambiguous, so the day/month order is an explicit choice.
 *     Separators `/`, `-`, `.` and Quicken's `'` before a 2-digit year are
 *     accepted; a 2-digit year after `'` is 20YY, otherwise years below 50 are
 *     20YY and the rest 19YY.
 *   - QIF has no bank "pending" concept: every row is imported as `cleared`.
 *   - There is no transaction id, so dedupe uses the normalized
 *     (date, amount, status, memo) tuple under `qif-v1`.
 */

import { calendarDate, type CalendarDate } from '../domain/ledger';
import { Money, type CurrencyCode, DEFAULT_CURRENCY } from '../domain/money';
import {
  assemblePreview,
  errorMessage,
  freeze,
  I64_MAX,
  I64_MIN,
  makeDedupeKey,
  normalizeMemo,
  type AcceptedImportRow,
  type DuplicateImportRow,
  type ImportPreview,
  type ImportPreviewRow,
  type ImportTransaction,
  type InvalidImportRow,
} from './types';

export const QIF_ADAPTER_VERSION = 'qif-v1';

export type QifDateOrder = 'month-first' | 'day-first';

const SUPPORTED_TYPES = new Map<string, string>([
  ['bank', 'Bank'],
  ['cash', 'Cash'],
  ['ccard', 'Credit card'],
  ['oth a', 'Other asset'],
  ['oth l', 'Other liability'],
]);

export interface QifRecord {
  readonly record: number;
  readonly line: number;
  readonly date: string | undefined;
  readonly amount: string | undefined;
  readonly amountU: string | undefined;
  readonly payee: string | undefined;
  readonly memo: string | undefined;
  readonly checkNumber: string | undefined;
  readonly cleared: string | undefined;
  readonly hasSplits: boolean;
}

export interface ParsedQif {
  /** Human name of the register type (e.g. `Bank`). */
  readonly type: string;
  readonly records: readonly QifRecord[];
}

export function looksLikeQif(text: string): boolean {
  const first = text.replace(/^\uFEFF/, '').split(/\r?\n/).find((line) => line.trim() !== '');
  return first !== undefined && /^!Type:/i.test(first.trim());
}

/** Parse a QIF register. Throws on an unsupported type or structure. */
export function parseQif(text: string): ParsedQif {
  if (text.startsWith('\uFEFF')) text = text.slice(1);
  if (/\0/.test(text)) throw new Error('QIF file contains binary data');
  const lines = text.split(/\r?\n/);
  let index = 0;
  while (index < lines.length && lines[index]!.trim() === '') index += 1;
  const header = lines[index]?.trim() ?? '';
  const typeMatch = /^!Type:(.+)$/i.exec(header);
  if (typeMatch === null) throw new Error('not a QIF file: the first line must be a !Type: header');
  const typeKey = typeMatch[1]!.trim().toLowerCase();
  const type = SUPPORTED_TYPES.get(typeKey);
  if (type === undefined) {
    throw new Error(`QIF type '${typeMatch[1]!.trim()}' is not supported (bank, cash, credit card and other asset/liability registers only)`);
  }
  const records: QifRecord[] = [];
  let fields: Record<string, string> = {};
  let firstLine = 0;
  let hasSplits = false;
  let seen = false;
  for (let i = index + 1; i < lines.length; i += 1) {
    const raw = lines[i]!;
    const lineNo = i + 1;
    if (raw.trim() === '') continue;
    if (raw.startsWith('!')) {
      throw new Error(`QIF section '${raw.trim()}' at line ${lineNo} is not supported (one register per file)`);
    }
    if (raw.trim() === '^') {
      if (seen) {
        records.push(freeze({
          record: records.length + 1,
          line: firstLine,
          date: fields.D,
          amount: fields.T,
          amountU: fields.U,
          payee: fields.P,
          memo: fields.M,
          checkNumber: fields.N,
          cleared: fields.C,
          hasSplits,
        }));
      }
      fields = {};
      hasSplits = false;
      seen = false;
      continue;
    }
    if (!seen) { firstLine = lineNo; seen = true; }
    const code = raw[0]!;
    const value = raw.slice(1).trim();
    if (code === 'S' || code === 'E' || code === '$') { hasSplits = true; continue; }
    if (fields[code] === undefined) fields[code] = value;
  }
  if (seen) throw new Error(`the last QIF record starting at line ${firstLine} is not terminated by '^' (the file may be truncated)`);
  return freeze({ type, records: freeze(records) });
}

/** A QIF date under the explicitly chosen day/month order. */
export function qifDate(raw: string, order: QifDateOrder): CalendarDate {
  const match = /^(\d{1,2})[/.-](\d{1,2})(?:([/.-])|('))(\d{2}|\d{4})$/.exec(raw.replace(/\s+/g, ''));
  if (match === null) throw new Error(`invalid QIF date '${raw}'`);
  const [, first, second, , apostrophe, yearRaw] = match;
  let year = Number(yearRaw);
  if (yearRaw!.length === 2) year = apostrophe !== undefined ? 2000 + year : year < 50 ? 2000 + year : 1900 + year;
  const monthNumber = Number(order === 'month-first' ? first : second);
  const day = Number(order === 'month-first' ? second : first);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return calendarDate(`${String(year).padStart(4, '0')}-${pad(monthNumber)}-${pad(day)}`);
}

/** A QIF amount: optional sign, `,` thousands groups, up to two decimals. */
export function qifAmount(raw: string, currency: CurrencyCode): Money {
  const trimmed = raw.trim();
  if (!/^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(trimmed)) throw new Error(`invalid QIF amount '${raw}'`);
  return Money.fromDecimalString(trimmed.replace(/,/g, ''), currency);
}

export interface BuildQifImportPreviewInput {
  readonly parsed: ParsedQif;
  readonly accountId: string;
  readonly dateOrder: QifDateOrder;
  readonly currency?: CurrencyCode;
  readonly previouslyPersistedKeys?: ReadonlySet<string>;
}

export function buildQifImportPreview(input: BuildQifImportPreviewInput): ImportPreview {
  if (input.accountId.length === 0) throw new Error('destination account is required');
  const currency = input.currency ?? DEFAULT_CURRENCY;
  const rows: ImportPreviewRow[] = [];
  const seen = new Set<string>();
  for (const rec of input.parsed.records) {
    const reasons: string[] = [];
    const notes: string[] = [];
    let date: CalendarDate | undefined;
    let amount: Money | undefined;
    if (rec.date === undefined) reasons.push('D (date) is missing');
    else { try { date = qifDate(rec.date, input.dateOrder); } catch (error) { reasons.push(errorMessage(error, 'invalid date')); } }
    const rawAmount = rec.amount ?? rec.amountU;
    if (rawAmount === undefined) reasons.push('T (amount) is missing');
    else {
      try {
        amount = qifAmount(rawAmount, currency);
        if (rec.amount !== undefined && rec.amountU !== undefined && !qifAmount(rec.amountU, currency).equals(amount)) {
          throw new Error(`T amount '${rec.amount}' and U amount '${rec.amountU}' disagree`);
        }
        if (amount.isZero()) throw new Error('amount must be non-zero');
        if (amount.minorUnits < I64_MIN || amount.minorUnits > I64_MAX) throw new Error('amount exceeds signed 64-bit storage range');
      } catch (error) { amount = undefined; reasons.push(errorMessage(error, 'invalid amount')); }
    }
    const fields = [rec.date ?? '', rawAmount ?? '', rec.payee ?? '', rec.memo ?? '', rec.checkNumber ?? ''];
    const source = freeze({ record: rec.record, line: rec.line });
    if (reasons.length > 0 || date === undefined || amount === undefined) {
      const bad: InvalidImportRow = freeze({ source, fields: freeze(fields), reasons: freeze(reasons) });
      rows.push(bad);
      continue;
    }
    if (rec.hasSplits) notes.push('The file splits this transaction across categories; it is imported once, uncategorized. Split it in Meridian if needed.');
    const memo = qifMemo(rec);
    const kind: ImportTransaction['kind'] = amount.isPositive() ? 'income' : 'expense';
    const transaction = freeze({ accountId: input.accountId, date, amount, kind, status: 'cleared' as const, splits: freeze([] as []), memo });
    const dedupeKey = makeDedupeKey(QIF_ADAPTER_VERSION, input.accountId, undefined, transaction);
    const base: AcceptedImportRow = freeze({ source, transaction, dedupeKey, ...(notes.length > 0 ? { notes: freeze(notes) } : {}) });
    const prior = input.previouslyPersistedKeys?.has(dedupeKey) ?? false;
    if (seen.has(dedupeKey) || prior) {
      const dup: DuplicateImportRow = freeze({ ...base, duplicateOf: prior ? 'previous-import' as const : 'same-file' as const });
      rows.push(dup);
    } else {
      seen.add(dedupeKey);
      rows.push(base);
    }
  }
  return assemblePreview(QIF_ADAPTER_VERSION, input.accountId, Money.zero(currency), rows);
}

function qifMemo(rec: QifRecord): string {
  const payee = normalizeMemo(rec.payee ?? '');
  const memo = normalizeMemo(rec.memo ?? '');
  if (payee !== '' && memo !== '' && !payee.toLowerCase().includes(memo.toLowerCase())) return `${payee} — ${memo}`;
  if (payee !== '') return payee;
  if (memo !== '') return memo;
  if (rec.checkNumber !== undefined && rec.checkNumber !== '') return `Check ${normalizeMemo(rec.checkNumber)}`;
  return 'QIF transaction';
}
