/**
 * Bank alerts captured from Android notifications, turned into reviewable
 * purchases.
 *
 * The Android app's notification listener keeps notifications only from an
 * allowlist of apps (the DBS / POSB digibank apps, MariBank and Google Wallet) and
 * queues only notifications whose title or text contains a currency amount.
 * This module reads those queued
 * alerts with one exact parser per known format: the amount is checked
 * through `Money` and kept as a decimal string, never a float. Text no parser
 * recognises is kept as-is for the person to complete or dismiss; nothing is
 * guessed.
 *
 * Several alerts can describe one purchase (DBS sends its own notification
 * and Google Wallet sends another when paying by phone). Alerts from different
 * sources with the same amount and the same named currency within a few
 * minutes, on a card the Wallet name ties to the DBS card, are grouped, so the
 * person confirms the purchase once. Without that evidence they stay separate.
 */

import { calendarDate, type CalendarDate } from '../domain/ledger/calendar-date';
import { Money } from '../domain/money';
import type { ReceiptReading } from '../receipts';

/** Which allowlisted app an alert came from. */
export type AlertSource = 'dbs' | 'mari' | 'wallet';

/** One notification as queued by the native listener. */
export interface CapturedAlert {
  readonly id: string;
  readonly source: AlertSource;
  readonly packageName: string;
  readonly title: string;
  readonly text: string;
  /** When Android posted the notification, in epoch milliseconds. */
  readonly postedAt: number;
}

export interface ParsedAlert {
  /** Positive decimal with two decimals, e.g. `9.57`. */
  readonly total: string;
  /** ISO 4217 code, when the alert names one. */
  readonly currency?: string;
  readonly merchant?: string;
  /** Last four digits of the card, when the alert names them. */
  readonly cardLast4?: string;
  /**
   * Last four digits of the bank account the money left or reached, when the
   * alert names an account ("A/C ending 1234") rather than a card. Such an
   * alert is a bank transfer, so it never describes a Google Wallet payment.
   */
  readonly accountLast4?: string;
  /** `in` when the alert says money was received. Otherwise the alert is a payment. */
  readonly direction?: 'in';
  /** The card's name as the alert gives it (e.g. `DBS Visa Plat`). */
  readonly cardLabel?: string;
  /**
   * `authorisation`: the bank is asking the person to approve a card payment
   * that has not gone through yet (MariBank's "Authorise Your Transaction").
   * It is offered as a pending purchase, never as a cleared one.
   */
  readonly kind?: 'authorisation';
}

/** One purchase to confirm: one or more alerts that describe it. */
export interface CapturedPurchase {
  readonly alerts: readonly CapturedAlert[];
  /** Undefined when no parser recognised any of the alerts. */
  readonly parsed?: ParsedAlert;
  readonly date: CalendarDate;
  readonly postedAt: number;
}

/** Alerts for the same purchase arrive within this many minutes of each other. */
export const SAME_PURCHASE_WINDOW_MS = 10 * 60 * 1000;

const WALLET_PACKAGE = 'com.google.android.apps.walletnfcrel';
// Keep this exact list in sync with NotificationCaptureListener.java (a test compares them).
export const DBS_PACKAGES: ReadonlySet<string> = new Set([
  'com.dbs.sg.dbsmbanking',
  'com.dbs.sg.posbmbanking',
]);
// The id on MariBank's own list of official app stores (maribank.sg help centre, article 10182).
export const MARI_PACKAGE = 'sg.com.maribankmobile.digitalbank';

// Keep this rule in sync with CurrencyAmountFilter.java. Matches an ISO-style
// three-letter currency code or S$/$ immediately before a numeric amount.
// Case-sensitive on purpose: "for 3" or "Oct 14" in marketing text is not an amount.
const CURRENCY_AMOUNT = /(?:\b[A-Z]{3}\s*|S\$\s*|\$\s*)[0-9][0-9,]*(?:\.[0-9]+)?/;

/** Whether a notification's title or text contains a currency amount. */
export function hasCurrencyAmount(title: string, text: string): boolean {
  return CURRENCY_AMOUNT.test(`${title}\n${text}`);
}

/** Split queued alerts into items to show and no-amount items to remove. */
export function filterQueuedAlerts(alerts: readonly CapturedAlert[]): {
  readonly kept: CapturedAlert[];
  readonly dropped: CapturedAlert[];
} {
  const kept: CapturedAlert[] = [];
  const dropped: CapturedAlert[] = [];
  for (const alert of alerts) {
    (hasCurrencyAmount(alert.title, alert.text) ? kept : dropped).push(alert);
  }
  return { kept, dropped };
}

/** The allowlist rule; keep the exact package list in sync with NotificationCaptureListener.java. */
export function sourceForPackage(packageName: string): AlertSource | undefined {
  if (packageName === WALLET_PACKAGE) return 'wallet';
  if (DBS_PACKAGES.has(packageName)) return 'dbs';
  if (packageName === MARI_PACKAGE) return 'mari';
  return undefined;
}

/** A decimal amount checked through `Money`; undefined when it is not a valid amount. */
function exactTotal(raw: string): string | undefined {
  try {
    const money = Money.fromDecimalString(raw.replace(/,/g, ''));
    if (money.isZero() || money.isNegative()) return undefined;
    return money.toDecimalString();
  } catch {
    return undefined;
  }
}

const DBS_CARD_TXN = /card txn of\s+([A-Z]{3})\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s+from\s+(.+?)\s+card ending\s+(\d{4})\s+to\s+(.+)/is;

// Pieces shared by the DBS account alerts. Keep them in sync with CaptureNotificationText.java.
const DBS_AMOUNT = String.raw`(?:([A-Z]{3})\s*|(S\$|\$)\s*)([0-9][0-9,]*(?:\.[0-9]{1,2})?)`;
const DBS_WHEN = String.raw`\d{1,2}\s+[A-Za-z]{3}\s+\d{1,2}:\d{2}\s+\(?SGT\)?`;
/** What DBS puts after a payee: "(MOBILE ending 0000)", "(UEN ending 000A)", "(A/C ending 0000)", "(Ref ending 0000)". */
const DBS_PROXY = String.raw`(?:\s*\([^()\r\n]*\bending\b[^()\r\n]*\))?`;
const DBS_FROM_ACCOUNT = String.raw`\s+from\s+(?:your\s+)?A/C ending\s+(\d{4})\s+to\s+([^\r\n]+?)`;

/** Each wording gives, in order: currency code, currency symbol, amount, account digits, payee. */
const DBS_PAID: readonly RegExp[] = [
  // "Fr DBS: Successful PayNow: S$8.00 from A/C ending 0001 to NAME (MOBILE ending 0002), 01 Dec 10:20 SGT."
  String.raw`\bSuccessful PayNow:\s*${DBS_AMOUNT}${DBS_FROM_ACCOUNT}${DBS_PROXY},\s*${DBS_WHEN}`,
  // "Your NETS Scan & Pay transaction of S$8.80 from A/C ending 0001 to SHOP on 08 Dec 12:49 SGT was successful."
  String.raw`\bNETS Scan\s*&\s*Pay transaction of\s+${DBS_AMOUNT}${DBS_FROM_ACCOUNT}${DBS_PROXY}\s+on\s+${DBS_WHEN}\s+was successful\b`,
  // "A FAST Funds Transfer of SGD400.00 from A/C ending 0001 to NAME (A/C ending 0002) on 02 Sep 16:58 (SGT) was completed."
  // "A Bill Payment of SGD128.00 from A/C ending 0001 to NAME (Ref ending 0002) on 25 Sep 13:10 (SGT) was completed."
  String.raw`\b(?:Funds Transfer|Bill Payment) of\s+${DBS_AMOUNT}${DBS_FROM_ACCOUNT}${DBS_PROXY}\s+on\s+${DBS_WHEN}(?:\s+was completed\b|\s*\.)`,
].map((pattern) => new RegExp(pattern, 'i'));

// "You received SGD 12.30 from NAME to your A/C ending 0001 on 06 Dec 16:57 SGT."
const DBS_RECEIVED = new RegExp(String.raw`\bYou(?:['’]ve| have)? received\s+${DBS_AMOUNT}\s+from\s+([^\r\n]+?)\s+to your\s+A/C ending\s+(\d{4})\s+on\s+${DBS_WHEN}`, 'i');

/** Money that left or reached a DBS / POSB bank account: PayNow, NETS Scan & Pay, transfers and bills. */
function parseDbsAccountAlert(text: string): ParsedAlert | undefined {
  const received = DBS_RECEIVED.exec(text);
  const match = received ?? DBS_PAID.map((pattern) => pattern.exec(text)).find((m) => m !== null) ?? null;
  if (match === null) return undefined;
  const total = exactTotal(match[3]!);
  if (total === undefined) return undefined;
  const currency = namedCurrency(match[1], match[2]);
  const [name, last4] = received !== null ? [match[4]!, match[5]!] : [match[5]!, match[4]!];
  return {
    total,
    ...(currency !== undefined ? { currency } : {}),
    ...(name.trim() !== '' ? { merchant: name.trim() } : {}),
    accountLast4: last4,
    ...(received !== null ? { direction: 'in' as const } : {}),
  };
}

/**
 * DBS digibank card alert: "A card txn of SGD9.57 from DBS/POSB card ending
 * 1702 to NTUC FAIRPRICE on 11 Oct 18:24 (SGT). If unauthorised, call ...",
 * and the account alerts above. Other DBS wording, such as a PayLah! top-up
 * (the person's own money moving), is not parsed.
 */
export function parseDbsAlert(text: string): ParsedAlert | undefined {
  const match = DBS_CARD_TXN.exec(text);
  if (match === null) return parseDbsAccountAlert(text);
  const [, currency, amount, , last4, rest] = match as unknown as [string, string, string, string, string, string];
  const total = exactTotal(amount);
  if (total === undefined) return undefined;
  const merchant = rest
    .split(/\s+on\s+\d{1,2}\s+[A-Za-z]{3}\b/)[0]!
    .split(/\.(?:\s|$)/)[0]!
    .trim();
  return {
    total,
    currency: currency.toUpperCase(),
    cardLast4: last4,
    ...(merchant !== '' ? { merchant } : {}),
  };
}

const WALLET_AMOUNT = /^\s*(?:([A-Z]{3})\s*|(S\$|\$))([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s+with\s+(.+?)\s*$/s;

/** Google Wallet: title is the merchant, text is "SGD9.57 with DBS Visa Plat". */
export function parseWalletAlert(title: string, text: string): ParsedAlert | undefined {
  const match = WALLET_AMOUNT.exec(text);
  if (match === null) return undefined;
  const [, code, symbol, amount, card] = match as unknown as [string, string | undefined, string | undefined, string, string];
  const total = exactTotal(amount);
  if (total === undefined) return undefined;
  // "S$" is Singapore dollars; a bare "$" could be any dollar, so it is left for the account's currency.
  const currency = code !== undefined ? code.toUpperCase() : symbol === 'S$' ? 'SGD' : undefined;
  const merchant = title.trim();
  return {
    total,
    ...(currency !== undefined ? { currency } : {}),
    ...(merchant !== '' ? { merchant } : {}),
    cardLabel: card,
  };
}

const MARI_PAYNOW_SENT = /you['’]ve sent\s+(?:([A-Z]{3})\s*|(S\$|\$))([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s+from\s+.+?\s+to\s+(.+?)\s+(?:\(UEN\b[^)]*\)\s+)?via PayNow\b/is;

const MARI_CARD_AUTH = /you['’]re making a transaction of\s+(?:([A-Z]{3})\s*|(S\$|\$))([0-9][0-9,]*(?:\.[0-9]{1,2})?)(?:\s+at\s+(.+?))?\s+on your card ending\s+(\d{4})\b/is;

/** "S$" is Singapore dollars; a bare "$" could be any dollar, so it is left for the account's currency. */
function namedCurrency(code: string | undefined, symbol: string | undefined): string | undefined {
  return code !== undefined ? code.toUpperCase() : symbol === 'S$' ? 'SGD' : undefined;
}

/**
 * MariBank, two wordings:
 *
 * - Outgoing PayNow: "You have an outgoing PayNow transfer: You've sent
 *   S$3.80 from A/C ending 1705 to FIFTY YEARS TRADITION BREAD PL (UEN ending
 *   562C) via PayNow on 19 Nov 2026 18:51."
 * - Card authorisation: "Authorise Your Transaction: You're making a
 *   transaction of SGD 81.00 on your card ending 7079. Tap to authorise your
 *   transaction." The payment is waiting for the person's approval, so it is
 *   marked `authorisation` and the alert names no shop.
 *
 * Other MariBank wording is not parsed.
 */
export function parseMariAlert(text: string): ParsedAlert | undefined {
  const paynow = MARI_PAYNOW_SENT.exec(text);
  if (paynow !== null) {
    const [, code, symbol, amount, payee] = paynow as unknown as [string, string | undefined, string | undefined, string, string];
    const total = exactTotal(amount);
    if (total === undefined) return undefined;
    const currency = namedCurrency(code, symbol);
    const merchant = payee.trim();
    return {
      total,
      ...(currency !== undefined ? { currency } : {}),
      ...(merchant !== '' ? { merchant } : {}),
    };
  }
  const auth = MARI_CARD_AUTH.exec(text);
  if (auth === null) return undefined;
  const [, code, symbol, amount, shop, last4] = auth as unknown as [string, string | undefined, string | undefined, string, string | undefined, string];
  const total = exactTotal(amount);
  if (total === undefined) return undefined;
  const currency = namedCurrency(code, symbol);
  const merchant = shop?.trim() ?? '';
  return {
    total,
    ...(currency !== undefined ? { currency } : {}),
    ...(merchant !== '' ? { merchant } : {}),
    cardLast4: last4,
    kind: 'authorisation',
  };
}

export function parseAlert(alert: CapturedAlert): ParsedAlert | undefined {
  switch (alert.source) {
    case 'dbs': return parseDbsAlert(`${alert.title}\n${alert.text}`);
    case 'wallet': return parseWalletAlert(alert.title, alert.text);
    case 'mari': return parseMariAlert(`${alert.title}\n${alert.text}`);
  }
}

/** The device-local calendar date of an epoch-millisecond time. */
export function localDate(epochMs: number): CalendarDate {
  const d = new Date(epochMs);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return calendarDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
}

interface Entry { readonly alert: CapturedAlert; readonly parsed: ParsedAlert | undefined }

// A Wallet card name that says the card is a DBS or POSB one, as in "DBS Visa Plat".
const DBS_FAMILY_CARD = /\b(?:DBS|POSB)\b/i;
// A standalone four-digit number in a Wallet card name is read as the card's last four digits.
const CARD_LAST4_IN_LABEL = /(?<!\d)\d{4}(?!\d)/;

/**
 * Whether a Wallet card name is positive evidence for the card a DBS alert
 * names. The two alerts share no identifier, so the only evidence is what the
 * Wallet name says: the same last four digits, or (when it gives none) that it
 * is a DBS or POSB card. A name that gives other digits, or another bank, is a
 * different card.
 */
function sameCard(bank: ParsedAlert, walletCard: ParsedAlert): boolean {
  const label = walletCard.cardLabel;
  // A PayNow or transfer alert names an account, not a card: Wallet never pays that way.
  if (label === undefined || bank.accountLast4 !== undefined) return false;
  const digits = CARD_LAST4_IN_LABEL.exec(label)?.[0];
  if (digits !== undefined && bank.cardLast4 !== undefined) return digits === bank.cardLast4;
  return DBS_FAMILY_CARD.test(label);
}

/**
 * Two alerts are one purchase only on positive evidence: the same exact amount
 * in the same named currency, within the window, from different sources, on a
 * card the Wallet name ties to the DBS one. Anything less stays two items,
 * because merged alerts are removed together and a wrongly merged purchase
 * would vanish unreviewed; a leftover duplicate is caught by the duplicate
 * check when the first one is saved.
 */
function samePurchase(a: Entry, b: Entry): boolean {
  if (a.parsed === undefined || b.parsed === undefined) return false;
  if (a.alert.source === b.alert.source) return false;
  if (a.parsed.total !== b.parsed.total) return false;
  if (a.parsed.currency === undefined || a.parsed.currency !== b.parsed.currency) return false;
  if (Math.abs(a.alert.postedAt - b.alert.postedAt) > SAME_PURCHASE_WINDOW_MS) return false;
  // Only a DBS alert and a Wallet alert describe one card purchase; a MariBank PayNow transfer never does.
  const pair = [a.alert.source, b.alert.source];
  if (!pair.includes('dbs') || !pair.includes('wallet')) return false;
  const [bank, wallet] = a.alert.source === 'dbs' ? [a.parsed, b.parsed] : [b.parsed, a.parsed];
  return sameCard(bank, wallet);
}

/** Merge what each alert says; the DBS alert's wording wins where both say something. */
function mergeParsed(entries: readonly Entry[]): ParsedAlert | undefined {
  const ordered = [...entries].sort((a, b) => (a.alert.source === 'dbs' ? -1 : 0) - (b.alert.source === 'dbs' ? -1 : 0));
  let merged: ParsedAlert | undefined;
  for (const { parsed } of ordered) {
    if (parsed === undefined) continue;
    merged = merged === undefined ? parsed : { ...parsed, ...merged };
  }
  return merged;
}

/** Group queued alerts into purchases to confirm, newest first. */
export function groupAlerts(alerts: readonly CapturedAlert[]): CapturedPurchase[] {
  const entries: Entry[] = [...alerts]
    .sort((a, b) => a.postedAt - b.postedAt)
    .map((alert) => ({ alert, parsed: parseAlert(alert) }));
  const groups: Entry[][] = [];
  for (const entry of entries) {
    const group = groups.find((g) => g.every((member) => samePurchase(member, entry)));
    if (group !== undefined) group.push(entry);
    else groups.push([entry]);
  }
  return groups
    .map((group) => {
      const postedAt = Math.min(...group.map((e) => e.alert.postedAt));
      const parsed = mergeParsed(group);
      return {
        alerts: group.map((e) => e.alert),
        ...(parsed !== undefined ? { parsed } : {}),
        date: localDate(postedAt),
        postedAt,
      };
    })
    .sort((a, b) => b.postedAt - a.postedAt);
}

/** The card or bank account an alert names, e.g. "card ending 1702" or "A/C ending 0001". */
export function alertAccountName(parsed: ParsedAlert | undefined): string | undefined {
  if (parsed?.cardLast4 !== undefined) return `card ending ${parsed.cardLast4}`;
  if (parsed?.accountLast4 !== undefined) return `A/C ending ${parsed.accountLast4}`;
  return undefined;
}

/** What the review form is pre-filled with. */
export function purchaseReading(purchase: CapturedPurchase): ReceiptReading {
  const parsed = purchase.parsed;
  return {
    date: purchase.date,
    ...(parsed?.total !== undefined ? { total: parsed.total } : {}),
    ...(parsed?.currency !== undefined ? { currency: parsed.currency } : {}),
    ...(parsed?.merchant !== undefined ? { merchant: parsed.merchant } : {}),
  };
}
