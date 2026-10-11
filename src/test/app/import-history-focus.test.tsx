// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Money } from '../../domain/money';
import type { Store } from '../../store';
import type { ImportHistoryItem } from '../../app/transactions/import-commands';

let items: ImportHistoryItem[] = [];
const undoImport = vi.fn(async (_store: Store, id: string): Promise<void> => {
  items = items.filter((item) => item.batch.id !== id);
});

vi.mock('../../app/transactions/import-commands', () => ({
  listImportHistory: async () => items,
  undoImport: (store: Store, id: string) => undoImport(store, id),
}));

const { ImportHistoryPanel } = await import('../../app/settings/ImportHistoryPanel');

function item(id: string, sourceName: string): ImportHistoryItem {
  return {
    batch: { id, sourceName, acceptedCount: 2, importedAt: 1_700_000_000_000 } as ImportHistoryItem['batch'],
    accountName: 'Checking',
    accountArchived: false,
    total: Money.fromMinorUnits(1000, 'USD'),
    format: 'CSV',
  };
}

beforeEach(() => {
  items = [item('b1', 'bank.csv'), item('b2', 'card.csv')];
  undoImport.mockClear();
});
afterEach(() => cleanup());

describe('ImportHistoryPanel inline undo confirmation: focus', () => {
  it('moves focus to Keep on open, back to Undo on cancel', async () => {
    const user = userEvent.setup();
    render(<ImportHistoryPanel store={{} as Store} />);
    const undo = await screen.findByRole('button', { name: 'Undo import of bank.csv' });
    await user.click(undo);
    const keep = screen.getByRole('button', { name: 'Keep' });
    expect(document.activeElement).toBe(keep);
    await user.click(keep);
    const restored = screen.getByRole('button', { name: 'Undo import of bank.csv' });
    expect(document.activeElement).toBe(restored);
    expect(undoImport).not.toHaveBeenCalled();
  });

  it('lets keyboard users cancel with Enter and keeps focus on the same row', async () => {
    const user = userEvent.setup();
    render(<ImportHistoryPanel store={{} as Store} />);
    await user.click(await screen.findByRole('button', { name: 'Undo import of card.csv' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Keep' }));
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Undo import of card.csv' }));
  });

  it('moves focus to the section heading and announces the result on confirm', async () => {
    const user = userEvent.setup();
    render(<ImportHistoryPanel store={{} as Store} />);
    await user.click(await screen.findByRole('button', { name: 'Undo import of bank.csv' }));
    await user.click(screen.getByRole('button', { name: /^Remove 2 transactions$/ }));
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Removed the 2 transactions imported from bank.csv.');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Import history' }));
    expect(undoImport).toHaveBeenCalledTimes(1);
  });
});
