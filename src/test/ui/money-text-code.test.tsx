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
