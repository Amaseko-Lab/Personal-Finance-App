import { calendarDate, type CalendarDate, type TransactionKind, type TransactionStatus } from '../domain/ledger';
import { Money, type CurrencyCode, DEFAULT_CURRENCY } from '../domain/money';

export const CSV_ADAPTER_VERSION = 'csv-v1';
const I64_MIN = -(1n << 63n);
const I64_MAX = (1n << 63n) - 1n;

export interface SourceIdentity { readonly record: number; readonly line: number }
export interface ParsedCsvRow { readonly source: SourceIdentity; readonly fields: readonly string[] }
export interface ParsedCsv { readonly headers: readonly string[]; readonly rows: readonly ParsedCsvRow[] }
export interface ColumnMapping {
  readonly date: string;
  readonly memo: string;
  readonly amount: string;
  readonly status?: string;
  readonly externalId?: string;
}
export type AmountOrientation = 'positive-is-income' | 'positive-is-expense';
export type MappingValidation =
  | { readonly ok: true; readonly indexes: Readonly<{ date: number; memo: number; amount: number; status?: number; externalId?: number }> }
  | { readonly ok: false; readonly errors: readonly string[] };
export interface ImportTransaction {
  readonly accountId: string;
  readonly date: CalendarDate;
  readonly amount: Money;
  readonly kind: Extract<TransactionKind, 'income' | 'expense'>;
  readonly status: TransactionStatus;
  readonly splits: readonly [];
  readonly memo: string;
}
export interface AcceptedImportRow {
  readonly source: SourceIdentity;
  readonly transaction: ImportTransaction;
  readonly dedupeKey: string;
  readonly externalId?: string;
}
export interface InvalidImportRow {
  readonly source: SourceIdentity;
  readonly fields: readonly string[];
  readonly reasons: readonly string[];
}
export interface DuplicateImportRow extends AcceptedImportRow {
  readonly duplicateOf: 'same-file' | 'previous-import';
}
export interface CommitReadyImport {
  readonly adapterVersion: typeof CSV_ADAPTER_VERSION;
  readonly accountId: string;
  readonly transactions: readonly ImportTransaction[];
  readonly provenance: readonly Readonly<{ source: SourceIdentity; dedupeKey: string; externalId?: string }>[];
}
export interface CsvImportPreview {
  readonly groups: Readonly<{
    accepted: readonly AcceptedImportRow[];
    invalid: readonly InvalidImportRow[];
    duplicate: readonly DuplicateImportRow[];
    excluded: readonly (InvalidImportRow | DuplicateImportRow)[];
  }>;
  readonly rows: readonly (AcceptedImportRow | InvalidImportRow | DuplicateImportRow)[];
  readonly acceptedTotal: Money;
  readonly commitReady: CommitReadyImport;
}
export interface BuildCsvImportPreviewInput {
  readonly csv: string;
  readonly mapping: ColumnMapping;
  readonly accountId: string;
  readonly orientation: AmountOrientation;
  readonly currency?: CurrencyCode;
  readonly previouslyPersistedKeys?: ReadonlySet<string>;
}

export function parseCsv(csv: string): ParsedCsv {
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
    if (afterQuote && char !== ',' && char !== '\r' && char !== '\n') {
      throw new Error(`invalid CSV character after closing quote at line ${line}`);
    }
    if (char === '"') {
      if (field.length !== 0) throw new Error(`invalid quote in unquoted field at line ${line}`);
      quoted = true;
    } else if (char === ',') {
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

export function validateColumnMapping(headers: readonly string[], mapping: ColumnMapping): MappingValidation {
  const errors: string[] = [];
  const entries = [
    ['date', mapping.date], ['memo', mapping.memo], ['amount', mapping.amount],
    ...(mapping.status !== undefined ? [['status', mapping.status]] : []),
    ...(mapping.externalId !== undefined ? [['externalId', mapping.externalId]] : []),
  ] as const;
  for (const [role, header] of entries) {
    if (header.length === 0) errors.push(`${role} mapping is required when supplied`);
    else if (!headers.includes(header)) errors.push(`${role} mapping references missing header '${header}'`);
  }
  const selected = entries.map((entry) => entry[1]).filter(Boolean);
  if (new Set(selected).size !== selected.length) errors.push('each mapped column must be distinct');
  if (errors.length > 0) return freeze({ ok: false as const, errors: freeze(errors) });
  const index = (name: string): number => headers.indexOf(name);
  const indexes = {
    date: index(mapping.date), memo: index(mapping.memo), amount: index(mapping.amount),
    ...(mapping.status !== undefined ? { status: index(mapping.status) } : {}),
    ...(mapping.externalId !== undefined ? { externalId: index(mapping.externalId) } : {}),
  };
  return freeze({ ok: true as const, indexes: freeze(indexes) });
}

export function buildCsvImportPreview(input: BuildCsvImportPreviewInput): CsvImportPreview {
  if (input.accountId.length === 0) throw new Error('destination account is required');
  const parsed = parseCsv(input.csv);
  const validation = validateColumnMapping(parsed.headers, input.mapping);
  if (!validation.ok) throw new Error(`invalid column mapping: ${validation.errors.join('; ')}`);
  const currency = input.currency ?? DEFAULT_CURRENCY;
  const accepted: AcceptedImportRow[] = [];
  const invalid: InvalidImportRow[] = [];
  const duplicate: DuplicateImportRow[] = [];
  const rows: Array<AcceptedImportRow | InvalidImportRow | DuplicateImportRow> = [];
  const seen = new Set<string>();

  for (const row of parsed.rows) {
    const reasons: string[] = [];
    if (row.fields.length !== parsed.headers.length) reasons.push(`expected ${parsed.headers.length} columns but found ${row.fields.length}`);
    let date: CalendarDate | undefined;
    let amount: Money | undefined;
    let status: TransactionStatus | undefined;
    const rawDate = row.fields[validation.indexes.date] ?? '';
    const rawAmount = row.fields[validation.indexes.amount] ?? '';
    const rawStatus = validation.indexes.status === undefined ? '' : (row.fields[validation.indexes.status] ?? '');
    const memo = normalizeMemo(row.fields[validation.indexes.memo] ?? '');
    try { date = normalizeDate(rawDate); } catch (error) { reasons.push(message(error, 'invalid date')); }
    try {
      const parsedAmount = Money.fromDecimalString(rawAmount, currency);
      if (parsedAmount.isZero()) throw new Error('amount must be non-zero');
      amount = input.orientation === 'positive-is-expense' ? parsedAmount.negated() : parsedAmount;
      if (amount.minorUnits < I64_MIN || amount.minorUnits > I64_MAX) throw new Error('amount exceeds signed 64-bit storage range');
    } catch (error) { reasons.push(message(error, 'invalid amount')); }
    if (rawStatus === '' || rawStatus === 'cleared') status = 'cleared';
    else if (rawStatus === 'pending') status = 'pending';
    else reasons.push(`invalid status '${rawStatus}' (expected cleared, pending, or blank)`);
    if (reasons.length > 0 || date === undefined || amount === undefined || status === undefined) {
      const bad = freeze({ source: row.source, fields: row.fields, reasons: freeze(reasons) });
      invalid.push(bad); rows.push(bad); continue;
    }
    const kind: ImportTransaction['kind'] = amount.isPositive() ? 'income' : 'expense';
    const transaction = freeze({ accountId: input.accountId, date, amount, kind, status, splits: freeze([] as []), memo });
    const externalId = validation.indexes.externalId === undefined ? undefined : row.fields[validation.indexes.externalId];
    const dedupeKey = makeDedupeKey(input.accountId, externalId, transaction);
    const base = freeze({ source: row.source, transaction, dedupeKey, ...(externalId !== undefined && externalId !== '' ? { externalId } : {}) });
    const prior = input.previouslyPersistedKeys?.has(dedupeKey) ?? false;
    if (seen.has(dedupeKey) || prior) {
      const dup = freeze({ ...base, duplicateOf: prior ? 'previous-import' as const : 'same-file' as const });
      duplicate.push(dup); rows.push(dup);
    } else {
      seen.add(dedupeKey); accepted.push(base); rows.push(base);
    }
  }
  let total = Money.zero(currency);
  for (const row of accepted) total = total.plus(row.transaction.amount);
  const excluded = freeze([...invalid, ...duplicate].sort((a, b) => a.source.record - b.source.record));
  const transactions = freeze(accepted.map((row) => row.transaction));
  const provenance = freeze(accepted.map((row) => freeze({ source: row.source, dedupeKey: row.dedupeKey, ...(row.externalId !== undefined ? { externalId: row.externalId } : {}) })));
  const commitReady: CommitReadyImport = freeze({ adapterVersion: CSV_ADAPTER_VERSION, accountId: input.accountId, transactions, provenance });
  return freeze({ groups: freeze({ accepted: freeze(accepted), invalid: freeze(invalid), duplicate: freeze(duplicate), excluded }), rows: freeze(rows), acceptedTotal: total, commitReady });
}

function normalizeDate(raw: string): CalendarDate {
  if (raw !== raw.trim()) throw new Error('date must not contain whitespace');
  const us = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
  return calendarDate(us === null ? raw : `${us[3]}-${us[1]}-${us[2]}`);
}
function normalizeMemo(raw: string): string { return raw.trim().replace(/\s+/g, ' '); }
function makeDedupeKey(accountId: string, externalId: string | undefined, transaction: ImportTransaction): string {
  const identity = externalId !== undefined && externalId !== ''
    ? ['external-id', externalId]
    : ['tuple', transaction.date, transaction.amount.toIntegerMinorUnitsString(), transaction.status, normalizeMemo(transaction.memo)];
  return JSON.stringify([CSV_ADAPTER_VERSION, accountId, ...identity]);
}
function message(error: unknown, fallback: string): string { return error instanceof Error ? error.message : fallback; }
function freeze<T extends object>(value: T): Readonly<T> { return Object.freeze(value); }
