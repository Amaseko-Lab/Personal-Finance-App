// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PhoneCategoryRow } from '../../app/budget/PhoneBudget';
import { Money } from '../../domain/money/money';
import type { BudgetRow } from '../../app/budget/query';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

describe('phone Budget category row', () => {
  it('says Refunded when refunds exceed charges, instead of showing money returned as spent', () => {
    const row = {
      name: 'Shopping', archived: false, assignment: usd('100.00'), carryIn: usd('0.00'),
      spent: usd('-50.00'), available: usd('100.00'), remaining: usd('150.00'), isOverspent: false,
    } as unknown as BudgetRow;
    render(<ul><PhoneCategoryRow row={row} pace={null} onOpen={() => {}} /></ul>);
    const button = screen.getByRole('button');
    expect(button.textContent?.replace(/\s+/g, ' ')).toContain('Refunded $50.00 of 100');
  });
});
