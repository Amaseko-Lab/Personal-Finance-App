import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  OFX_ADAPTER_VERSION,
  buildOfxImportPreview,
  isDuplicateRow,
  isInvalidRow,
  looksLikeOfx,
  maskedAccountId,
  ofxAmount,
  ofxDate,
  parseOfx,
  suggestedAccountType,
} from '../../import';

const fixture = (name: string): string => readFileSync(resolve('src/test/fixtures/import', name), 'utf8');

describe('OFX parsing', () => {
  it('reads an OFX 1.x SGML bank statement, including unclosed and empty leaves and entities', () => {
    const text = fixture('statement.ofx');
    expect(looksLikeOfx(text)).toBe(true);
    const parsed = parseOfx(text);
    expect(parsed.version).toBe('sgml');
    expect(parsed.institution).toBe('Example Bank');
    expect(parsed.statements).toHaveLength(1);
    const s = parsed.statements[0]!;
    expect(s.kind).toBe('bank');
    expect(s.currency).toBe('USD');
    expect(s.accountId).toBe('000123454321');
    expect(s.accountType).toBe('CHECKING');
    expect(s.ledgerBalance).toBe('2074.88');
    expect(s.ledgerBalanceDate).toBe('20260831');
    expect(s.transactions).toHaveLength(6);
    const grocery = s.transactions[1]!;
    expect(grocery.name).toBe('GROCERY MART & DELI');
    expect(grocery.memo).toBeUndefined();
    expect(grocery.fitId).toBe('F-0002');
    expect(s.transactions.map((t) => t.record)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('reads an OFX 2.x XML credit-card statement with a PAYEE aggregate', () => {
    const parsed = parseOfx(fixture('statement-v2.ofx'));
    expect(parsed.version).toBe('xml');
    const s = parsed.statements[0]!;
    expect(s.kind).toBe('credit-card');
    expect(s.accountId).toBe('4111111111119876');
    expect(s.transactions[0]!.name).toBe('Streaming Co');
    expect(suggestedAccountType(s)).toBe('credit');
    expect(maskedAccountId(s.accountId)).toBe('••••9876');
  });

  it('rejects malformed documents rather than half-reading them', () => {
    expect(() => parseOfx('hello')).toThrow(/<OFX> root/);
    expect(() => parseOfx('<OFX><BANKMSGSRSV1></OFX>')).toThrow(/not closed/);
    expect(() => parseOfx('<OFX></STMTRS></OFX>')).toThrow(/unexpected closing tag/);
    expect(() => parseOfx('<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>')).toThrow(/never closed/);
    expect(() => parseOfx('<OFX><SIGNONMSGSRSV1></SIGNONMSGSRSV1></OFX>')).toThrow(/no bank or credit-card statement/);
  });

  it('parses dates as the recorded calendar day without timezone conversion', () => {
    expect(ofxDate('20260131')).toBe('2026-01-31');
    expect(ofxDate('20260131235959.999[-12:BIT]')).toBe('2026-01-31');
    expect(() => ofxDate('2026-01-31')).toThrow(/invalid OFX date/);
    expect(() => ofxDate('20260230')).toThrow();
  });

  it('parses amounts exactly with either decimal mark, never rounding', () => {
    expect(ofxAmount('-45,12', 'USD').minorUnits).toBe(-4512n);
    expect(ofxAmount('+5.00', 'USD').minorUnits).toBe(500n);
    expect(ofxAmount('-300.000', 'USD').minorUnits).toBe(-30000n);
    expect(ofxAmount('7', 'USD').minorUnits).toBe(700n);
    expect(() => ofxAmount('-1.005', 'USD')).toThrow(/more than two significant/);
    expect(() => ofxAmount('1,234.56', 'USD')).toThrow(/invalid OFX amount/);
    expect(() => ofxAmount('$5', 'USD')).toThrow(/invalid OFX amount/);
  });

  it('maps statement account types to ledger types as a suggestion', () => {
    const base = parseOfx(fixture('statement.ofx')).statements[0]!;
    expect(suggestedAccountType(base)).toBe('checking');
    expect(suggestedAccountType({ ...base, accountType: 'SAVINGS' })).toBe('savings');
    expect(suggestedAccountType({ ...base, accountType: 'MONEYMRKT' })).toBe('savings');
    expect(suggestedAccountType({ ...base, accountType: 'CREDITLINE' })).toBe('credit');
    expect(maskedAccountId('123')).toBe('123');
    expect(maskedAccountId(undefined)).toBe('unknown account');
  });
});

describe('OFX import preview', () => {
  const statement = parseOfx(fixture('statement.ofx')).statements[0]!;

  it('classifies every row with exact money, FITID dedupe and visible notes', () => {
    const preview = buildOfxImportPreview({ statement, accountId: 'checking' });
    expect(preview.commitReady.adapterVersion).toBe(OFX_ADAPTER_VERSION);
    expect(preview.groups.accepted.map((r) => r.externalId)).toEqual(['F-0001', 'F-0002', 'F-0003', 'F-0005']);
    expect(preview.groups.accepted.map((r) => r.transaction.kind)).toEqual(['income', 'expense', 'expense', 'expense']);
    expect(preview.groups.accepted.every((r) => r.transaction.status === 'cleared')).toBe(true);
    expect(preview.acceptedTotal.minorUnits).toBe(207488n);
    expect(preview.groups.accepted[0]!.transaction.memo).toBe('ACME PAYROLL — Salary August');
    expect(preview.groups.accepted[0]!.transaction.date).toBe('2026-08-01');
    expect(preview.groups.accepted[3]!.transaction.memo).toBe('Check 1042');
    expect(preview.groups.accepted[2]!.notes?.[0]).toMatch(/marked this as a transfer/);
    const invalid = preview.groups.invalid;
    expect(invalid).toHaveLength(1);
    expect(invalid[0]!.source.record).toBe(4);
    expect(invalid[0]!.reasons[0]).toMatch(/invalid OFX date/);
    expect(preview.groups.duplicate).toHaveLength(1);
    expect(preview.groups.duplicate[0]!.duplicateOf).toBe('same-file');
    expect(preview.groups.excluded.map((r) => r.source.record)).toEqual([4, 6]);
    expect(preview.groups.accepted[0]!.dedupeKey).toBe(JSON.stringify(['ofx-v1', 'checking', 'external-id', 'F-0001']));
  });

  it('marks rows already imported as previous-import duplicates', () => {
    const first = buildOfxImportPreview({ statement, accountId: 'checking' });
    const persisted = new Set(first.groups.accepted.map((r) => r.dedupeKey));
    const second = buildOfxImportPreview({ statement, accountId: 'checking', previouslyPersistedKeys: persisted });
    expect(second.groups.accepted).toHaveLength(0);
    const dupes = second.rows.filter(isDuplicateRow);
    expect(dupes.filter((r) => r.duplicateOf === 'previous-import')).toHaveLength(5);
    expect(second.commitReady.transactions).toHaveLength(0);
  });

  it('scopes dedupe identity by destination account', () => {
    const a = buildOfxImportPreview({ statement, accountId: 'a' });
    const b = buildOfxImportPreview({ statement, accountId: 'b' });
    expect(a.groups.accepted[0]!.dedupeKey).not.toBe(b.groups.accepted[0]!.dedupeKey);
  });

  it('refuses a statement in a different currency than the destination account', () => {
    expect(() => buildOfxImportPreview({ statement, accountId: 'x', currency: 'EUR' })).toThrow(/never converted/);
    expect(() => buildOfxImportPreview({ statement, accountId: '' })).toThrow(/destination account/);
  });

  it('rejects sub-cent amounts and zero informational rows as invalid rows', () => {
    const cc = parseOfx(fixture('statement-v2.ofx')).statements[0]!;
    const preview = buildOfxImportPreview({ statement: cc, accountId: 'card' });
    expect(preview.acceptedTotal.minorUnits).toBe(-1499n);
    expect(preview.rows.filter(isInvalidRow).map((r) => r.source.record)).toEqual([3]);
    const zero = { ...cc, transactions: [{ ...cc.transactions[0]!, amount: '0.00' }] };
    const zeroPreview = buildOfxImportPreview({ statement: zero, accountId: 'card' });
    expect(zeroPreview.groups.invalid[0]!.reasons[0]).toMatch(/zero/);
  });

  it('never synthesizes categories, splits or transfers', () => {
    const preview = buildOfxImportPreview({ statement, accountId: 'checking' });
    for (const tx of preview.commitReady.transactions) {
      expect(tx.splits).toEqual([]);
      expect(Object.keys(tx)).not.toContain('categoryId');
      expect(Object.keys(tx)).not.toContain('transferId');
    }
  });
});
