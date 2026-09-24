import { describe, expect, it } from 'vitest';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money';
import { applyLedgerMatches, buildCsvImportPreview, excludedRowsReport, isPossibleDuplicateRow } from '../../import';

const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');
const mapping = { date: 'Date', memo: 'Memo', amount: 'Amount', externalId: 'Id' };
const csv = 'Date,Memo,Amount,Id\n2026-05-01,Coffee,-4.50,a\n2026-05-01,Coffee again,-4.50,b\n2026-05-02,Pay,100.00,c\n2026-05-03,Other,-9.00,d\n';

function preview() {
  return buildCsvImportPreview({ csv, mapping, accountId: 'checking', orientation: 'positive-is-income' });
}

const existing = [
  createTransaction({ id: 'manual-coffee', accountId: 'checking', date: '2026-05-01', amount: usd('-4.50'), kind: 'expense' }),
  createTransaction({ id: 'other-account', accountId: 'savings', date: '2026-05-02', amount: usd('100.00'), kind: 'income' }),
  createTransaction({ id: 'xfer-out', accountId: 'checking', date: '2026-05-03', amount: usd('-9.00'), kind: 'transfer', transferId: 't1' }),
];

describe('possible duplicates against the ledger', () => {
  it('matches one-to-one on account, date and exact amount, in file order', () => {
    const reviewed = applyLedgerMatches(preview(), { existing });
    const possible = reviewed.groups.possibleDuplicate ?? [];
    expect(possible.map((r) => [r.source.record, r.matchedTransactionId])).toEqual([[2, 'manual-coffee'], [5, 'xfer-out']]);
    // The second identical coffee has no remaining match and stays accepted.
    expect(reviewed.groups.accepted.map((r) => r.source.record)).toEqual([3, 4]);
    expect(reviewed.acceptedTotal.minorUnits).toBe(-450n + 10000n);
    expect(reviewed.commitReady.transactions).toHaveLength(2);
    expect(reviewed.groups.excluded.map((r) => r.source.record)).toEqual([2, 5]);
  });

  it('writes a possible duplicate only when the user includes it', () => {
    const reviewed = applyLedgerMatches(preview(), { existing, include: new Set([5]) });
    expect(reviewed.groups.accepted.map((r) => r.source.record)).toEqual([3, 4, 5]);
    const row5 = reviewed.rows.find((r) => r.source.record === 5)!;
    expect(isPossibleDuplicateRow(row5) && row5.included).toBe(true);
    expect(reviewed.acceptedTotal.minorUnits).toBe(-450n + 10000n - 900n);
    expect(reviewed.commitReady.provenance.map((p) => p.source.record)).toEqual([3, 4, 5]);
  });

  it('never lets a consumed (already-imported) transaction explain another row', () => {
    const reviewed = applyLedgerMatches(preview(), { existing, consumed: new Set(['manual-coffee']) });
    expect((reviewed.groups.possibleDuplicate ?? []).map((r) => r.source.record)).toEqual([5]);
    expect(reviewed.groups.accepted.map((r) => r.source.record)).toEqual([2, 3, 4]);
  });

  it('is idempotent when re-applied to an already reviewed preview', () => {
    const once = applyLedgerMatches(preview(), { existing, include: new Set([2]) });
    const twice = applyLedgerMatches(once, { existing, include: new Set([2]) });
    expect(twice.groups.accepted.map((r) => r.source.record)).toEqual(once.groups.accepted.map((r) => r.source.record));
    expect(twice.acceptedTotal.equals(once.acceptedTotal)).toBe(true);
  });

  it('leaves a preview without matches structurally unchanged', () => {
    const base = preview();
    const reviewed = applyLedgerMatches(base, { existing: [] });
    expect(reviewed.groups.possibleDuplicate).toBeUndefined();
    expect(reviewed.groups.accepted.map((r) => r.dedupeKey)).toEqual(base.groups.accepted.map((r) => r.dedupeKey));
  });

  it('reports every excluded row with its reason as a local CSV', () => {
    const withBad = buildCsvImportPreview({ csv: `${csv}nope,Bad,x,e\n2026-05-02,Pay,100.00,c\n`, mapping, accountId: 'checking', orientation: 'positive-is-income' });
    const reviewed = applyLedgerMatches(withBad, { existing });
    const report = excludedRowsReport(reviewed);
    const lines = report.trim().split('\n');
    expect(lines[0]).toBe('Record,Line,Status,Reason,Detail');
    expect(lines).toHaveLength(1 + 4);
    expect(report).toContain('possible duplicate');
    expect(report).toContain('invalid');
    expect(report).toContain('duplicate in the same file');
    expect(report).toContain('"nope | Bad | x | e"'.replace(/"/g, '')); // detail kept verbatim
  });
});
