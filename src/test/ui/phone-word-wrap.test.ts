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
    // The More rows moved from the shell's sheet to the More page.
    const more = read('src/app/more/MorePage.css');
    expect(more).toMatch(/\.meridian-more__detail\s*\{[^}]*overflow-wrap:\s*break-word/);
  });
});

describe('phone labels are never squeezed below one word', () => {
  const home = read('src/app/overview/MobileHome.css');

  it('Home account names drop min-width: 0', () => {
    expect(home).not.toMatch(/\.mobile-home__account-title \{[^}]*min-width:\s*0/);
  });

  it('quick action names wrap only between words, never inside one ("Tran" / "sfer")', () => {
    expect(home).toMatch(/\.m-home__action-label \{[^}]*overflow-wrap:\s*normal/);
    expect(home).toMatch(/\.m-home__action-label \{[^}]*word-break:\s*keep-all/);
  });

  it('account cards put the name on its own line, above the figure', () => {
    expect(home).toMatch(/a\.mobile-home__account \{[^}]*flex-direction:\s*column/);
  });

  it('Net worth rows and Portfolio allocation keep names whole', () => {
    expect(read('src/app/net-worth/NetWorthPage.css')).not.toMatch(/\.networth-phone__part-text \{[^}]*min-width:\s*0/);
    expect(read('src/app/investments/InvestmentsPage.css')).toMatch(/minmax\(min-content, 1fr\)/);
  });
});
