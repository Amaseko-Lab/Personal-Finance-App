import { calendarDate, type CalendarDate, type TransactionStatus } from '../domain/ledger';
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
  type SourceIdentity,
} from './types';

export type {
  AcceptedImportRow,
  CommitReadyImport,
  DuplicateImportRow,
  ImportTransaction,
  InvalidImportRow,
  SourceIdentity,
} from './types';

export const CSV_ADAPTER_VERSION = 'csv-v1';

export interface ParsedCsvRow { readonly source: SourceIdentity; readonly fields: readonly string[] }
export interface ParsedCsv { readonly headers: readonly string[]; readonly rows: readonly ParsedCsvRow[] }

/**
 * Which file columns carry each role. `amount` holds one signed amount column;
 * alternatively a bank export with separate non-negative `debit` (money out)
 * and `credit` (money in) columns maps both and leaves `amount` empty.
 */
export interface ColumnMapping {
  readonly date: string;
  readonly memo: string;
  readonly amount: string;
  readonly status?: string;
  readonly externalId?: string;
  readonly debit?: string;
  readonly credit?: string;
}
export type AmountOrientation = 'positive-is-income' | 'positive-is-expense';

/** The field separator. Chosen explicitly by the user — never sniffed. */
export type CsvDelimiter = ',' | ';' | '\t';

/**
 * The date shape of the mapped date column. `iso-or-us` is the original Stage 6
 * policy (ISO `YYYY-MM-DD` or US `MM/DD/YYYY`); the others are explicit
 * alternatives so a day-first export is never mis-read as month-first.
 */
export type CsvDateFormat = 'iso-or-us' | 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'DD.MM.YYYY' | 'YYYY/MM/DD';

/**
 * How amounts are written. `plain` is the original strict grammar
 * (`[+-]digits[.dd]`). `us-grouped` additionally accepts a leading currency
 * symbol, well-formed `,` thousands groups and `(12.00)` negatives;
 * `eu-grouped` the same with `.` thousands groups and a `,` decimal mark.
 */
export type CsvAmountFormat = 'plain' | 'us-grouped' | 'eu-grouped';

export const CSV_DATE_FORMATS: readonly CsvDateFormat[] = ['iso-or-us', 'YYYY-MM-DD', 'MM/DD/YYYY', 'DD/MM/YYYY', 'DD.MM.YYYY', 'YYYY/MM/DD'];
export const CSV_AMOUNT_FORMATS: readonly CsvAmountFormat[] = ['plain', 'us-grouped', 'eu-grouped'];

export type MappingValidation =
  | { readonly ok: true; readonly indexes: Readonly<{ date: number; memo: number; amount?: number; status?: number; externalId?: number; debit?: number; credit?: number }> }
  | { readonly ok: false; readonly errors: readonly string[] };

export type CsvImportPreview = ImportPreview;

export interface BuildCsvImportPreviewInput {
  readonly csv: string;
  readonly mapping: ColumnMapping;
  readonly accountId: string;
  readonly orientation: AmountOrientation;
  readonly currency?: CurrencyCode;
  readonly previouslyPersistedKeys?: ReadonlySet<string>;
  readonly delimiter?: CsvDelimiter;
  readonly dateFormat?: CsvDateFormat;
  readonly amountFormat?: CsvAmountFormat;
}

export function parseCsv(csv: string, delimiter: CsvDelimiter = ','): ParsedCsv {
  if (csv.startsWith('\uFEFF')) csv = csv.slice(1);
  if (/[\0\uD800-\uDFFF]/u.test(csv)) throw new Error('CSV must be valid UTF-8 text');
  const records: Array<{ source: SourceIdentity; fields: string[] }> = [];
  let fields: string[] = [];
  let field = '';
  let quoted = false;
  let afterQuote = false;
  let line = 1;
  let record = 1;
  let recordLine = 1;

  const finishRecord = (): void => {
    fields.push(field);
    if (!(fields.length === 1 && fields[0] === '')) {
      records.push({ source: { record, line: recordLine }, fields });
    }
    fields = [];
    field = '';
    afterQuote = false;
    record += 1;
  };

  for (let i = 0; i < csv.length; i += 1) {
    const char = csv[i]!;
    if (quoted) {
      if (char === '"') {
        if (csv[i + 1] === '"') { field += '"'; i += 1; }
        else { quoted = false; afterQuote = true; }
      } else {
        field += char;
        if (char === '\n') line += 1;
        else if (char === '\r' && csv[i + 1] !== '\n') line += 1;
      }
      continue;
    }
    if (afterQuote && char !== delimiter && char !== '\r' && char !== '\n') {
      throw new Error(`invalid CSV character after closing quote at line ${line}`);
    }
    if (char === '"') {
      if (field.length !== 0) throw new Error(`invalid quote in unquoted field at line ${line}`);
      quoted = true;
    } else if (char === delimiter) {
      fields.push(field); field = ''; afterQuote = false;
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && csv[i + 1] !== '\n') {
        throw new Error(`bare carriage return at line ${line}; use LF or CRLF line endings`);
      }
      if (char === '\r') i += 1;
      finishRecord();
      line += 1;
      recordLine = line;
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error(`unterminated quoted CSV field starting at line ${recordLine}`);
  if (field.length > 0 || fields.length > 0 || afterQuote) finishRecord();
  if (records.length === 0) throw new Error('CSV header is missing');
  const [header, ...body] = records;
  const headers = header!.fields;
  if (headers.some((value) => value.length === 0)) throw new Error('CSV headers must be non-empty');
  if (new Set(headers).size !== headers.length) throw new Error('CSV headers must be unique');
  return freeze({ headers: freeze([...headers]), rows: freeze(body.map((row) => freeze({ source: freeze(row.source), fields: freeze([...row.fields]) }))) });
}

/**
 * A human hint when a file parsed with one delimiter looks like it uses
 * another (a single header containing `;` or a tab). Advisory only — the user
 * still chooses the delimiter explicitly.
 */
export function suggestDelimiter(headers: readonly string[], current: CsvDelimiter): CsvDelimiter | null {
  if (headers.length !== 1) return null;
  const only = headers[0]!;
  if (current !== ';' && only.includes(';')) return ';';
  if (current !== '\t' && only.includes('\t')) return '\t';
  if (current !== ',' && only.includes(',')) return ',';
  return null;
}

/** True when the mapping uses separate debit/credit columns instead of one amount column. */
export function usesDebitCredit(mapping: ColumnMapping): boolean {
  return mapping.amount === '' && (mapping.debit !== undefined || mapping.credit !== undefined);
}

export function validateColumnMapping(headers: readonly string[], mapping: ColumnMapping): MappingValidation {
  const errors: string[] = [];
  const split = usesDebitCredit(mapping);
  const entries = [
    ['date', mapping.date], ['memo', mapping.memo],
    ...(split ? [] : [['amount', mapping.amount]]),
    ...(mapping.status !== undefined ? [['status', mapping.status]] : []),
    ...(mapping.externalId !== undefined ? [['externalId', mapping.externalId]] : []),
    ...(split ? [['debit', mapping.debit ?? ''], ['credit', mapping.credit ?? '']] : []),
  ] as const;
  if (!split && (mapping.debit !== undefined || mapping.credit !== undefined)) {
    errors.push('map either one amount column or both debit and credit columns, not both');
  }
  for (const [role, header] of entries) {
    if (header.length === 0) errors.push(`${role} mapping is required when supplied`);
    else if (!headers.includes(header)) errors.push(`${role} mapping references missing header '${header}'`);
  }
  const selected = entries.map((entry) => entry[1]).filter(Boolean);
  if (new Set(selected).size !== selected.length) errors.push('each mapped column must be distinct');
  if (errors.length > 0) return freeze({ ok: false as const, errors: freeze(errors) });
  const index = (name: string): number => headers.indexOf(name);
  const indexes = {
    date: index(mapping.date), memo: index(mapping.memo),
    ...(split ? { debit: index(mapping.debit!), credit: index(mapping.credit!) } : { amount: index(mapping.amount) }),
    ...(mapping.status !== undefined ? { status: index(mapping.status) } : {}),
    ...(mapping.externalId !== undefined ? { externalId: index(mapping.externalId) } : {}),
  };
  return freeze({ ok: true as const, indexes: freeze(indexes) });
}

export function buildCsvImportPreview(input: BuildCsvImportPreviewInput): CsvImportPreview {
  if (input.accountId.length === 0) throw new Error('destination account is required');
  const parsed = parseCsv(input.csv, input.delimiter ?? ',');
  const validation = validateColumnMapping(parsed.headers, input.mapping);
  if (!validation.ok) throw new Error(`invalid column mapping: ${validation.errors.join('; ')}`);
  const indexes = validation.indexes;
  const currency = input.currency ?? DEFAULT_CURRENCY;
  const dateFormat = input.dateFormat ?? 'iso-or-us';
  const amountFormat = input.amountFormat ?? 'plain';
  // Check every mapped amount cell before row validation can short-circuit.
  // Like OFX, a currency mismatch blocks the whole file, including valid rows.
  if (amountFormat !== 'plain') {
    const pattern = amountFormat === 'us-grouped' ? US_GROUPED_RE : EU_GROUPED_RE;
    const amountIndexes = [indexes.amount, indexes.debit, indexes.credit].filter((index): index is number => index !== undefined);
    for (const row of parsed.rows) {
      for (const index of amountIndexes) assertSymbolCurrency(pattern.exec(row.fields[index] ?? '')?.[3], currency);
    }
  }
  const rows: ImportPreviewRow[] = [];
  const seen = new Set<string>();

  for (const row of parsed.rows) {
    const reasons: string[] = [];
    if (row.fields.length !== parsed.headers.length) reasons.push(`expected ${parsed.headers.length} columns but found ${row.fields.length}`);
    let date: CalendarDate | undefined;
    let amount: Money | undefined;
    let status: TransactionStatus | undefined;
    const rawDate = row.fields[indexes.date] ?? '';
    const rawStatus = indexes.status === undefined ? '' : (row.fields[indexes.status] ?? '');
    const memo = normalizeMemo(row.fields[indexes.memo] ?? '');
    try { date = normalizeDate(rawDate, dateFormat); } catch (error) { reasons.push(errorMessage(error, 'invalid date')); }
    try {
      if (indexes.amount !== undefined) {
        const parsedAmount = parseAmount(row.fields[indexes.amount] ?? '', amountFormat, currency);
        if (parsedAmount.isZero()) throw new Error('amount must be non-zero');
        amount = input.orientation === 'positive-is-expense' ? parsedAmount.negated() : parsedAmount;
      } else {
        amount = debitCreditAmount(row.fields[indexes.debit!] ?? '', row.fields[indexes.credit!] ?? '', amountFormat, currency);
      }
      if (amount.minorUnits < I64_MIN || amount.minorUnits > I64_MAX) throw new Error('amount exceeds signed 64-bit storage range');
    } catch (error) { amount = undefined; reasons.push(errorMessage(error, 'invalid amount')); }
    if (rawStatus === '' || rawStatus === 'cleared') status = 'cleared';
    else if (rawStatus === 'pending') status = 'pending';
    else reasons.push(`invalid status '${rawStatus}' (expected cleared, pending, or blank)`);
    if (reasons.length > 0 || date === undefined || amount === undefined || status === undefined) {
      const bad: InvalidImportRow = freeze({ source: row.source, fields: row.fields, reasons: freeze(reasons) });
      rows.push(bad); continue;
    }
    const kind: ImportTransaction['kind'] = amount.isPositive() ? 'income' : 'expense';
    const transaction = freeze({ accountId: input.accountId, date, amount, kind, status, splits: freeze([] as []), memo });
    const externalId = indexes.externalId === undefined ? undefined : row.fields[indexes.externalId];
    const dedupeKey = makeDedupeKey(CSV_ADAPTER_VERSION, input.accountId, externalId, transaction);
    const base: AcceptedImportRow = freeze({ source: row.source, transaction, dedupeKey, ...(externalId !== undefined && externalId !== '' ? { externalId } : {}) });
    const prior = input.previouslyPersistedKeys?.has(dedupeKey) ?? false;
    if (seen.has(dedupeKey) || prior) {
      const dup: DuplicateImportRow = freeze({ ...base, duplicateOf: prior ? 'previous-import' as const : 'same-file' as const });
      rows.push(dup);
    } else {
      seen.add(dedupeKey); rows.push(base);
    }
  }
  return assemblePreview(CSV_ADAPTER_VERSION, input.accountId, Money.zero(currency), rows);
}

const DATE_PATTERNS: Readonly<Record<Exclude<CsvDateFormat, 'iso-or-us'>, { re: RegExp; order: readonly ['y' | 'm' | 'd', 'y' | 'm' | 'd', 'y' | 'm' | 'd'] }>> = {
  'YYYY-MM-DD': { re: /^(\d{4})-(\d{2})-(\d{2})$/, order: ['y', 'm', 'd'] },
  'MM/DD/YYYY': { re: /^(\d{2})\/(\d{2})\/(\d{4})$/, order: ['m', 'd', 'y'] },
  'DD/MM/YYYY': { re: /^(\d{2})\/(\d{2})\/(\d{4})$/, order: ['d', 'm', 'y'] },
  'DD.MM.YYYY': { re: /^(\d{2})\.(\d{2})\.(\d{4})$/, order: ['d', 'm', 'y'] },
  'YYYY/MM/DD': { re: /^(\d{4})\/(\d{2})\/(\d{2})$/, order: ['y', 'm', 'd'] },
};

export function normalizeDate(raw: string, format: CsvDateFormat = 'iso-or-us'): CalendarDate {
  if (raw !== raw.trim()) throw new Error('date must not contain whitespace');
  if (format === 'iso-or-us') {
    const us = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
    return calendarDate(us === null ? raw : `${us[3]}-${us[1]}-${us[2]}`);
  }
  const pattern = DATE_PATTERNS[format];
  const match = pattern.re.exec(raw);
  if (match === null) throw new Error(`invalid calendar date '${raw}' (expected ${format})`);
  const parts: Record<'y' | 'm' | 'd', string> = { y: '', m: '', d: '' };
  pattern.order.forEach((part, index) => { parts[part] = match[index + 1]!; });
  return calendarDate(`${parts.y}-${parts.m}-${parts.d}`);
}

const US_GROUPED_RE = /^(-)?(\()?([$€£¥])?(\d{1,3}(?:,\d{3})*|\d+)(\.\d{1,2})?(\))?$/;
const EU_GROUPED_RE = /^(-)?(\()?([$€£¥])?(\d{1,3}(?:\.\d{3})*|\d+)(,\d{1,2})?(\))?$/;

// Currencies each symbol can stand for. € and £ are unambiguous; $ is shared by
// many dollar and peso currencies, and ¥ by the yen and the yuan, so those only
// reject accounts in a currency the symbol can never mean (e.g. $ into GBP).
const SYMBOL_CURRENCIES: Readonly<Record<string, { readonly label: string; readonly codes: ReadonlySet<string> }>> = {
  '€': { label: 'EUR', codes: new Set(['EUR']) },
  '£': { label: 'GBP', codes: new Set(['GBP']) },
  '$': {
    label: 'USD or another dollar currency',
    codes: new Set([
      'USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'TWD', 'MXN', 'ARS', 'CLP', 'COP', 'UYU', 'BND', 'BSD', 'BBD',
      'BZD', 'BMD', 'KYD', 'FJD', 'GYD', 'JMD', 'LRD', 'NAD', 'SBD', 'SRD', 'TTD', 'XCD', 'DOP', 'CUP',
    ]),
  },
  '¥': { label: 'JPY or CNY', codes: new Set(['JPY', 'CNY']) },
};

function assertSymbolCurrency(symbol: string | undefined, currency: CurrencyCode): void {
  if (symbol === undefined) return;
  const meaning = SYMBOL_CURRENCIES[symbol];
  if (meaning !== undefined && !meaning.codes.has(currency)) {
    throw new Error(`the CSV amount uses ${symbol} (${meaning.label}) but the destination account is in ${currency}; currencies are never converted. Choose an account in the file's currency or a file in ${currency}.`);
  }
}

/**
 * Parse one amount cell into exact `Money` under the chosen format. Anything
 * the format does not describe is rejected — never rounded or guessed.
 */
export function parseAmount(raw: string, format: CsvAmountFormat, currency: CurrencyCode): Money {
  if (format === 'plain') return Money.fromDecimalString(raw, currency);
  const re = format === 'us-grouped' ? US_GROUPED_RE : EU_GROUPED_RE;
  const match = re.exec(raw);
  if (match === null) {
    throw new Error(`invalid amount '${raw}' for the ${format === 'us-grouped' ? '1,234.56' : '1.234,56'} format`);
  }
  const [, minus, open, symbol, whole, fraction, close] = match;
  if ((open === undefined) !== (close === undefined)) throw new Error(`invalid amount '${raw}' (unbalanced parentheses)`);
  if (minus !== undefined && open !== undefined) throw new Error(`invalid amount '${raw}' (both a minus sign and parentheses)`);
  assertSymbolCurrency(symbol, currency);
  const digits = whole!.replace(/[.,]/g, '');
  const decimals = fraction === undefined ? '' : `.${fraction.slice(1)}`;
  const value = Money.fromDecimalString(`${digits}${decimals}`, currency);
  return minus !== undefined || open !== undefined ? value.negated() : value;
}

/**
 * Separate debit (money out) and credit (money in) columns: exactly one must
 * hold a positive magnitude; the other must be blank or zero. Negative values
 * are rejected because their meaning would be a guess.
 */
function debitCreditAmount(rawDebit: string, rawCredit: string, format: CsvAmountFormat, currency: CurrencyCode): Money {
  const read = (raw: string, label: string): Money | null => {
    if (raw === '') return null;
    const value = parseAmount(raw, format, currency);
    if (value.isNegative()) throw new Error(`${label} amount '${raw}' must not be negative`);
    return value.isZero() ? null : value;
  };
  const debit = read(rawDebit, 'debit');
  const credit = read(rawCredit, 'credit');
  if (debit !== null && credit !== null) throw new Error('both debit and credit hold an amount; exactly one is expected');
  if (debit === null && credit === null) throw new Error('amount must be non-zero (debit and credit are both empty)');
  return credit ?? debit!.negated();
}
