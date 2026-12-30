/**
 * The built-in assistant (roadmap Stage 18): deterministic answers from the
 * Overview read model, computed entirely on this device.
 *
 * It recognises a question's intent from its words, then answers only with
 * figures the read model already holds (or exact `Money` arithmetic on them:
 * a difference, an average). It never guesses a number, never gives
 * advice, and says plainly when it has nothing to go on. Every answer also
 * returns its figures as `facts` with a source and a link, which is what
 * the UI treats as authoritative, whoever wrote the prose.
 */

import { monthEndDate, monthStartDate, type Month } from '../../domain/budget/month';
import { Money } from '../../domain/money/money';
import { averageOf, ratioBasisPoints } from '../../domain/money/ratio';
import { basisPointsText, exactSignedCellText } from '../../viz/format';
import { transactionsDrillLink } from '../overview/links';
import type { OverviewCategorySpend, OverviewModel } from '../overview/query';
import { ASSET_CLASS_LABELS } from '../investments/labels';
import { formatDate } from '../format/dates';
import type { MonthDetail } from './month-detail';
import type { AssistantFact, AssistantIntent, AssistantListItem, AssistantProviderInfo, AssistantReply } from './types';

/** How many of the biggest spends the built-in answer lists. */
export const LISTED_SPENDS = 5;

export const BUILT_IN_PROVIDER: AssistantProviderInfo = { id: 'built-in', label: 'Built-in (on this device)', generated: false };

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function monthName(m: Month): string {
  return `${MONTH_ABBR[Number(m.slice(5, 7)) - 1] ?? m} ${m.slice(0, 4)}`;
}

/** Exact money text, e.g. `$1,200.00` / `−$50.00`; `signed` adds `+` to positive (never zero) values. */
export function money(value: Money, signed = false): string {
  return exactSignedCellText(value, { showPlus: signed && value.isPositive() });
}

const INTENT_PATTERNS: readonly (readonly [AssistantIntent, RegExp])[] = [
  ['help', /^\s*(help|what can you do|\?)\s*\??\s*$/],
  ['afford', /\b(afford|can i buy|should i buy|purchase)\b/],
  ['insights', /\b(tips?|insights?|improve|advice|suggest\w*|reduce|cut back|cut down|save more|saving more|anything unusual|stand out)\b/],
  ['plan', /\b(retire\w*|financial independence|fi\b|fire\b|projection|projected|project|future|forecast|long[- ]term|in \d+ years)\b/],
  ['investments', /\b(invest\w*|portfolio|holdings?|stocks?|bonds?|allocation|returns?|gains?|brokerage)\b/],
  ['goals', /\b(goals?|saving for|emergency fund)\b/],
  ['budget', /\b(budget\w*|overspen\w*|over budget|left to spend)\b/],
  ['income', /\b(income|earn\w*|salary|paid|savings rate|save rate|how much did i save|saved)\b/],
  ['spending', /\b(spen[dt]\w*|expenses?|costs?|where did .*money|biggest)\b/],
  ['net-worth', /\b(net worth|worth|assets|liabilit\w*|debt|balances?|how much do i have|cash)\b/],
  ['summary', /\b(summary|summari[sz]e|overview|how am i doing|how are my finances|recap|this month|status|update)\b/],
];

export function detectIntent(question: string): AssistantIntent {
  const q = question.toLowerCase();
  for (const [intent, pattern] of INTENT_PATTERNS) if (pattern.test(q)) return intent;
  return 'help';
}

/** The category the question names, if any (whole-word, case-insensitive; longest name wins). */
export function mentionedCategory(question: string, model: OverviewModel): { readonly categoryId: string; readonly label: string } | null {
  const q = ` ${question.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ')} `;
  const known = new Map<string, string>();
  for (const row of model.categoryHistory.rows) known.set(row.categoryId, row.label);
  for (const row of model.budgetRows) known.set(row.categoryId, row.name);
  let best: { categoryId: string; label: string } | null = null;
  for (const [categoryId, label] of known) {
    const needle = label.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim();
    if (needle === '' || !q.includes(` ${needle} `)) continue;
    if (best === null || label.length > best.label.length) best = { categoryId, label };
  }
  return best;
}

/** The first amount in the question (`$1,200`, `1200.50`, `2k`), in the model's currency. */
export function mentionedAmount(question: string, currency: string): Money | null {
  const match = /(?:\$\s*)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(k\b)?/i.exec(question);
  if (match === null) return null;
  const whole = match[1]!.replace(/,/g, '');
  const cents = (match[2] ?? '').padEnd(2, '0');
  let value = Money.fromDecimalString(`${whole}.${cents === '' ? '00' : cents}`, currency);
  if (match[3] !== undefined) value = Money.fromMinorUnits(value.minorUnits * 1000n, currency);
  return value.isPositive() ? value : null;
}

// ── Helpers over the model ──────────────────────────────────────────────────

function monthRange(model: OverviewModel): { from: string; to: string } {
  return { from: String(monthStartDate(model.month)), to: String(monthEndDate(model.month)) };
}

/** Average of the months before the selected one in the recent window (null when there are none with data). */
function previousAverage(values: readonly Money[], currency: string): { average: Money; months: number } | null {
  const earlier = values.slice(0, -1);
  if (earlier.length === 0) return null;
  const total = earlier.reduce((sum, v) => sum.plus(v), Money.zero(currency));
  return { average: averageOf(total, earlier.length), months: earlier.length };
}

function comparison(current: Money, average: Money): string {
  const diff = current.minus(average);
  if (diff.isZero()) return 'the same as';
  return diff.isPositive() ? `${money(diff)} more than` : `${money(diff.negated())} less than`;
}

function windowLabel(model: OverviewModel): string {
  const months = model.recentFlow.periods.slice(0, -1);
  if (months.length === 0) return '';
  return `${monthName(months[0]!.month)} to ${monthName(months[months.length - 1]!.month)}`;
}

function spendFact(model: OverviewModel, item: OverviewCategorySpend): AssistantFact {
  const range = monthRange(model);
  return {
    id: `spend-${item.categoryId}`,
    label: `${item.label}, ${monthName(model.month)}`,
    value: { kind: 'money', money: item.value },
    source: 'Ledger · cleared spending by category',
    href: transactionsDrillLink({ kinds: ['expense'], status: 'cleared', ...range, categoryId: item.categoryId }),
  };
}

function reply(intent: AssistantIntent, text: string[], facts: AssistantFact[], suggestions: string[]): AssistantReply {
  return { intent, text, facts, suggestions, provider: BUILT_IN_PROVIDER };
}

const noData = (model: OverviewModel): boolean => !model.history.hasAnyTransaction;

// ── Intents ────────────────────────────────────────────────────────────────

function netWorth(model: OverviewModel): AssistantReply {
  const text = [`Your net worth is ${money(model.netWorth)} at book value: the cleared balances of every account across all recorded dates, debts included.`];
  const facts: AssistantFact[] = [
    { id: 'net-worth', label: 'Net worth (book value)', value: { kind: 'money', money: model.netWorth }, source: 'Ledger · cleared balances', href: '/net-worth' },
  ];
  if (model.investments !== null && model.market.marketAccountCount > 0) {
    text.push(`With investments at your latest prices it is ${money(model.market.marketNetWorth)}, ${money(model.market.marketAdjustment, true)} from market value.`);
    facts.push({ id: 'net-worth-market', label: 'Net worth at market value', value: { kind: 'money', money: model.market.marketNetWorth }, source: 'Investments · manual prices', href: '/investments' });
  }
  const points = model.netWorthHistory.points;
  const last = points[points.length - 1];
  if (last?.change !== undefined) {
    text.push(`Month-end net worth changed by ${money(last.change, true)} during ${monthName(model.month)}.`);
    facts.push({ id: 'net-worth-change', label: `Change in ${monthName(model.month)}`, value: { kind: 'money', money: last.change, signed: true }, source: 'Ledger · net worth history', href: '/net-worth' });
  }
  if (points.length >= 13) {
    const yearAgo = points[points.length - 13]!;
    const change = last!.value.minus(yearAgo.value);
    text.push(`Over the 12 months to the end of ${monthName(model.month)}, month-end net worth moved ${money(change, true)}, from ${money(yearAgo.value)} at the end of ${yearAgo.label} to ${money(last!.value)}.`);
  }
  return reply('net-worth', text, facts, ['How much did I spend this month?', 'How are my investments doing?']);
}

const MONTH_COMPARISON = /\b(which|what) month\b|\bmonths?\b.*\b(most|least|highest|lowest)\b|\b(most|least) expensive month\b/;

/** The highest- and lowest-spending months in the recent window (ties go to the earliest month). */
function spendingByMonth(model: OverviewModel): AssistantReply {
  const periods = model.recentFlow.periods;
  const suggestions = ['Where did my money go this month?', 'Any tips to spend less?'];
  if (periods.length === 0) return reply('spending', ['There are no recent months to compare yet.'], [], suggestions);
  let high = periods[0]!;
  let low = periods[0]!;
  for (const p of periods) {
    if (p.spending.minus(high.spending).isPositive()) high = p;
    if (low.spending.minus(p.spending).isPositive()) low = p;
  }
  const window = `${monthName(periods[0]!.month)} to ${monthName(periods[periods.length - 1]!.month)}`;
  const monthFact = (id: string, label: string, p: typeof high): AssistantFact => ({
    id, label: `${label}: ${monthName(p.month)}`, value: { kind: 'money', money: p.spending }, source: 'Ledger · cleared income and spending',
    href: transactionsDrillLink({ kinds: ['expense'], status: 'cleared', from: String(monthStartDate(p.month)), to: String(monthEndDate(p.month)) }),
  });
  if (high.spending.minus(low.spending).isZero()) {
    return reply('spending', [`You spent the same, ${money(high.spending)}, in every month from ${window}.`], [monthFact('spend-month-high', 'Every month', high)], suggestions);
  }
  return reply('spending', [
    `From ${window}, you spent the most in ${monthName(high.month)} (${money(high.spending)}) and the least in ${monthName(low.month)} (${money(low.spending)}).`,
    `That is a difference of ${money(high.spending.minus(low.spending))}.`,
  ], [monthFact('spend-month-high', 'Highest spending', high), monthFact('spend-month-low', 'Lowest spending', low)], suggestions);
}

/** The month's biggest spends and top shops, worked out on this device ("explain a month"). */
function withDetail(base: AssistantReply, model: OverviewModel, detail: MonthDetail | null): AssistantReply {
  if (detail === null || detail.month !== model.month || detail.biggest.length === 0) return base;
  const range = monthRange(model);
  const items: AssistantListItem[] = detail.biggest.slice(0, LISTED_SPENDS).map((s) => ({
    id: s.ref,
    name: s.shop,
    sub: `${formatDate(s.date)} · ${s.category}`,
    amount: s.amount,
    transactionId: s.transactionId,
  }));
  const text = [...base.text];
  const shops = detail.shops.slice(0, 3);
  if (shops.length > 0) {
    const line = `Most went to ${shops.map((s) => `${s.shop} ${money(s.total)}${s.count > 1 ? ` (${s.count} times)` : ''}`).join(', ')}.`;
    // "What stands out" ends with its not-advice line; keep that last.
    if (base.intent === 'insights' && text.length > 0) text.splice(text.length - 1, 0, line);
    else text.push(line);
  }
  return {
    ...base,
    text,
    list: {
      title: `Biggest spends, ${monthName(model.month)}`,
      items,
      source: detail.spendCount > items.length ? `The ${items.length} largest of ${detail.spendCount} spends` : `From ${detail.spendCount} spend${detail.spendCount === 1 ? '' : 's'}`,
      href: transactionsDrillLink({ kinds: ['expense'], status: 'cleared', ...range }),
    },
  };
}

function spending(model: OverviewModel, question: string): AssistantReply {
  if (MONTH_COMPARISON.test(question.toLowerCase())) return spendingByMonth(model);
  const range = monthRange(model);
  const category = mentionedCategory(question, model);
  if (category !== null) {
    const history = model.categoryHistory.rows.find((r) => r.categoryId === category.categoryId);
    const current = history?.values[history.values.length - 1] ?? Money.zero(model.currency);
    const text = [`You spent ${money(current)} on ${category.label} in ${monthName(model.month)} (cleared, net of refunds).`];
    const facts: AssistantFact[] = [spendFact(model, { categoryId: category.categoryId, label: category.label, value: current })];
    const avg = history === undefined ? null : previousAverage(history.values, model.currency);
    if (avg !== null) {
      text.push(`That is ${comparison(current, avg.average)} your average of ${money(avg.average)} a month over ${windowLabel(model)}.`);
      facts.push({ id: `avg-${category.categoryId}`, label: `${category.label}, ${avg.months}-month average`, value: { kind: 'money', money: avg.average }, source: 'Ledger · cleared spending by category', href: `/reports?month=${model.month}` });
    }
    const budget = model.budgetRows.find((r) => r.categoryId === category.categoryId);
    if (budget !== undefined) {
      text.push(budget.isOverspent
        ? `It is over its budget of ${money(budget.available)} by ${money(budget.remaining.negated())}.`
        : `Its budget is ${money(budget.available)}, with ${money(budget.remaining)} left.`);
    }
    return reply('spending', text, facts, [`Am I over budget on ${category.label}?`, 'Where did my money go this month?']);
  }

  const total = model.monthFlow.spending;
  const text = [`You spent ${money(total)} in ${monthName(model.month)} (cleared spending; transfers between your accounts are not spending).`];
  const facts: AssistantFact[] = [
    { id: 'spending', label: `Spending, ${monthName(model.month)}`, value: { kind: 'money', money: total }, source: 'Ledger · cleared income and spending', href: transactionsDrillLink({ kinds: ['expense'], status: 'cleared', ...range }) },
  ];
  const avg = previousAverage(model.recentFlow.periods.map((p) => p.spending), model.currency);
  if (avg !== null) text.push(`That is ${comparison(total, avg.average)} your average of ${money(avg.average)} over ${windowLabel(model)}.`);
  const top = model.spendingByCategory.filter((c) => c.value.isPositive()).slice(0, 3);
  if (top.length > 0) {
    const positive = model.spendingByCategory.filter((c) => c.value.isPositive()).reduce((s, c) => s.plus(c.value), Money.zero(model.currency));
    const parts = top.map((c) => {
      const bp = ratioBasisPoints(c.value, positive);
      return `${c.label} ${money(c.value)}${bp === null ? '' : ` (${basisPointsText(bp)})`}`;
    });
    text.push(`The biggest categories were ${parts.join(', ')}.`);
    facts.push(...top.map((c) => spendFact(model, c)));
  }
  return reply('spending', text, facts, ['Any tips to spend less?', 'Am I on budget this month?']);
}

function income(model: OverviewModel): AssistantReply {
  const { income: inc, ordinaryNet } = model.monthFlow;
  const range = monthRange(model);
  const text = [`Your cleared income in ${monthName(model.month)} was ${money(inc)} and spending ${money(model.monthFlow.spending)}, so you kept ${money(ordinaryNet, true)}.`];
  if (model.savingsRateBp !== null) text.push(`That is a savings rate of ${basisPointsText(model.savingsRateBp)} of income.`);
  else text.push('There is no cleared income this month, so there is no savings rate to show.');
  const avg = previousAverage(model.recentFlow.periods.map((p) => p.income), model.currency);
  if (avg !== null) text.push(`Income averaged ${money(avg.average)} a month over ${windowLabel(model)}.`);
  const facts: AssistantFact[] = [
    { id: 'income', label: `Income, ${monthName(model.month)}`, value: { kind: 'money', money: inc }, source: 'Ledger · cleared income and spending', href: transactionsDrillLink({ kinds: ['income'], status: 'cleared', ...range }) },
    { id: 'net', label: 'Kept (income − spending)', value: { kind: 'money', money: ordinaryNet, signed: true }, source: 'Ledger · cleared income and spending', href: transactionsDrillLink({ kinds: ['income', 'expense'], status: 'cleared', ...range }) },
  ];
  if (model.savingsRateBp !== null) facts.push({ id: 'savings-rate', label: 'Savings rate', value: { kind: 'text', text: basisPointsText(model.savingsRateBp) }, source: 'Overview · net ÷ income', href: '/' });
  return reply('income', text, facts, ['Where did my money go this month?', 'When could I reach financial independence?']);
}

function budget(model: OverviewModel, question: string): AssistantReply {
  const link = `/budget?month=${model.month}`;
  if (model.budgetRows.length === 0) {
    return reply('budget', [`You have not assigned a budget for ${monthName(model.month)} yet, so there is nothing to compare spending against.`], [
      { id: 'spending', label: `Spending, ${monthName(model.month)}`, value: { kind: 'money', money: model.monthFlow.spending }, source: 'Ledger · cleared income and spending', href: link },
    ], ['Where did my money go this month?']);
  }
  const category = mentionedCategory(question, model);
  const row = category === null ? undefined : model.budgetRows.find((r) => r.categoryId === category.categoryId);
  if (row !== undefined) {
    const used = row.usedBp === null ? '' : ` (${basisPointsText(row.usedBp)} used)`;
    // Refunds can outweigh charges, which makes `spent` negative; say that instead of "spent −$5.00".
    const usage = row.spent.isNegative()
      ? `Refunds outweighed spending by ${money(row.spent.abs())}, against ${money(row.available)} available${used}.`
      : `You spent ${money(row.spent)} of ${money(row.available)}${used}.`;
    const text = [row.isOverspent
      ? `Yes: ${row.name} is over budget by ${money(row.remaining.negated())}. ${usage}`
      : `No: ${row.name} has ${money(row.remaining)} left. ${usage}`];
    return reply('budget', text, [
      { id: `budget-${row.categoryId}`, label: `${row.name} remaining`, value: { kind: 'money', money: row.remaining, signed: true }, source: 'Budget · this month', href: link },
    ], [`How much did I spend on ${row.name}?`, 'Any tips to spend less?']);
  }
  const p = model.budgetPulse;
  const spentText = p.spent.isNegative()
    ? `refunds outweighed spending by ${money(p.spent.abs())}`
    : `spent ${money(p.spent)}`;
  const text = [`For ${monthName(model.month)} you assigned ${money(p.assigned)} and ${spentText} in budgeted categories, leaving ${money(p.remaining, true)}.`];
  const over = model.budgetRows.filter((r) => r.isOverspent);
  if (over.length > 0) text.push(`Over budget: ${over.map((r) => `${r.name} by ${money(r.remaining.negated())}`).join(', ')}.`);
  else text.push('No category is over budget.');
  const nearly = model.budgetRows.filter((r) => !r.isOverspent && r.usedBp !== null && r.usedBp >= 9_000n && r.usedBp < 10_000n);
  if (nearly.length > 0) text.push(`Nearly used up: ${nearly.map((r) => `${r.name} (${money(r.remaining)} left)`).join(', ')}.`);
  return reply('budget', text, [
    { id: 'budget-remaining', label: 'Budget remaining', value: { kind: 'money', money: p.remaining, signed: true }, source: 'Budget · this month', href: link },
    { id: 'available', label: 'Available to budget', value: { kind: 'money', money: model.goalPulse.availableToBudget, signed: true }, source: 'Goals · availability', href: `/goals?month=${model.month}` },
  ], ['Any tips to spend less?', 'How are my goals doing?']);
}

function goals(model: OverviewModel): AssistantReply {
  const link = `/goals?month=${model.month}`;
  if (model.goalRows.length === 0) {
    return reply('goals', ['You have no savings goals yet. Goals reserve money for something specific and show how much to set aside each month.'], [], ['How much can I afford to spend?']);
  }
  const text: string[] = [];
  const facts: AssistantFact[] = [];
  for (const goal of model.goalRows) {
    const pct = basisPointsText(BigInt(goal.completionBps));
    let line = `${goal.name}: ${money(goal.saved)} of ${money(goal.target)} (${pct}).`;
    if (goal.isComplete) line += ' Fully funded.';
    else if (goal.isOverdue) line += ` Its target month (${monthName(goal.targetMonth!)}) has passed with ${money(goal.remaining)} still to go.`;
    else if (goal.requiredMonthly !== undefined && goal.targetMonth !== undefined) line += ` Setting aside ${money(goal.requiredMonthly)} a month reaches it by ${monthName(goal.targetMonth)}.`;
    else line += ` ${money(goal.remaining)} to go.`;
    text.push(line);
    facts.push({ id: `goal-${goal.id}`, label: `${goal.name} remaining`, value: { kind: 'money', money: goal.remaining }, source: 'Goals · contributions', href: link });
  }
  const monthly = model.goalRows.reduce((sum, g) => (g.requiredMonthly === undefined ? sum : sum.plus(g.requiredMonthly)), Money.zero(model.currency));
  if (monthly.isPositive()) {
    text.push(`Together that is ${money(monthly)} a month; this month you kept ${money(model.monthFlow.ordinaryNet, true)}.`);
    facts.push({ id: 'goals-monthly', label: 'Needed per month for dated goals', value: { kind: 'money', money: monthly }, source: 'Goals · planning', href: link });
  }
  return reply('goals', text, facts, ['How much can I afford to spend?', 'What does my long-term plan look like?']);
}

function investments(model: OverviewModel): AssistantReply {
  const inv = model.investments;
  if (inv === null) {
    return reply('investments', ['You have no investment accounts yet. Add one, then record holdings and prices to see value, gains and allocation.'], [], ['What is my net worth?']);
  }
  const text = [`Your investments are worth ${money(inv.marketValue)} (holdings at your latest manual prices; accounts without full prices count at book value).`];
  text.push(inv.gainBp === null
    ? `Gain versus money put in: ${money(inv.gain, true)}.`
    : `You have put in ${money(inv.netContributions)} net, so the gain is ${money(inv.gain, true)} (${basisPointsText(inv.gainBp, { showPlus: true })}).`);
  if (inv.allocation.length > 0) {
    const total = inv.allocation.reduce((s, a) => s.plus(a.value), Money.zero(model.currency));
    text.push(`Allocation: ${inv.allocation.map((a) => {
      const bp = ratioBasisPoints(a.value, total);
      return `${ASSET_CLASS_LABELS[a.assetClass]} ${bp === null ? money(a.value) : basisPointsText(bp)}`;
    }).join(', ')}.`);
  }
  text.push('Prices are the ones you entered; Meridian does not fetch market data.');
  return reply('investments', text, [
    { id: 'investments-value', label: 'Investments value', value: { kind: 'money', money: inv.marketValue }, source: 'Investments · manual prices', href: '/investments' },
    { id: 'investments-gain', label: 'Gain vs. contributed', value: { kind: 'money', money: inv.gain, signed: true }, source: 'Investments · ledger flows', href: '/investments' },
  ], ['What is my net worth?', 'When could I reach financial independence?']);
}

function plan(model: OverviewModel): AssistantReply {
  const p = model.plan;
  if (p === null) {
    return reply('plan', [
      'You have not saved a plan yet. The Plan page projects your net worth decades ahead from today\'s balances and your recent income and spending, using assumptions you choose (returns, inflation, retirement).',
      'Open it, check the default assumptions and save them as your plan; I can then summarise it here.',
    ], [{ id: 'plan-link', label: 'Plan', value: { kind: 'text', text: 'Not saved yet' }, source: 'Plan', href: '/plan' }], ['What is my savings rate?']);
  }
  const text = [
    `Your plan "${p.name}" projects a net worth of ${money(p.finalNetWorth)} in ${p.horizonYears} years (${monthName(p.finalMonth)}), about ${money(p.finalRealNetWorth)} in today's money.`,
    p.fiMonth === null
      ? `Financial independence (investments covering a year of spending at your withdrawal rate) is not reached within ${p.horizonYears} years under these assumptions.`
      : `Financial independence (investments covering a year of spending at your withdrawal rate) arrives around ${monthName(p.fiMonth)}.`,
    'A projection is arithmetic on your assumptions, not a prediction. Change them on the Plan page to see the effect.',
  ];
  return reply('plan', text, [
    { id: 'plan-final', label: `Projected net worth, ${monthName(p.finalMonth)}`, value: { kind: 'money', money: p.finalNetWorth }, source: `Plan · "${p.name}"`, href: `/plan?scenario=${encodeURIComponent(p.scenarioId)}` },
    { id: 'plan-fi', label: 'Financial independence', value: { kind: 'text', text: p.fiMonth === null ? `Not within ${p.horizonYears} years` : monthName(p.fiMonth) }, source: `Plan · "${p.name}"`, href: `/plan?scenario=${encodeURIComponent(p.scenarioId)}` },
  ], ['What is my savings rate?', 'How are my goals doing?']);
}

function afford(model: OverviewModel, question: string): AssistantReply {
  const amount = mentionedAmount(question, model.currency);
  const capacity = model.goalPulse.availableCapacity;
  const facts: AssistantFact[] = [
    { id: 'capacity', label: 'Available now', value: { kind: 'money', money: capacity }, source: 'Goals · availability', href: `/goals?month=${model.month}` },
  ];
  const explain = 'Available money is cleared money in checking, savings and cash that is not already set aside for this month\'s budget or your goals.';
  if (amount === null) {
    return reply('afford', [`Tell me the amount, for example "Can I afford $1,200?". ${explain} Right now it is ${money(capacity)}.`], facts, ['Can I afford $500?']);
  }
  const left = capacity.minus(amount);
  const text = left.isNegative()
    ? [`${money(amount)} is more than the ${money(capacity)} you have available, by ${money(left.negated())}. Paying for it would mean using money budgeted for this month or saved for goals.`]
    : [`Yes, ${money(amount)} fits within the ${money(capacity)} you have available, leaving ${money(left)} unassigned.`];
  text.push(explain, 'This checks the money you have now; it is not financial advice.');
  facts.push({ id: 'after', label: 'Left after this purchase', value: { kind: 'money', money: left, signed: true }, source: 'Calculated · available − amount' });
  return reply('afford', text, facts, ['How are my goals doing?', 'Am I on budget this month?']);
}

function insights(model: OverviewModel): AssistantReply {
  const text: string[] = [];
  const facts: AssistantFact[] = [];
  for (const row of model.budgetRows.filter((r) => r.isOverspent)) {
    text.push(`${row.name} is over budget by ${money(row.remaining.negated())} this month.`);
    facts.push({ id: `over-${row.categoryId}`, label: `${row.name} over budget`, value: { kind: 'money', money: row.remaining, signed: true }, source: 'Budget · this month', href: `/budget?month=${model.month}` });
  }
  const rising = model.categoryHistory.rows
    .map((row) => {
      const current = row.values[row.values.length - 1]!;
      const avg = previousAverage(row.values, model.currency);
      if (avg === null || !avg.average.isPositive()) return null;
      const bp = ratioBasisPoints(current.minus(avg.average), avg.average);
      return bp !== null && bp >= 2_000n && current.minus(avg.average).minorUnits >= 2_000n ? { row, current, avg: avg.average, bp } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => (b.bp > a.bp ? 1 : b.bp < a.bp ? -1 : 0))
    .slice(0, 2);
  for (const r of rising) {
    text.push(`${r.row.label} spending is ${money(r.current)}, ${basisPointsText(r.bp)} above its recent average of ${money(r.avg)}.`);
    facts.push(spendFact(model, { categoryId: r.row.categoryId, label: r.row.label, value: r.current }));
  }
  const uncategorized = model.spendingByCategory.find((c) => c.categoryId === 'none');
  if (uncategorized !== undefined && uncategorized.value.isPositive()) {
    text.push(`${money(uncategorized.value)} of this month's spending has no category; categorising it makes budgets and reports more accurate.`);
    facts.push(spendFact(model, uncategorized));
  }
  if (model.monthFlow.ordinaryNet.isNegative()) {
    text.push(`You spent ${money(model.monthFlow.ordinaryNet.negated())} more than you earned this month.`);
  }
  for (const goal of model.goalRows.filter((g) => g.isOverdue)) {
    text.push(`${goal.name} passed its target month with ${money(goal.remaining)} still to go; a new target month would give it a realistic monthly amount.`);
  }
  const monthly = model.goalRows.reduce((sum, g) => (g.requiredMonthly === undefined ? sum : sum.plus(g.requiredMonthly)), Money.zero(model.currency));
  if (monthly.isPositive() && monthly.isGreaterThan(model.monthFlow.ordinaryNet)) {
    text.push(`Your dated goals need ${money(monthly)} a month, more than the ${money(model.monthFlow.ordinaryNet, true)} you kept this month.`);
  }
  if (text.length === 0) {
    text.push(`Nothing stands out for ${monthName(model.month)}: no category is over budget, no category is well above its recent average, and you kept ${money(model.monthFlow.ordinaryNet, true)}.`);
  }
  text.push('These are observations from your own numbers, not financial advice.');
  return reply('insights', text, facts, ['Where did my money go this month?', 'How are my goals doing?']);
}

function summary(model: OverviewModel): AssistantReply {
  const text = [
    `Here is ${monthName(model.month)} at a glance.`,
    `Net worth across all recorded dates: ${money(model.netWorth)}${model.investments !== null && model.market.marketAccountCount > 0 ? ` (${money(model.market.marketNetWorth)} with investments at market value)` : ''}.`,
    `Income ${money(model.monthFlow.income)}, spending ${money(model.monthFlow.spending)}, kept ${money(model.monthFlow.ordinaryNet, true)}${model.savingsRateBp === null ? '' : ` (${basisPointsText(model.savingsRateBp)} savings rate)`}.`,
  ];
  const top = model.spendingByCategory[0];
  if (top !== undefined && top.value.isPositive()) text.push(`Biggest spending category: ${top.label} at ${money(top.value)}.`);
  if (model.budgetRows.length > 0) {
    const over = model.budgetRows.filter((r) => r.isOverspent).length;
    text.push(`Budget: ${money(model.budgetPulse.remaining, true)} left${over > 0 ? `, ${over} ${over === 1 ? 'category' : 'categories'} over` : ', nothing over'}.`);
  }
  if (model.goalRows.length > 0) {
    const done = model.goalRows.filter((g) => g.isComplete).length;
    text.push(`Goals: ${done} of ${model.goalRows.length} fully funded.`);
  }
  return reply('summary', text, [
    { id: 'net-worth', label: 'Net worth (book value)', value: { kind: 'money', money: model.netWorth }, source: 'Ledger · cleared balances', href: '/net-worth' },
    { id: 'net', label: `Kept in ${monthName(model.month)}`, value: { kind: 'money', money: model.monthFlow.ordinaryNet, signed: true }, source: 'Ledger · cleared income and spending', href: '/' },
    { id: 'available', label: 'Available to budget', value: { kind: 'money', money: model.goalPulse.availableToBudget, signed: true }, source: 'Goals · availability', href: `/goals?month=${model.month}` },
  ], ['Any tips to spend less?', 'Where did my money go this month?']);
}

export const STARTER_QUESTIONS: readonly string[] = [
  'How am I doing this month?',
  'Where did my money go this month?',
  'Am I on budget?',
  'How are my goals doing?',
  'Can I afford $500?',
  'When could I reach financial independence?',
  'Which month did I spend the most?',
];

function help(): AssistantReply {
  return reply('help', [
    'I answer questions about your own numbers: net worth, spending (overall or by category), income and savings rate, budgets, goals, investments, your saved plan, whether a purchase fits, and what stands out this month.',
    'Every figure comes from your ledger on this device, with a link to where it lives.',
  ], [], [...STARTER_QUESTIONS.slice(0, 4)]);
}

/**
 * Answer a question from the Overview read model, and the month's spends in
 * detail when given (the biggest spends and top shops, for spending and
 * "what stands out" questions). Pure and deterministic.
 */
export function answerLocally(question: string, model: OverviewModel, detail: MonthDetail | null = null): AssistantReply {
  const intent = detectIntent(question);
  if (intent !== 'help' && noData(model) && model.accounts.length === 0) {
    return reply(intent, ['There is nothing to analyse yet: add or import an account and some transactions first.'], [
      { id: 'start', label: 'Get started', value: { kind: 'text', text: 'Transactions' }, source: 'Ledger', href: '/transactions' },
    ], []);
  }
  switch (intent) {
    case 'net-worth': return netWorth(model);
    case 'spending': {
      const base = spending(model, question);
      return mentionedCategory(question, model) === null && !MONTH_COMPARISON.test(question.toLowerCase()) ? withDetail(base, model, detail) : base;
    }
    case 'income': return income(model);
    case 'budget': return budget(model, question);
    case 'goals': return goals(model);
    case 'investments': return investments(model);
    case 'plan': return plan(model);
    case 'afford': return afford(model, question);
    case 'insights': return withDetail(insights(model), model, detail);
    case 'summary': return summary(model);
    case 'help': return help();
  }
}
