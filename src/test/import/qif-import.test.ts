import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { QIF_ADAPTER_VERSION, buildQifImportPreview, looksLikeQif, parseQif, qifAmount, qifDate } from '../../import';

const qif = readFileSync(resolve('src/test/fixtures/import/register.qif'), 'utf8');

describe('QIF parsing', () => {
  it('reads a bank register into records with first-line source identities', () => {
    expect(looksLikeQif(qif)).toBe(true);
    const parsed = parseQif(qif);
    expect(parsed.type).toBe('Bank');
    expect(parsed.records).toHaveLength(5);
    expect(parsed.records[0]).toMatchObject({ record: 1, line: 2, date: '08/01/2026', amount: '1,250.00', payee: 'Employer Inc', memo: 'Paycheck' });
    expect(parsed.records[2]!.hasSplits).toBe(true);
    expect(parsed.records[1]!.cleared).toBe('X');
  });

  it('rejects unsupported registers and structures', () => {
    expect(() => parseQif('!Type:Invst\nD01/01/2026\n^\n')).toThrow(/not supported/);
    expect(() => parseQif('D01/01/2026\n^\n')).toThrow(/!Type: header/);
    expect(() => parseQif('!Type:Bank\nD01/01/2026\nT1.00\n')).toThrow(/not terminated/);
    expect(() => parseQif('!Type:Bank\nD01/01/2026\nT1.00\n^\n!Account\nNOther\n^\n')).toThrow(/one register per file/);
    expect(looksLikeQif('Date,Amount\n')).toBe(false);
  });

  it('parses dates under the explicitly chosen day/month order', () => {
    expect(qifDate('08/01/2026', 'month-first')).toBe('2026-08-01');
    expect(qifDate('08/01/2026', 'day-first')).toBe('2026-01-08');
    expect(qifDate("8/ 3'26", 'month-first')).toBe('2026-08-03');
    expect(qifDate("1/1'00", 'month-first')).toBe('2000-01-01');
    expect(qifDate('12/31/99', 'month-first')).toBe('1999-12-31');
    expect(qifDate('1/2/05', 'month-first')).toBe('2005-01-02');
    expect(qifDate('31.12.2026', 'day-first')).toBe('2026-12-31');
    expect(() => qifDate('13/13/2026', 'month-first')).toThrow();
    expect(() => qifDate('2026-01-01', 'month-first')).toThrow(/invalid QIF date/);
  });

  it('parses amounts with thousands separators exactly', () => {
    expect(qifAmount('1,250.00', 'USD').minorUnits).toBe(125000n);
    expect(qifAmount('-42.1', 'USD').minorUnits).toBe(-4210n);
    expect(() => qifAmount('1,25.00', 'USD')).toThrow();
    expect(() => qifAmount('1.005', 'USD')).toThrow();
  });
});

describe('QIF import preview', () => {
  it('imports parents once, notes splits, and rejects invalid rows visibly', () => {
    const preview = buildQifImportPreview({ parsed: parseQif(qif), accountId: 'checking', dateOrder: 'month-first' });
    expect(preview.commitReady.adapterVersion).toBe(QIF_ADAPTER_VERSION);
    expect(preview.groups.accepted.map((r) => r.transaction.memo)).toEqual(['Employer Inc — Paycheck', 'Corner Cafe', 'Utility Co']);
    expect(preview.acceptedTotal.minorUnits).toBe(110790n);
    expect(preview.groups.accepted[2]!.notes?.[0]).toMatch(/splits this transaction/);
    expect(preview.groups.accepted[2]!.transaction.splits).toEqual([]);
    expect(preview.groups.invalid.map((r) => r.source.record)).toEqual([4, 5]);
    expect(preview.groups.invalid[1]!.reasons[0]).toMatch(/disagree/);
    expect(preview.groups.accepted.every((r) => r.transaction.status === 'cleared')).toBe(true);
  });

  it('dedupes on the normalized tuple, within the file and against persisted keys', () => {
    const doubled = parseQif('!Type:CCard\nD01/02/2026\nT-5.00\nPShop\n^\nD01/02/2026\nT-5.00\nP  Shop \n^\n');
    const first = buildQifImportPreview({ parsed: doubled, accountId: 'card', dateOrder: 'month-first' });
    expect(first.groups.accepted).toHaveLength(1);
    expect(first.groups.duplicate[0]!.duplicateOf).toBe('same-file');
    const persisted = new Set(first.groups.accepted.map((r) => r.dedupeKey));
    const second = buildQifImportPreview({ parsed: doubled, accountId: 'card', dateOrder: 'month-first', previouslyPersistedKeys: persisted });
    expect(second.groups.accepted).toHaveLength(0);
    expect(second.groups.duplicate.map((r) => r.duplicateOf)).toEqual(['previous-import', 'previous-import']);
  });
});
