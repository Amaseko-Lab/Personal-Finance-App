// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MoneyText, formatMoney } from '../../components/ui/MoneyText';
import { Money } from '../../domain/money';
import { billTint, shortDue } from '../../app/recurring/UpcomingBills';

afterEach(cleanup);

it('draws a currency code quietly before the figure, keeping the same text', () => {
  const value = Money.fromDecimalString('-1234.56', 'SGD');
  render(<MoneyText value={value} quietCode={true} testId="m" />);
  const money = screen.getByTestId('m');
  expect(money.textContent).toBe(formatMoney(value));
  expect(money.querySelector('.num__code')!.textContent).toBe('SGD');
});

it('keeps large exact strings, signs and currencies distinct across repeated formatting', () => {
  const amount = '9007199254740993.01';
  expect(formatMoney(Money.fromDecimalString(amount, 'USD'), 'signed')).toBe('+$9,007,199,254,740,993.01');
  expect(formatMoney(Money.fromDecimalString('-0.01', 'SGD'))).toMatch(/^−SGD\s0\.01$/);
  expect(formatMoney(Money.fromDecimalString('0.02', 'USD'))).toBe('$0.02');
});

it('leaves a currency symbol as it is', () => {
  render(<MoneyText value={Money.fromDecimalString('5.00', 'USD')} quietCode={true} testId="m" />);
  expect(screen.getByTestId('m').textContent).toBe('$5.00');
  expect(screen.getByTestId('m').querySelector('.num__code')).toBeNull();
});

it('gives a bill a short due date and a tint that stays the same for the same payee', () => {
  expect(shortDue('2026-12-05')).toBe('Sat, 5 Dec');
  expect(billTint('Rent')).toBe(billTint('Rent'));
  expect(['teal', 'amber', 'indigo', 'green', 'rose', 'violet']).toContain(billTint('Singtel mobile'));
});
