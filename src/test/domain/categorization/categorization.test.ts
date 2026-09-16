import { describe, it, expect } from 'vitest';
import { Money } from '../../../domain/money/money';
import { createTransaction, type Transaction } from '../../../domain/ledger/transaction';
import {
  createCategory,
  archiveCategory,
  restoreCategory,
} from '../../../domain/categorization/category';
import {
  createCategorizationRule,
  orderRules,
  ruleMatches,
  matchTransaction,
  previewRuleImpact,
  applyProposals,
} from '../../../domain/categorization/rule';
import {
  createCategorizationProvenance,
  provenanceForRuleApplication,
  provenanceForManualDecision,
} from '../../../domain/categorization/provenance';
import {
  InvalidCategoryError,
  InvalidCategorizationRuleError,
  InvalidCategorizationProvenanceError,
} from '../../../domain/categorization/errors';

const USD = 'USD';
const money = (s: string): Money => Money.fromDecimalString(s, USD);

function txn(input: Partial<Parameters<typeof createTransaction>[0]> & { id: string }): Transaction {
  return createTransaction({
    accountId: 'acc-1',
    date: '2026-08-01',
    amount: money('-42.50'),
    kind: 'expense',
    ...input,
  } as Parameters<typeof createTransaction>[0]);
}

describe('category lifecycle', () => {
  it('constructs with strict validation', () => {
    expect(() => createCategory({ id: '', name: 'Groceries' })).toThrow(InvalidCategoryError);
    expect(() => createCategory({ id: 'c1', name: '  ' })).toThrow(InvalidCategoryError);
    const c = createCategory({ id: 'c1', name: 'Groceries' });
    expect(c).toEqual({ id: 'c1', name: 'Groceries', archived: false });
  });

  it('archives without deleting and can be restored', () => {
    const c = createCategory({ id: 'c1', name: 'Groceries' });
    const archived = archiveCategory(c);
    expect(archived.archived).toBe(true);
    expect(c.archived).toBe(false); // immutable original
    expect(restoreCategory(archived)).toEqual(c);
  });
});

describe('categorization rules — deterministic ordered evaluation', () => {
  it('orderRules sorts by order then id, never mutating the input', () => {
    const b = createCategorizationRule({ id: 'b', payeePattern: 'x', categoryId: 'cat-dining', order: 2 });
    const a = createCategorizationRule({ id: 'a', payeePattern: 'y', categoryId: 'cat-groceries', order: 2 });
    const c = createCategorizationRule({ id: 'c', payeePattern: 'z', categoryId: 'cat-dining', order: 1 });
    const input = [b, a, c];
    const ordered = orderRules(input);
    expect(ordered.map((r) => r.id)).toEqual(['c', 'a', 'b']);
    expect(input.map((r) => r.id)).toEqual(['b', 'a', 'c']); // input untouched
  });

  it('matches literal case-insensitive substring on memo only', () => {
    const rule = createCategorizationRule({ id: 'r1', payeePattern: 'Whole Foods', categoryId: 'cat-groceries', order: 1 });
    expect(ruleMatches(rule, txn({ id: 't1', memo: 'whole foods market #101' }))).toBe(true);
    expect(ruleMatches(rule, txn({ id: 't2', memo: 'WHOLE FOODS INC' }))).toBe(true);
    expect(ruleMatches(rule, txn({ id: 't3', memo: 'wholefoodsdash' }))).toBe(false); // substring, not fuzzy
    expect(ruleMatches(rule, txn({ id: 't4' }))).toBe(false); // no memo → no match
    // income also eligible; transfers/openings/splits are never rule-eligible
    expect(ruleMatches(rule, txn({ id: 't5', kind: 'income', amount: money('10.00'), memo: 'whole foods refund' }))).toBe(true);
    expect(ruleMatches(rule, txn({ id: 't6', kind: 'transfer', transferId: 'tr-1', memo: 'whole foods' }))).toBe(false);
    expect(ruleMatches(rule, txn({ id: 't7', kind: 'openingBalance', amount: money('10.00'), memo: 'whole foods' }))).toBe(false);
    expect(ruleMatches(rule, txn({ id: 't8', memo: 'whole foods', splits: [{ categoryId: 'cat-dining', amount: money('-42.50') }] }))).toBe(false);
  });

  it('the first enabled rule in authoritative order wins (overlapping matches)', () => {
    const rules = [
      createCategorizationRule({ id: 'z-late', payeePattern: 'market', categoryId: 'cat-dining', order: 10 }),
      createCategorizationRule({ id: 'a-early', payeePattern: 'whole', categoryId: 'cat-groceries', order: 1 }),
      createCategorizationRule({ id: 'm-disabled', payeePattern: 'whole foods market', categoryId: 'cat-dining', order: 0, enabled: false }),
    ];
    const ordered = orderRules(rules);
    const t = txn({ id: 't1', memo: 'Whole Foods Market' });
    expect(matchTransaction(ordered, t)?.id).toBe('a-early'); // disabled skipped; lower order wins
  });

  it('rejects malformed rules', () => {
    expect(() => createCategorizationRule({ id: '', payeePattern: 'x', categoryId: 'c', order: 1 })).toThrow(InvalidCategorizationRuleError);
    expect(() => createCategorizationRule({ id: 'r', payeePattern: '', categoryId: 'c', order: 1 })).toThrow(InvalidCategorizationRuleError);
    expect(() => createCategorizationRule({ id: 'r', payeePattern: 'x', categoryId: '', order: 1 })).toThrow(InvalidCategorizationRuleError);
    expect(() => createCategorizationRule({ id: 'r', payeePattern: 'x', categoryId: 'c', order: 1.5 })).toThrow(InvalidCategorizationRuleError);
  });
});

describe('preview / apply share one evaluator', () => {
  const groceries = createCategorizationRule({ id: 'r-gro', payeePattern: 'whole foods', categoryId: 'cat-groceries', order: 1 });
  const dining = createCategorizationRule({ id: 'r-din', payeePattern: 'cafe', categoryId: 'cat-dining', order: 2 });

  const txns: readonly Transaction[] = [
    txn({ id: 't-1', memo: 'WHOLE FOODS #12' }),            // no category → proposal
    txn({ id: 't-2', memo: 'cafe Luna', categoryId: 'cat-other' }), // different category → proposal
    txn({ id: 't-3', memo: 'cafe Luna', categoryId: 'cat-dining' }), // already conforms → NO proposal
    txn({ id: 't-4', memo: 'unrelated' }),                  // no match → nothing
    txn({ id: 't-5', kind: 'transfer', transferId: 'tr-1' }), // never touched
  ];

  it('preview set equals apply target set', () => {
    const proposals = previewRuleImpact([dining, groceries], txns);
    expect(proposals.map((p) => p.transactionId)).toEqual(['t-1', 't-2']);
    const applied = applyProposals(txns, proposals);
    expect(applied.map((t) => t.id)).toEqual(txns.map((t) => t.id));
    expect(applied.filter((t) => t.categoryId !== txns.find((o) => o.id === t.id)!.categoryId).map((t) => t.id))
      .toEqual(proposals.map((p) => p.transactionId));
  });

  it('reapplying the same rule set is a no-op (idempotent)', () => {
    const once = applyProposals(txns, previewRuleImpact([groceries, dining], txns));
    expect(previewRuleImpact([groceries, dining], once)).toEqual([]);
    const twice = applyProposals(once, previewRuleImpact([groceries, dining], once));
    expect(twice).toEqual(once);
  });

  it('categorization changes nothing but categoryId', () => {
    const proposals = previewRuleImpact([groceries], txns);
    const applied = applyProposals(txns, proposals);
    const before = txns[0]!;
    const after = applied.find((t) => t.id === 't-1')!;
    expect(after.categoryId).toBe('cat-groceries');
    expect({ ...after, categoryId: undefined }).toEqual({ ...before, categoryId: before.categoryId });
    expect(after.amount).toBe(before.amount);
    expect(after.kind).toBe(before.kind);
    expect(after.date).toBe(before.date);
    expect(after.memo).toBe(before.memo);
    // Transfer untouched entirely.
    expect(applied.find((t) => t.id === 't-5')!).toBe(txns.find((t) => t.id === 't-5')!);
  });

  it('rejects duplicate proposals for one transaction', () => {
    expect(() =>
      applyProposals(txns, [
        { transactionId: 't-1', categoryId: 'cat-groceries', ruleId: 'r-gro' },
        { transactionId: 't-1', categoryId: 'cat-dining', ruleId: 'r-din' },
      ]),
    ).toThrow(InvalidCategorizationRuleError);
  });
});

describe('categorization provenance', () => {
  it('enforces ruleId presence/absence by origin', () => {
    expect(() =>
      createCategorizationProvenance({ transactionId: 't1', categoryId: 'c', origin: 'rule' }),
    ).toThrow(InvalidCategorizationProvenanceError);
    expect(() =>
      createCategorizationProvenance({ transactionId: 't1', categoryId: 'c', origin: 'manual', ruleId: 'r1' }),
    ).toThrow(InvalidCategorizationProvenanceError);
    expect(() =>
      createCategorizationProvenance({ transactionId: '', categoryId: 'c', origin: 'manual' }),
    ).toThrow(InvalidCategorizationProvenanceError);
  });

  it('manual → rule transition captures the replaced decision exactly once', () => {
    const manual = provenanceForManualDecision({ transactionId: 't1', categoryId: 'cat-uncategorized' });
    expect(manual.origin).toBe('manual');
    expect(manual.previous).toBeUndefined();

    const ruleApplied = provenanceForRuleApplication({
      proposal: { transactionId: 't1', categoryId: 'cat-groceries', ruleId: 'r-gro' },
      existing: manual,
    });
    expect(ruleApplied.origin).toBe('rule');
    expect(ruleApplied.ruleId).toBe('r-gro');
    expect(ruleApplied.previous).toEqual({ categoryId: 'cat-uncategorized', origin: 'manual' });
  });

  it('deterministic reapplication yields the identical record (no growth semantics)', () => {
    const proposal = { transactionId: 't1', categoryId: 'cat-groceries', ruleId: 'r-gro' };
    const first = provenanceForRuleApplication({ proposal });
    const reapplied = provenanceForRuleApplication({ proposal, existing: first });
    // Same authoritative facts; the previous snapshot is self-referential but
    // equal-valued, so persisting it is an in-place overwrite — never a new row.
    expect(reapplied.transactionId).toBe(first.transactionId);
    expect(reapplied.categoryId).toBe(first.categoryId);
    expect(reapplied.origin).toBe(first.origin);
    expect(reapplied.ruleId).toBe(first.ruleId);
  });
});
