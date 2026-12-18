// @vitest-environment jsdom
// The phone More page (approved board: meridian-ds/board/More.dc.html).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { MorePage } from '../../app/more/MorePage';

afterEach(() => { cleanup(); });

describe('More page', () => {
  it('has the big More title and the board\'s three groups, in order', () => {
    render(<MemoryRouter initialEntries={['/more']}><MorePage /></MemoryRouter>);
    expect(screen.getByRole('heading', { level: 1, name: 'More' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Investing', 'Planning', 'App']);
    const lists = screen.getAllByRole('list');
    const names = lists.map((list) => within(list).getAllByRole('link').map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')]));
    expect(names).toEqual([
      [['Portfolio', '/investments']],
      [['Budget', '/budget'], ['Goals', '/goals'], ['Plan', '/plan'], ['Money owed', '/owed']],
      [['Reports', '/reports'], ['Settings', '/settings']],
    ]);
    for (const link of screen.getAllByRole('link')) {
      const detail = document.getElementById(link.getAttribute('aria-describedby') ?? '');
      expect(detail?.textContent).not.toBe('');
    }
  });
});
