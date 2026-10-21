// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ScrollRegion } from '../../components/ui/ScrollRegion';
import { Table, THead, TBody, TH, TD } from '../../components/ui/Table';

/**
 * A region that scrolls sideways must be a labelled, keyboard-focusable region
 * (WCAG 2.1.1); a table that fits must not add a Tab stop.
 */

type Observer = { readonly callback: () => void };
const observers: Observer[] = [];

class FakeResizeObserver {
  constructor(callback: () => void) { observers.push({ callback }); }
  observe(): void {}
  disconnect(): void {}
}

function setWidths(element: HTMLElement, scrollWidth: number, clientWidth: number): void {
  Object.defineProperty(element, 'scrollWidth', { configurable: true, value: scrollWidth });
  Object.defineProperty(element, 'clientWidth', { configurable: true, value: clientWidth });
}

function resize(): void {
  act(() => { for (const observer of observers) observer.callback(); });
}

beforeEach(() => {
  observers.length = 0;
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = FakeResizeObserver;
});
afterEach(() => {
  cleanup();
  delete (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver;
});

describe('ScrollRegion', () => {
  it('is plain content while it fits, and a labelled focusable region while it overflows', () => {
    const { container } = render(<ScrollRegion className="wrap" label="Prices, scrolls sideways"><p>wide content</p></ScrollRegion>);
    const wrap = container.querySelector<HTMLElement>('.wrap')!;
    expect(wrap.getAttribute('role')).toBeNull();
    expect(wrap.getAttribute('tabindex')).toBeNull();

    setWidths(wrap, 600, 343);
    resize();
    expect(screen.getByRole('region', { name: 'Prices, scrolls sideways' })).toBe(wrap);
    expect(wrap.tabIndex).toBe(0);

    setWidths(wrap, 343, 343);
    resize();
    expect(wrap.getAttribute('role')).toBeNull();
    expect(wrap.getAttribute('tabindex')).toBeNull();
  });

  it('does nothing where ResizeObserver does not exist', () => {
    delete (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver;
    const { container } = render(<ScrollRegion className="wrap"><p>content</p></ScrollRegion>);
    expect(container.querySelector('.wrap')!.getAttribute('tabindex')).toBeNull();
  });
});

describe('Table scroll region', () => {
  it('is named by its caption when it scrolls', () => {
    const { container } = render(
      <Table caption="Account balances">
        <THead><tr><TH>Account</TH></tr></THead>
        <TBody><tr><TD>Everyday</TD></tr></TBody>
      </Table>,
    );
    const wrap = container.querySelector<HTMLElement>('.meridian-table-wrap')!;
    expect(wrap.getAttribute('tabindex')).toBeNull();
    setWidths(wrap, 500, 343);
    resize();
    expect(screen.getByRole('region', { name: 'Account balances' })).toBe(wrap);
    expect(screen.getByRole('table', { name: 'Account balances' })).toBeTruthy();
  });
});
