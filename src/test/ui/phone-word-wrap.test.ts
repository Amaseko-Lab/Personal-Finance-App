import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Rebuilt phone screens (Home, More, Portfolio, Activity) keep words whole.
 * `overflow-wrap: anywhere` lets a flex or grid item shrink below one word,
 * so short labels broke mid-word on a phone ("Tran" / "sfer"). `break-word`
 * still stops long text from overflowing, but only splits a word that cannot
 * fit on a line by itself.
 */
const read = (path: string): string => readFileSync(join(process.cwd(), path), 'utf8');

const PHONE_SCREEN_CSS = [
  'src/app/overview/MobileHome.css',
  'src/app/net-worth/NetWorthPage.css',
  'src/app/investments/InvestmentsPage.css',
] as const;

describe('phone screens keep words whole', () => {
  it.each(PHONE_SCREEN_CSS)('%s never breaks words anywhere', (path) => {
    expect(read(path)).not.toMatch(/overflow-wrap:\s*anywhere/);
  });

  it('Activity row detail and More row detail wrap at word boundaries', () => {
    const txn = read('src/app/transactions/TransactionsPage.css');
    expect(txn).toMatch(/\.txn-cell__detail-text\s*\{[^}]*overflow-wrap:\s*break-word/);
    const shell = read('src/app/shell/AppShell.css');
    expect(shell).toMatch(/\.meridian-more__detail\s*\{[^}]*overflow-wrap:\s*break-word/);
  });
});
