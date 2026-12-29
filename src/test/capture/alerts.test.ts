import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DBS_PACKAGES,
  groupAlerts,
  filterQueuedAlerts,
  hasCurrencyAmount,
  localDate,
  MARI_PACKAGE,
  parseAlert,
  parseDbsAlert,
  parseMariAlert,
  parseWalletAlert,
  purchaseReading,
  sourceForPackage,
  type CapturedAlert,
} from '../../capture/alerts';

// Built from the owner's real notifications (2026-10-11), card digits kept as shown on screen.
const DBS_TEXT = 'A card txn of SGD9.57 from DBS/POSB card ending 1702 to NTUC FAIRPRICE HYPER HOUGANG 1 on 11 Oct 18:24 (SGT). If unauthorised, call 1800 339 6963.';
const at = (hh: number, mm: number): number => new Date(2026, 9, 11, hh, mm).getTime();

const dbs = (id: string, text: string, postedAt: number): CapturedAlert =>
  ({ id, source: 'dbs', packageName: 'com.dbs.sg.dbsmbanking', title: 'DBS digibank', text, postedAt });
const wallet = (id: string, title: string, text: string, postedAt: number): CapturedAlert =>
  ({ id, source: 'wallet', packageName: 'com.google.android.apps.walletnfcrel', title, text, postedAt });

describe('allowlist', () => {
  it('keeps only DBS apps, MariBank and Google Wallet', () => {
    expect(sourceForPackage('com.dbs.sg.dbsmbanking')).toBe('dbs');
    expect(sourceForPackage('com.dbs.sg.posbmbanking')).toBe('dbs');
    expect(sourceForPackage('sg.com.maribankmobile.digitalbank')).toBe('mari');
    expect(sourceForPackage('sg.com.maribankmobile')).toBeUndefined();
    expect(sourceForPackage('com.google.android.apps.walletnfcrel')).toBe('wallet');
    expect(sourceForPackage('com.google.android.apps.messaging')).toBeUndefined();
    expect(sourceForPackage('org.telegram.messenger')).toBeUndefined();
    expect(sourceForPackage('com.dbs.fake')).toBeUndefined();
    expect(sourceForPackage('com.dbsfake.app')).toBeUndefined();
  });

  it('allows exactly the DBS/POSB packages the Android listener allows', () => {
    const java = readFileSync(
      new URL('../../../android/app/src/main/java/app/meridian/finance/NotificationCaptureListener.java', import.meta.url),
      'utf8',
    );
    const list = /DBS_PACKAGES\s*=[\s\S]*?Arrays\.asList\(([\s\S]*?)\)\)\)/.exec(java)?.[1] ?? '';
    const nativePackages = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
    expect(nativePackages.length).toBeGreaterThan(0);
    expect(new Set(nativePackages)).toEqual(new Set(DBS_PACKAGES));
    expect(/MARI_PACKAGE\s*=\s*"([^"]+)"/.exec(java)?.[1]).toBe(MARI_PACKAGE);
  });

  it('parses the real MariBank outgoing PayNow alert exactly (issue #163)', () => {
    const text = "You have an outgoing PayNow transfer: You've sent S$3.80 from A/C ending 1705 to FIFTY YEARS TRADITION BREAD PL (UEN ending 562C) via PayNow on 19 Nov 2026 18:51.";
    expect(parseMariAlert(text)).toEqual({ total: '3.80', currency: 'SGD', merchant: 'FIFTY YEARS TRADITION BREAD PL' });
    const mari: CapturedAlert = { id: 'm2', source: 'mari', packageName: MARI_PACKAGE, title: 'MariBank', text, postedAt: at(18, 51) };
    expect(parseAlert(mari)?.total).toBe('3.80');
    // Payee without a UEN, thousands separator, and a non-matching amount.
    expect(parseMariAlert("You've sent S$1,234.50 from A/C ending 1705 to JOHN TAN via PayNow on 1 Nov 2026."))
      .toEqual({ total: '1234.50', currency: 'SGD', merchant: 'JOHN TAN' });
    expect(parseMariAlert("You've sent S$0.00 from A/C ending 1705 to X via PayNow")).toBeUndefined();
    expect(parseMariAlert('You received S$3.80 from JOHN via PayNow')).toBeUndefined();
  });

  it('reads the MariBank card authorisation alert as a payment waiting for approval', () => {
    const text = "You're making a transaction of SGD 81.00 on your card ending 7079. Tap to authorise your transaction.";
    const expected = { total: '81.00', currency: 'SGD', cardLast4: '7079', kind: 'authorisation' };
    expect(parseMariAlert(text)).toEqual(expected);
    const mari: CapturedAlert = { id: 'm3', source: 'mari', packageName: MARI_PACKAGE, title: 'Authorise Your Transaction', text, postedAt: at(9, 17) };
    expect(parseAlert(mari)).toEqual(expected);
    expect(purchaseReading(groupAlerts([mari])[0]!)).toEqual({ date: '2026-10-11', total: '81.00', currency: 'SGD' });
    // A shop name, when the wording gives one, and S$ with a thousands separator.
    expect(parseMariAlert("You\u2019re making a transaction of S$1,081.50 at ZARA ION on your card ending 7079."))
      .toEqual({ total: '1081.50', currency: 'SGD', merchant: 'ZARA ION', cardLast4: '7079', kind: 'authorisation' });
    expect(parseMariAlert("You're making a transaction of SGD 0.00 on your card ending 7079.")).toBeUndefined();
  });

  it('shows an unrecognised MariBank alert as-is, never merged with a Wallet alert', () => {
    // Made-up wording that no parser knows.
    const mari: CapturedAlert = { id: 'm1', source: 'mari', packageName: MARI_PACKAGE, title: 'MariBank', text: 'You spent S$9.57 at NTUC FAIRPRICE', postedAt: at(18, 24) };
    expect(parseAlert(mari)).toBeUndefined();
    const purchases = groupAlerts([mari, wallet('w1', 'NTUC FairPrice', 'SGD9.57 with Mari Debit Card', at(18, 25))]);
    expect(purchases).toHaveLength(2);
    expect(purchases.find((p) => p.alerts[0]!.source === 'mari')?.parsed).toBeUndefined();
  });
});

describe('currency amount filter', () => {
  it('recognises ISO codes and dollar symbols followed by an amount', () => {
    expect(hasCurrencyAmount('DBS', 'SGD9.57')).toBe(true);
    expect(hasCurrencyAmount('DBS', 'Paid SGD 30.00')).toBe(true);
    expect(hasCurrencyAmount('Wallet', 'S$12')).toBe(true);
    expect(hasCurrencyAmount('Wallet', 'Refund $12.50')).toBe(true);
    expect(hasCurrencyAmount('SGD 30.00', '')).toBe(true);
    expect(hasCurrencyAmount('DBS', 'CIO ... on 12 Oct, 7pm, as he unveils our Barbell Strategy arriving 14 Oct.')).toBe(false);
    expect(hasCurrencyAmount('DBS', 'Join our webinar on Oct 14 for 3 sessions')).toBe(false);
  });

  it('separates no-amount alerts for removal and keeps unknown amount alerts', () => {
    const marketing = dbs('marketing', 'Ready to grow your wealth? Hear from CIO ... on 12 Oct, 7pm, as he unveils our Barbell Strategy arriving 14 Oct. Get the insights you need to invest confidently.', at(18, 0));
    const unknown = dbs('unknown', 'Your card was charged USD 30.00 at a new merchant.', at(18, 1));
    const result = filterQueuedAlerts([marketing, unknown, wallet('wallet', 'Payment', 'S$12 with DBS Visa', at(18, 2))]);
    expect(result.kept.map((alert) => alert.id)).toEqual(['unknown', 'wallet']);
    expect(result.dropped.map((alert) => alert.id)).toEqual(['marketing']);
  });
});

describe('DBS card alert', () => {
  it('reads amount, currency, card and merchant exactly', () => {
    expect(parseDbsAlert(DBS_TEXT)).toEqual({ total: '9.57', currency: 'SGD', cardLast4: '1702', merchant: 'NTUC FAIRPRICE HYPER HOUGANG 1' });
  });

  it('keeps thousands and pads to two decimals', () => {
    expect(parseDbsAlert('A card txn of SGD1,234.5 from DBS/POSB card ending 0001 to SHOP')).toMatchObject({ total: '1234.50', merchant: 'SHOP' });
  });

  it('keeps a dot inside a merchant name', () => {
    expect(parseDbsAlert('A card txn of USD12.00 from DBS/POSB card ending 0001 to AMAZON.COM on 2 Oct 09:10 (SGT).')).toMatchObject({ currency: 'USD', merchant: 'AMAZON.COM' });
  });

  it('does not recognise other DBS notifications', () => {
    expect(parseDbsAlert('Your digibank login was successful.')).toBeUndefined();
    expect(parseDbsAlert('A card txn of SGD0.00 from DBS/POSB card ending 0001 to SHOP')).toBeUndefined();
  });
});

// Real DBS wordings with made-up names and digits.
const PAYNOW_SENT = 'Fr DBS: Successful PayNow: S$12.30 from A/C ending 0001 to TEST PAYEE (MOBILE ending 0002), 01 Dec 10:20 SGT. If unauthorised, call DBS hotline.';
const PAYNOW_IN = "You received SGD 12.30 from TEST, SENDER to your A/C ending 0001 on 06 Dec 16:57 SGT. Didn't expect this? If it's a joint A/C, it may be for your joint A/C holder. Otherwise, contact DBS hotline.";

describe('DBS account alerts', () => {
  it('reads an outgoing PayNow to a mobile number, a business or a plain name', () => {
    expect(parseDbsAlert(PAYNOW_SENT)).toEqual({ total: '12.30', currency: 'SGD', merchant: 'TEST PAYEE', accountLast4: '0001' });
    expect(parseDbsAlert('Fr DBS: Successful PayNow: S$1,234.00 from A/C ending 0001 to EXAMPLE FOODS (S) PTE. LTD. (UEN ending 000A), 18 Jun 17:39 SGT. If unauthorised, call DBS hotline.'))
      .toEqual({ total: '1234.00', currency: 'SGD', merchant: 'EXAMPLE FOODS (S) PTE. LTD.', accountLast4: '0001' });
    expect(parseDbsAlert('Fr DBS: Successful PayNow: S$5.00 from A/C ending 0001 to TEST, PAYEE, 1 Jan 09:05 SGT.'))
      .toMatchObject({ merchant: 'TEST, PAYEE' });
  });

  it('reads the notification as Android delivers it, with no title', () => {
    const alert: CapturedAlert = { ...dbs('p1', PAYNOW_SENT, at(17, 24)), title: '' };
    expect(filterQueuedAlerts([alert]).kept).toHaveLength(1);
    expect(purchaseReading(groupAlerts([alert])[0]!)).toEqual({ date: '2026-10-11', total: '12.30', currency: 'SGD', merchant: 'TEST PAYEE' });
  });

  it('reads money received as money in', () => {
    expect(parseDbsAlert(PAYNOW_IN)).toEqual({ total: '12.30', currency: 'SGD', merchant: 'TEST, SENDER', accountLast4: '0001', direction: 'in' });
  });

  it('reads NETS Scan & Pay, transfers and bill payments', () => {
    expect(parseDbsAlert('Your NETS Scan & Pay transaction of S$8.80 from A/C ending 0001 to TEST KOPI on 08 Dec 12:49 SGT was successful. If unauthorised, call DBS hotline.'))
      .toEqual({ total: '8.80', currency: 'SGD', merchant: 'TEST KOPI', accountLast4: '0001' });
    expect(parseDbsAlert('A FAST Funds Transfer of SGD400.00 from A/C ending 0001 to TEST SERVICES (A/C ending 0002) on 02 Sep 16:58 (SGT) was completed. If unauthorised, call DBS.'))
      .toEqual({ total: '400.00', currency: 'SGD', merchant: 'TEST SERVICES', accountLast4: '0001' });
    expect(parseDbsAlert('A Bill Payment of SGD128.00 from A/C ending 0001 to TEST POWER (Ref ending 0003) on 25 Sep 13:10 (SGT) was completed.'))
      .toMatchObject({ total: '128.00', merchant: 'TEST POWER' });
  });

  it('does not read failed payments, top-ups of an own wallet, or a zero or malformed amount', () => {
    expect(parseDbsAlert(PAYNOW_SENT.replace('Successful PayNow', 'Unsuccessful PayNow'))).toBeUndefined();
    expect(parseDbsAlert('A FAST Funds Transfer of SGD400.00 from A/C ending 0001 to TEST (A/C ending 0002) on 02 Sep 16:58 (SGT) was unsuccessful.')).toBeUndefined();
    expect(parseDbsAlert('Fr DBS: Successful Top Up: S$50.00 from A/C ending 0001 to PayLah! (MOBILE ending 0002), 06 Dec 16:57 SGT.')).toBeUndefined();
    expect(parseDbsAlert(PAYNOW_SENT.replace('12.30', '0.00'))).toBeUndefined();
    expect(parseDbsAlert(PAYNOW_SENT.replace('12.30', '12.305'))).toBeUndefined();
  });

  it('never merges an account alert with a Wallet payment of the same amount', () => {
    const purchases = groupAlerts([dbs('p1', PAYNOW_SENT, at(17, 24)), wallet('w1', 'Shop', 'SGD12.30 with DBS Visa Plat', at(17, 25))]);
    expect(purchases).toHaveLength(2);
  });
});

describe('Google Wallet alert', () => {
  it('reads amount, currency, merchant and card', () => {
    expect(parseWalletAlert('NTUC FairPrice App Payment', 'SGD9.57 with DBS Visa Plat')).toEqual({ total: '9.57', currency: 'SGD', merchant: 'NTUC FairPrice App Payment', cardLabel: 'DBS Visa Plat' });
  });

  it('treats S$ as SGD and leaves a bare $ for the account currency', () => {
    expect(parseWalletAlert('Shop', 'S$4.20 with DBS Visa Plat')).toMatchObject({ total: '4.20', currency: 'SGD' });
    const bare = parseWalletAlert('Shop', '$4.20 with DBS Visa Plat');
    expect(bare?.total).toBe('4.20');
    expect(bare?.currency).toBeUndefined();
  });

  it('does not recognise other Wallet notifications', () => {
    expect(parseWalletAlert('Google Wallet', 'Your card is ready to use')).toBeUndefined();
  });
});

describe('grouping alerts into purchases', () => {
  it('merges the DBS and Wallet alerts for one purchase, DBS wording first', () => {
    const purchases = groupAlerts([
      wallet('w1', 'NTUC FairPrice App Payment', 'SGD9.57 with DBS Visa Plat', at(18, 24)),
      dbs('d1', DBS_TEXT, at(18, 25)),
    ]);
    expect(purchases).toHaveLength(1);
    const [purchase] = purchases;
    expect(purchase!.alerts.map((a) => a.id)).toEqual(['w1', 'd1']);
    expect(purchase!.parsed).toEqual({ total: '9.57', currency: 'SGD', cardLast4: '1702', merchant: 'NTUC FAIRPRICE HYPER HOUGANG 1', cardLabel: 'DBS Visa Plat' });
    expect(purchase!.date).toBe('2026-10-11');
  });

  it('never merges a MariBank PayNow alert with a Wallet or DBS alert (Codex review, #164)', () => {
    const mari = (postedAt: number): CapturedAlert => ({
      id: 'm1', source: 'mari', packageName: MARI_PACKAGE, title: 'MariBank', postedAt,
      text: "You've sent S$3.80 from A/C ending 1705 to SHOP PL via PayNow on 11 Oct 2026 18:51.",
    });
    const w = (postedAt: number): CapturedAlert => wallet('w1', 'Shop', 'SGD3.80 with DBS Visa Plat', postedAt);
    expect(groupAlerts([w(at(18, 50)), mari(at(18, 51))])).toHaveLength(2);
    expect(groupAlerts([mari(at(18, 50)), w(at(18, 51))])).toHaveLength(2);
    expect(groupAlerts([dbs('d1', 'A card txn of SGD3.80 from DBS/POSB card ending 1702 to SHOP on 11 Oct 18:50 (SGT).', at(18, 50)), mari(at(18, 51))])).toHaveLength(2);
  });

  it('keeps two same-amount purchases from the same app apart', () => {
    expect(groupAlerts([dbs('a', DBS_TEXT, at(12, 0)), dbs('b', DBS_TEXT, at(12, 1))])).toHaveLength(2);
  });

  it('keeps alerts far apart in time, or with different amounts, apart', () => {
    expect(groupAlerts([dbs('a', DBS_TEXT, at(12, 0)), wallet('b', 'Shop', 'SGD9.57 with DBS Visa Plat', at(12, 30))])).toHaveLength(2);
    expect(groupAlerts([dbs('a', DBS_TEXT, at(12, 0)), wallet('b', 'Shop', 'SGD9.58 with DBS Visa Plat', at(12, 1))])).toHaveLength(2);
  });

  it('keeps a DBS purchase apart from a Wallet purchase on another bank\'s card', () => {
    // Same amount, a minute apart, but the Wallet card is not a DBS or POSB card: two purchases.
    const purchases = groupAlerts([dbs('d1', DBS_TEXT, at(18, 24)), wallet('w1', 'Cold Storage', 'SGD9.57 with Citi Visa', at(18, 25))]);
    expect(purchases.map((p) => p.alerts.map((a) => a.id))).toEqual([['w1'], ['d1']]);
  });

  it('keeps alerts apart when one of them does not name its currency', () => {
    // A bare "$" could be any dollar, so it is never merged into a DBS alert that says SGD.
    const purchases = groupAlerts([dbs('d1', DBS_TEXT, at(18, 24)), wallet('w1', 'Shop', '$9.57 with DBS Visa Plat', at(18, 25))]);
    expect(purchases).toHaveLength(2);
  });

  it('merges when the Wallet card name carries the same last four digits', () => {
    const purchases = groupAlerts([dbs('d1', DBS_TEXT, at(18, 24)), wallet('w1', 'Shop', 'SGD9.57 with Visa ••1702', at(18, 25))]);
    expect(purchases).toHaveLength(1);
  });

  it('keeps alerts apart when the Wallet card name carries other last four digits', () => {
    const purchases = groupAlerts([dbs('d1', DBS_TEXT, at(18, 24)), wallet('w1', 'Shop', 'SGD9.57 with DBS Visa ••9999', at(18, 25))]);
    expect(purchases).toHaveLength(2);
  });

  it('merges a POSB card name', () => {
    const purchases = groupAlerts([dbs('d1', DBS_TEXT, at(18, 24)), wallet('w1', 'Shop', 'SGD9.57 with POSB Everyday Card', at(18, 25))]);
    expect(purchases).toHaveLength(1);
  });

  it('shows unrecognised alerts on their own, newest first', () => {
    const purchases = groupAlerts([dbs('old', DBS_TEXT, at(9, 0)), dbs('odd', 'Something new from DBS', at(10, 0))]);
    expect(purchases.map((p) => p.alerts[0]!.id)).toEqual(['odd', 'old']);
    expect(purchases[0]!.parsed).toBeUndefined();
    expect(purchaseReading(purchases[0]!)).toEqual({ date: '2026-10-11' });
  });

  it('pre-fills the review form from the parsed purchase', () => {
    const [purchase] = groupAlerts([dbs('d1', DBS_TEXT, at(18, 25))]);
    expect(purchaseReading(purchase!)).toEqual({ date: '2026-10-11', total: '9.57', currency: 'SGD', merchant: 'NTUC FAIRPRICE HYPER HOUGANG 1' });
  });
});

describe('parseAlert and localDate', () => {
  it('routes by source', () => {
    expect(parseAlert(dbs('d', DBS_TEXT, 0))?.cardLast4).toBe('1702');
    expect(parseAlert(wallet('w', 'Shop', 'SGD1.00 with Card', 0))?.total).toBe('1.00');
  });
  it('uses the device-local date', () => {
    expect(localDate(new Date(2026, 0, 2, 23, 59).getTime())).toBe('2026-01-02');
  });
});
