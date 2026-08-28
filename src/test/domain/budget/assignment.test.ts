import { describe, it, expect } from 'vitest';
import { Money } from '../../../domain/money/money';
import { createBudgetAssignment } from '../../../domain/budget/assignment';
import { month } from '../../../domain/budget/month';
import {
  InvalidBudgetAssignmentError,
  InvalidMonthError,
  InvalidRolloverPolicyError,
} from '../../../domain/budget/errors';

const money = (s: string) => Money.fromDecimalString(s);

describe('BudgetAssignment — value construction', () => {
  it('constructs a valid assignment and normalizes the month', () => {
    const a = createBudgetAssignment({
      categoryId: 'groceries',
      month: '2026-01',
      assigned: money('500.00'),
      rollover: 'full',
    });
    expect(a.categoryId).toBe('groceries');
    expect(a.month).toBe('2026-01');
    expect(a.assigned.minorUnits).toBe(50000n);
    expect(a.rollover).toBe('full');
  });

  it('accepts a pre-branded Month', () => {
    const a = createBudgetAssignment({
      categoryId: 'groceries',
      month: month('2026-02'),
      assigned: money('10.00'),
      rollover: 'none',
    });
    expect(a.month).toBe('2026-02');
  });

  it('rejects an empty categoryId', () => {
    expect(() =>
      createBudgetAssignment({ categoryId: '', month: '2026-01', assigned: money('1.00'), rollover: 'none' }),
    ).toThrow(InvalidBudgetAssignmentError);
  });

  it('rejects a negative assigned amount', () => {
    expect(() =>
      createBudgetAssignment({ categoryId: 'x', month: '2026-01', assigned: money('-5.00'), rollover: 'none' }),
    ).toThrow(InvalidBudgetAssignmentError);
  });

  it('rejects a malformed month', () => {
    expect(() =>
      createBudgetAssignment({ categoryId: 'x', month: '2026-13', assigned: money('1.00'), rollover: 'none' }),
    ).toThrow(InvalidMonthError);
    expect(() =>
      createBudgetAssignment({ categoryId: 'x', month: '2026-1', assigned: money('1.00'), rollover: 'none' }),
    ).toThrow(InvalidMonthError);
  });

  it('rejects an unknown rollover policy', () => {
    expect(() =>
      createBudgetAssignment({
        categoryId: 'x',
        month: '2026-01',
        assigned: money('1.00'),
        rollover: 'monthly' as never,
      }),
    ).toThrow(InvalidRolloverPolicyError);
  });
});