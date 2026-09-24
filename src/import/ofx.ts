/**
 * OFX / QFX statement adapter (roadmap Stage 13).
 *
 * Reads the bank/credit-card statement messages of Open Financial Exchange
 * files — OFX 1.x SGML (leaf elements without end tags) and OFX 2.x XML — plus
 * Quicken's QFX, which is OFX with an extra institution block. Only the parts a
 * ledger import needs are interpreted:
 *
 *   - statement account (`BANKACCTFROM` / `CCACCTFROM`: id, type), `CURDEF`;
 *   - `STMTTRN` rows: `DTPOSTED`, `TRNAMT`, `FITID`, `NAME`/`PAYEE`, `MEMO`,
 *     `TRNTYPE`;
 *   - `LEDGERBAL` (the bank's own balance) for an honest reconciliation check.
 *
 * Semantics (documented, never guessed):
 *   - `TRNAMT` is signed from the account holder's side (OFX §11.4.4.1): a
 *     positive amount is money into the account (`income`), a negative amount
 *     money out (`expense`). This is the format's definition, so no orientation
 *     choice is asked for.
 *   - The posted date is the first eight digits of `DTPOSTED`, taken as the
 *     calendar date the bank recorded — no timezone conversion.
 *   - Amounts accept either `.` or `,` as the decimal mark (both are valid in
 *     OFX). Extra fractional digits are accepted only when they are zeros;
 *     anything else is rejected rather than rounded.
 *   - Every OFX row is a posted transaction, so status is `cleared`.
 *   - `FITID` is the external id: dedupe is `(ofx-v1, account, FITID)`.
 *   - A bank-marked transfer (`TRNTYPE=XFER`) is imported as an ordinary
 *     income/expense row with a visible note; transfer pairs are never
 *     synthesized from one side of a statement.
 */

import { calendarDate, type CalendarDate } from '../domain/ledger';
import { Money, type CurrencyCode, DEFAULT_CURRENCY, assertValidCurrency } from '../domain/money';
import type { AccountType } from '../domain/ledger/account';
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

export const OFX_ADAPTER_VERSION = 'ofx-v1';

interface OfxNode {
  readonly tag: string;
  value: string | undefined;
  readonly children: OfxNode[];
  /** 1-based line where the element's start tag appears. */
  readonly line: number;
  closed: boolean;
}

export interface OfxTransactionRecord {
  /** 1-based position of this STMTTRN within its statement. */
  readonly record: number;
  readonly line: number;
  readonly type: string | undefined;
  readonly posted: string | undefined;
  readonly amount: string | undefined;
  readonly fitId: string | undefined;
  readonly name: string | undefined;
  readonly memo: string | undefined;
  readonly checkNumber: string | undefined;
}

export interface OfxStatement {
  /** 0-based index of the statement in the file. */
  readonly index: number;
  readonly kind: 'bank' | 'credit-card';
  readonly currency: string | undefined;
  readonly accountId: string | undefined;
  readonly accountType: string | undefined;
  readonly bankId: string | undefined;
  readonly ledgerBalance: string | undefined;
  readonly ledgerBalanceDate: string | undefined;
  readonly startDate: string | undefined;
  readonly endDate: string | undefined;
  readonly transactions: readonly OfxTransactionRecord[];
}

export interface ParsedOfx {
  readonly version: 'sgml' | 'xml';
  readonly institution: string | undefined;
  readonly statements: readonly OfxStatement[];
}

/** True when the text looks like an OFX/QFX document (an `<OFX>` root). */
export function looksLikeOfx(text: string): boolean {
  return /<OFX>/i.test(text.slice(0, 4096)) || /OFXHEADER\s*[:=]/i.test(text.slice(0, 512));
}

/** OFX aggregates that must carry an end tag (leaves may omit it in SGML). */
const AGGREGATES: ReadonlySet<string> = new Set([
  'OFX', 'SIGNONMSGSRSV1', 'SONRS', 'STATUS', 'FI', 'BANKMSGSRSV1', 'STMTTRNRS', 'STMTRS',
  'BANKACCTFROM', 'BANKACCTTO', 'CCACCTFROM', 'CCACCTTO', 'BANKTRANLIST', 'STMTTRN', 'LEDGERBAL',
  'AVAILBAL', 'CREDITCARDMSGSRSV1', 'CCSTMTTRNRS', 'CCSTMTRS', 'PAYEE', 'CURRENCY', 'ORIGCURRENCY',
  'BALLIST', 'BAL', 'SIGNUPMSGSRSV1', 'INVSTMTMSGSRSV1', 'INVSTMTTRNRS', 'INVSTMTRS',
]);

const ENTITY_RE = /&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);/gi;

function decodeEntities(value: string): string {
  return value.replace(ENTITY_RE, (_match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower === 'amp') return '&';
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return "'";
    if (lower === 'nbsp') return ' ';
    const code = lower.startsWith('#x') ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

/**
 * Tokenize and build the element tree. SGML leaves (`<NAME>Coffee` with no end
 * tag) end implicitly at the next tag; aggregates must be closed. Any end tag
 * without a matching open element is a structural error.
 */
function buildTree(text: string): { root: OfxNode; version: 'sgml' | 'xml' } {
  if (text.startsWith('\uFEFF')) text = text.slice(1);
  if (/\0/.test(text)) throw new Error('OFX file contains binary data');
  const start = text.search(/<OFX>/i);
  if (start === -1) throw new Error('not an OFX document: the <OFX> root element is missing');
  const version: 'sgml' | 'xml' = /<\?xml/i.test(text.slice(0, start)) || /<\?OFX/i.test(text.slice(0, start)) ? 'xml' : 'sgml';
  let line = text.slice(0, start).split('\n').length;
  const body = text.slice(start).replace(/<!--[\s\S]*?-->/g, (comment) => '\n'.repeat(comment.split('\n').length - 1));
  const root: OfxNode = { tag: '#root', value: undefined, children: [], line: 1, closed: false };
  const stack: OfxNode[] = [root];
  const top = (): OfxNode => stack[stack.length - 1]!;
  const tokenRe = /<(\/?)([A-Za-z0-9_.]+)[^>]*>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(body)) !== null) {
    const [raw, slash, tagName, content] = match;
    if (content !== undefined) {
      const trimmed = content.trim();
      if (trimmed !== '') {
        const node = top();
        if (node === root) throw new Error(`text outside any element at line ${line}`);
        node.value = (node.value ?? '') + decodeEntities(trimmed);
      }
      line += (content.match(/\n/g) ?? []).length;
      continue;
    }
    const tag = tagName!.toUpperCase();
    if (slash === '') {
      // An open leaf that already has a value ended implicitly (SGML).
      if (top() !== root && top().value !== undefined && top().children.length === 0) stack.pop();
      const node: OfxNode = { tag, value: undefined, children: [], line, closed: false };
      top().children.push(node);
      stack.push(node);
    } else {
      let index = stack.length - 1;
      while (index > 0 && stack[index]!.tag !== tag) index -= 1;
      if (index === 0) throw new Error(`unexpected closing tag </${tag}> at line ${line}`);
      // Everything above the matching element ended implicitly: SGML leaves,
      // including empty ones (`<MEMO>` with no value) that swallowed the
      // following siblings — hoist those back to their real parent. An
      // aggregate is never closed implicitly: that is a malformed file.
      for (let i = stack.length - 1; i > index; i -= 1) {
        const node = stack[i]!;
        if (AGGREGATES.has(node.tag)) {
          throw new Error(`the <${node.tag}> element starting at line ${node.line} is not closed before </${tag}>`);
        }
        if (node.children.length > 0) {
          const parent = stack[i - 1]!;
          parent.children.splice(parent.children.indexOf(node) + 1, 0, ...node.children);
          node.children.length = 0;
        }
      }
      stack[index]!.closed = true;
      stack.length = index;
    }
    line += (raw!.match(/\n/g) ?? []).length;
  }
  // Trailing unclosed leaves are fine; an unclosed aggregate is truncation.
  for (let i = stack.length - 1; i > 0; i -= 1) {
    const node = stack[i]!;
    if (AGGREGATES.has(node.tag) || node.children.length > 0) {
      throw new Error(`the <${node.tag}> element starting at line ${node.line} is never closed (the file may be truncated)`);
    }
  }
  return { root, version };
}

function child(node: OfxNode | undefined, tag: string): OfxNode | undefined {
  return node?.children.find((c) => c.tag === tag);
}
function childValue(node: OfxNode | undefined, tag: string): string | undefined {
  const value = child(node, tag)?.value;
  return value === undefined || value === '' ? undefined : value;
}
function descendants(node: OfxNode, tag: string, out: OfxNode[] = []): OfxNode[] {
  for (const c of node.children) {
    if (c.tag === tag) out.push(c);
    descendants(c, tag, out);
  }
  return out;
}

/** Parse the statement structure of an OFX/QFX document. Throws on a malformed file. */
export function parseOfx(text: string): ParsedOfx {
  const { root, version } = buildTree(text);
  const ofx = child(root, 'OFX');
  if (ofx === undefined) throw new Error('not an OFX document: the <OFX> root element is missing');
  const institution = childValue(child(descendants(ofx, 'SONRS')[0], 'FI'), 'ORG');
  const statementNodes = [
    ...descendants(ofx, 'STMTRS').map((node) => ({ node, kind: 'bank' as const })),
    ...descendants(ofx, 'CCSTMTRS').map((node) => ({ node, kind: 'credit-card' as const })),
  ].sort((a, b) => a.node.line - b.node.line);
  if (statementNodes.length === 0) {
    throw new Error('the OFX file contains no bank or credit-card statement (investment statements are not supported)');
  }
  const statements = statementNodes.map(({ node, kind }, index): OfxStatement => {
    const from = child(node, kind === 'bank' ? 'BANKACCTFROM' : 'CCACCTFROM');
    const list = child(node, 'BANKTRANLIST');
    const balance = child(node, 'LEDGERBAL');
    const transactions = (list?.children ?? [])
      .filter((c) => c.tag === 'STMTTRN')
      .map((trn, position): OfxTransactionRecord => ({
        record: position + 1,
        line: trn.line,
        type: childValue(trn, 'TRNTYPE'),
        posted: childValue(trn, 'DTPOSTED'),
        amount: childValue(trn, 'TRNAMT'),
        fitId: childValue(trn, 'FITID'),
        name: childValue(trn, 'NAME') ?? childValue(child(trn, 'PAYEE'), 'NAME'),
        memo: childValue(trn, 'MEMO'),
        checkNumber: childValue(trn, 'CHECKNUM'),
      }));
    return {
      index,
      kind,
      currency: childValue(node, 'CURDEF'),
      accountId: childValue(from, 'ACCTID'),
      accountType: kind === 'bank' ? childValue(from, 'ACCTTYPE') : 'CREDITCARD',
      bankId: childValue(from, 'BANKID'),
      ledgerBalance: childValue(balance, 'BALAMT'),
      ledgerBalanceDate: childValue(balance, 'DTASOF'),
      startDate: childValue(list, 'DTSTART'),
      endDate: childValue(list, 'DTEND'),
      transactions,
    };
  });
  return freeze({ version, institution, statements: freeze(statements) });
}

/** OFX date-time → the calendar date the bank recorded (first 8 digits, no timezone math). */
export function ofxDate(raw: string): CalendarDate {
  const match = /^(\d{4})(\d{2})(\d{2})(?:\d{0,6}(?:\.\d{1,3})?)?(?:\[[^\]]*\])?$/.exec(raw.trim());
  if (match === null) throw new Error(`invalid OFX date '${raw}' (expected YYYYMMDD[HHMMSS])`);
  return calendarDate(`${match[1]}-${match[2]}-${match[3]}`);
}

/**
 * OFX amount → exact `Money`. Accepts `.` or `,` as the decimal mark, an
 * optional sign and extra fractional digits only when they are zeros.
 */
export function ofxAmount(raw: string, currency: CurrencyCode): Money {
  const match = /^([+-]?)(\d+)(?:[.,](\d+))?$/.exec(raw.trim());
  if (match === null) throw new Error(`invalid OFX amount '${raw}'`);
  const [, sign, whole, fraction = ''] = match;
  if (fraction.length > 2 && /[1-9]/.test(fraction.slice(2))) {
    throw new Error(`OFX amount '${raw}' has more than two significant decimal places`);
  }
  const cents = fraction.slice(0, 2);
  const decimal = `${sign === '-' ? '-' : ''}${whole}${cents === '' ? '' : `.${cents}`}`;
  return Money.fromDecimalString(decimal, currency);
}

/** The ledger account type an OFX statement account most likely is (a suggestion for account creation). */
export function suggestedAccountType(statement: OfxStatement): AccountType {
  if (statement.kind === 'credit-card') return 'credit';
  switch ((statement.accountType ?? '').toUpperCase()) {
    case 'SAVINGS':
    case 'MONEYMRKT':
    case 'CD':
      return 'savings';
    case 'CREDITLINE':
      return 'credit';
    default:
      return 'checking';
  }
}

/** Masked account identity for display, e.g. `••••4321`. Never the full number. */
export function maskedAccountId(accountId: string | undefined): string {
  if (accountId === undefined) return 'unknown account';
  const tail = accountId.slice(-4);
  return accountId.length > 4 ? `••••${tail}` : tail;
}

export interface BuildOfxImportPreviewInput {
  readonly statement: OfxStatement;
  readonly accountId: string;
  readonly currency?: CurrencyCode;
  readonly previouslyPersistedKeys?: ReadonlySet<string>;
}

/** Validate every statement row into the shared reviewable preview. */
export function buildOfxImportPreview(input: BuildOfxImportPreviewInput): ImportPreview {
  if (input.accountId.length === 0) throw new Error('destination account is required');
  const currency = input.currency ?? DEFAULT_CURRENCY;
  const statementCurrency = input.statement.currency?.toUpperCase();
  if (statementCurrency !== undefined) {
    assertValidCurrency(statementCurrency);
    if (statementCurrency !== currency) {
      throw new Error(`the statement is in ${statementCurrency} but the destination account is in ${currency}; currencies are never converted`);
    }
  }
  const rows: ImportPreviewRow[] = [];
  const seen = new Set<string>();
  for (const trn of input.statement.transactions) {
    const reasons: string[] = [];
    const notes: string[] = [];
    let date: CalendarDate | undefined;
    let amount: Money | undefined;
    if (trn.posted === undefined) reasons.push('DTPOSTED (posted date) is missing');
    else { try { date = ofxDate(trn.posted); } catch (error) { reasons.push(errorMessage(error, 'invalid date')); } }
    if (trn.amount === undefined) reasons.push('TRNAMT (amount) is missing');
    else {
      try {
        amount = ofxAmount(trn.amount, currency);
        if (amount.isZero()) throw new Error('amount is zero (an informational row, not a transaction)');
        if (amount.minorUnits < I64_MIN || amount.minorUnits > I64_MAX) throw new Error('amount exceeds signed 64-bit storage range');
      } catch (error) { amount = undefined; reasons.push(errorMessage(error, 'invalid amount')); }
    }
    const fields = [trn.type ?? '', trn.posted ?? '', trn.amount ?? '', trn.fitId ?? '', trn.name ?? '', trn.memo ?? ''];
    const source = freeze({ record: trn.record, line: trn.line });
    if (reasons.length > 0 || date === undefined || amount === undefined) {
      const bad: InvalidImportRow = freeze({ source, fields: freeze(fields), reasons: freeze(reasons) });
      rows.push(bad);
      continue;
    }
    if ((trn.type ?? '').toUpperCase() === 'XFER') {
      notes.push('The bank marked this as a transfer; it is imported as an ordinary income/expense row. Link the other side manually if needed.');
    }
    const memo = ofxMemo(trn);
    const kind: ImportTransaction['kind'] = amount.isPositive() ? 'income' : 'expense';
    const transaction = freeze({ accountId: input.accountId, date, amount, kind, status: 'cleared' as const, splits: freeze([] as []), memo });
    const dedupeKey = makeDedupeKey(OFX_ADAPTER_VERSION, input.accountId, trn.fitId, transaction);
    const base: AcceptedImportRow = freeze({
      source,
      transaction,
      dedupeKey,
      ...(trn.fitId !== undefined ? { externalId: trn.fitId } : {}),
      ...(notes.length > 0 ? { notes: freeze(notes) } : {}),
    });
    const prior = input.previouslyPersistedKeys?.has(dedupeKey) ?? false;
    if (seen.has(dedupeKey) || prior) {
      const dup: DuplicateImportRow = freeze({ ...base, duplicateOf: prior ? 'previous-import' as const : 'same-file' as const });
      rows.push(dup);
    } else {
      seen.add(dedupeKey);
      rows.push(base);
    }
  }
  return assemblePreview(OFX_ADAPTER_VERSION, input.accountId, Money.zero(currency), rows);
}

/** Payee name, then the memo when it adds information, else the check number or type. */
function ofxMemo(trn: OfxTransactionRecord): string {
  const name = normalizeMemo(trn.name ?? '');
  const memo = normalizeMemo(trn.memo ?? '');
  if (name !== '' && memo !== '' && !name.toLowerCase().includes(memo.toLowerCase())) return `${name} — ${memo}`;
  if (name !== '') return name;
  if (memo !== '') return memo;
  if (trn.checkNumber !== undefined) return `Check ${normalizeMemo(trn.checkNumber)}`;
  return normalizeMemo(trn.type ?? 'OFX transaction');
}
