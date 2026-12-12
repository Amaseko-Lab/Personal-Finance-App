// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { greetingFor, useNetWorthCountUp } from '../../app/overview/HomeParts';
import { Money } from '../../domain/money';

const usd = (s: string) => Money.fromDecimalString(s, 'USD');
const KEY = 'meridian.home.net-worth.v1';

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] });
  vi.setSystemTime(new Date(2026, 8, 28, 10, 0, 0));
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('greets by the local hour', () => {
  const at = (hour: number) => greetingFor(new Date(2026, 8, 28, hour));
  expect([at(0), at(4), at(5), at(11), at(12), at(17), at(18), at(23)]).toEqual([
    'Good evening', 'Good evening', 'Good morning', 'Good morning', 'Good afternoon', 'Good afternoon', 'Good evening', 'Good evening',
  ]);
});

it('shows the exact net worth at once, and remembers it, when there is no earlier value', () => {
  const { result } = renderHook(() => useNetWorthCountUp(usd('1000.00')));
  expect(result.current.equals(usd('1000.00'))).toBe(true);
  expect(JSON.parse(window.localStorage.getItem(KEY)!)).toMatchObject({ minor: '100000', currency: 'USD' });
});

it('counts up from the last value on the first load of the day, and ends on the exact figure', () => {
  window.localStorage.setItem(KEY, JSON.stringify({ day: '2026-9-27', minor: '50000', currency: 'USD' }));
  const { result } = renderHook(() => useNetWorthCountUp(usd('1000.00')));
  act(() => { vi.advanceTimersByTime(250); });
  const middle = result.current;
  expect(middle.isGreaterThan(usd('500.00')) && middle.isLessThan(usd('1000.00'))).toBe(true);
  act(() => { vi.advanceTimersByTime(600); });
  expect(result.current.equals(usd('1000.00'))).toBe(true);
  expect(JSON.parse(window.localStorage.getItem(KEY)!).day).toBe('2026-9-28');
});

it('does not count up twice on the same day', () => {
  window.localStorage.setItem(KEY, JSON.stringify({ day: '2026-9-28', minor: '50000', currency: 'USD' }));
  const { result } = renderHook(() => useNetWorthCountUp(usd('1000.00')));
  act(() => { vi.advanceTimersByTime(250); });
  expect(result.current.equals(usd('1000.00'))).toBe(true);
});

it('never counts up under reduced motion', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }));
  window.localStorage.setItem(KEY, JSON.stringify({ day: '2026-9-27', minor: '50000', currency: 'USD' }));
  const { result } = renderHook(() => useNetWorthCountUp(usd('1000.00')));
  act(() => { vi.advanceTimersByTime(250); });
  expect(result.current.equals(usd('1000.00'))).toBe(true);
});

it('shows a later month exactly, without counting', () => {
  const { result, rerender } = renderHook(({ value }) => useNetWorthCountUp(value), { initialProps: { value: usd('1000.00') } });
  rerender({ value: usd('1234.56') });
  expect(result.current.equals(usd('1234.56'))).toBe(true);
});
