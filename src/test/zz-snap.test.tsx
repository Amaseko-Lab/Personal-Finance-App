// @vitest-environment jsdom
// Temporary: renders phone screens to HTML for the screens page. Not committed.
import { afterEach, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { writeFileSync } from 'node:fs';
import App from '../app/App';
import { createMemoryStore, type Store } from '../store';
import { seedPortfolio } from '../app/store/seed-portfolio';

vi.mock('../app/store/boot', () => ({ bootStore: vi.fn(), onStoreHandedOver: vi.fn() }));

let store: Store;
afterEach(async () => { cleanup(); await store?.close(); vi.useRealTimers(); });

const dump = (key: string): void => writeFileSync(`/tmp/snap/${key}.html`, document.body.innerHTML);

async function open(path: string): Promise<void> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 8, 18, 10, 0, 0));
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: !/min-width|prefers-reduced|hover|pointer: fine|prefers-color-scheme: light|forced/.test(query), media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  window.history.replaceState(null, '', path);
  store = await createMemoryStore();
  await seedPortfolio(store);
  const { bootStore } = await import('../app/store/boot');
  vi.mocked(bootStore).mockResolvedValue(store);
  render(<App />);
  await waitFor(() => expect(document.querySelector('[aria-busy="true"]')).toBeNull(), { timeout: 8000 });
  await new Promise((r) => setTimeout(r, 400));
}
const expect = (v: unknown) => ({ toBeNull: () => { if (v !== null) throw new Error('busy'); } });

it('home', async () => { await open('/'); await screen.findByRole('heading', { level: 1, name: 'Home' }); await new Promise((r) => setTimeout(r, 300)); dump('home'); }, 20000);
it('activity', async () => { await open('/transactions'); await screen.findByRole('group', { name: 'Show' }); dump('activity'); }, 20000);
it('details', async () => {
  await open('/transactions'); await screen.findByRole('group', { name: 'Show' });
  const user = userEvent.setup();
  const first = document.querySelector<HTMLButtonElement>('tr[data-ledger-row] .txn-cell__link')!;
  await user.click(first);
  await screen.findByRole('heading', { name: 'Transaction details' });
  dump('details');
}, 20000);
it('more', async () => {
  await open('/'); await screen.findByRole('heading', { level: 1, name: 'Home' });
  const user = userEvent.setup();
  const buttons = screen.getAllByRole('button', { name: 'More' });
  await user.click(buttons[buttons.length - 1]!);
  await screen.findByRole('navigation', { name: 'More destinations' });
  dump('more');
}, 20000);
it('moneyflow', async () => { await open('/reports?month=2026-09&view=flow'); await new Promise((r) => setTimeout(r, 500)); dump('moneyflow'); }, 20000);
it('networth', async () => { await open('/net-worth'); await screen.findByTestId('net-worth-headline'); dump('networth'); }, 20000);
it('portfolio', async () => { await open('/investments'); await new Promise((r) => setTimeout(r, 500)); dump('portfolio'); }, 20000);
