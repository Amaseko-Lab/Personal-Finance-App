import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answerLocally, detectIntent, mentionedAmount, mentionedCategory } from '../../app/assistant/engine';
import { loadOverview, type OverviewModel } from '../../app/overview/query';
import { createScenario } from '../../app/plan/commands';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';

let store: Store;
let model: OverviewModel;

beforeAll(async () => {
  store = await createMemoryStore();
  await seedPortfolio(store);
  model = await loadOverview(store, '2026-09');
});
afterAll(async () => { await store.close(); });

const text = (question: string): string => answerLocally(question, model).text.join(' ');

describe('assistant intent and entity recognition (roadmap Stage 18)', () => {
  it.each([
    ['What is my net worth?', 'net-worth'],
    ['How much did I spend on groceries?', 'spending'],
    ['What is my savings rate?', 'income'],
    ['Am I over budget on dining?', 'budget'],
    ['How are my goals doing?', 'goals'],
    ['How is my portfolio doing?', 'investments'],
    ['When can I retire?', 'plan'],
    ['Can I afford a $1,200 laptop?', 'afford'],
    ['Any tips to spend less?', 'insights'],
    ['How am I doing this month?', 'summary'],
    ['Tell me a joke', 'help'],
  ])('%s → %s', (question, intent) => {
    expect(detectIntent(question)).toBe(intent);
  });

  it('finds the named category and the first amount', () => {
    expect(mentionedCategory('How much on Groceries lately?', model)).toEqual({ categoryId: 'groceries', label: 'Groceries' });
    expect(mentionedCategory('How much on food?', model)).toBeNull();
    expect(mentionedAmount('Can I afford $1,200.50?', 'USD')?.toDecimalString()).toBe('1200.50');
    expect(mentionedAmount('can I buy a 2k bike', 'USD')?.toDecimalString()).toBe('2000.00');
    expect(mentionedAmount('can I afford it', 'USD')).toBeNull();
  });
});

describe('built-in answers use only read-model figures', () => {
  it('net worth: book value, market value, monthly and yearly change', () => {
    const reply = answerLocally('What is my net worth?', model);
    expect(reply.provider.generated).toBe(false);
    expect(reply.text.join(' ')).toContain('Your net worth is $70,700.00 at book value');
    expect(reply.text.join(' ')).toContain('it is $79,050.00, +$8,350.00 from market value');
    expect(reply.text.join(' ')).toContain('changed by +$3,000.00 during Sep 2026');
    expect(reply.facts.map((f) => [f.id, f.href])).toEqual([
      ['net-worth', '/net-worth'],
      ['net-worth-market', '/investments'],
      ['net-worth-change', '/net-worth'],
    ]);
  });

  it('spending overall and per category, compared with the recent average', () => {
    expect(text('How much did I spend this month?')).toContain('You spent $3,000.00 in Sep 2026');
    expect(text('How much did I spend this month?')).toContain('the same as your average of $3,000.00 over Apr 2026 to Aug 2026');
    expect(text('How much did I spend this month?')).toContain('Rent $2,000.00 (66.67%), Groceries $600.00 (20.00%), Dining $250.00 (8.33%)');
    const groceries = answerLocally('How much did I spend on groceries?', model);
    expect(groceries.text.join(' ')).toContain('You spent $600.00 on Groceries in Sep 2026');
    expect(groceries.text.join(' ')).toContain('Its budget is $650.00, with $50.00 left.');
    expect(groceries.facts[0]!.href).toBe('/transactions?kinds=expense&status=cleared&from=2026-09-01&to=2026-09-30&category=groceries');
  });

  it('compares spending across the recent months, highest and lowest', () => {
    const question = 'Which month did I spend the most?';
    expect(detectIntent(question)).toBe('spending');
    expect(text(question)).toBe('You spent the same, $3,000.00, in every month from Apr 2026 to Sep 2026.');

    const usd = (v: string): Money => Money.fromDecimalString(v, model.currency);
    const changed: Record<string, string> = { '2026-06': '3450.00', '2026-08': '2800.00' };
    const varied: OverviewModel = {
      ...model,
      recentFlow: { ...model.recentFlow, periods: model.recentFlow.periods.map((p) => (changed[p.month] === undefined ? p : { ...p, spending: usd(changed[p.month]!) })) },
    };
    const reply = answerLocally(question, varied);
    expect(reply.text.join(' ')).toBe('From Apr 2026 to Sep 2026, you spent the most in Jun 2026 ($3,450.00) and the least in Aug 2026 ($2,800.00). That is a difference of $650.00.');
    expect(reply.facts.map((f) => f.href)).toEqual([
      '/transactions?kinds=expense&status=cleared&from=2026-06-01&to=2026-06-30',
      '/transactions?kinds=expense&status=cleared&from=2026-08-01&to=2026-08-31',
    ]);
  });

  it('income and savings rate', () => {
    expect(text('What is my savings rate?')).toContain('income in Sep 2026 was $6,000.00 and ordinary spending $3,000.00, so you kept +$3,000.00');
    expect(text('What is my savings rate?')).toContain('savings rate of 50.00%');
  });

  it('budget overall and for one category', () => {
    expect(text('Am I on budget?')).toContain('Over budget: Dining by $50.00.');
    expect(text('Am I on budget?')).toContain('Nearly used up: Groceries ($50.00 left).');
    expect(text('Am I over budget on dining?')).toContain('Yes: Dining is over budget by $50.00. You spent $250.00 of $200.00 (125.00% used).');
    expect(text('Am I over budget on rent?')).toContain('No: Rent has $0.00 left.');
  });

  it('goals with the monthly amount each needs', () => {
    const t = text('How are my goals doing?');
    expect(t).toContain('Emergency fund: $10,000.00 of $20,000.00 (50.00%). Setting aside $666.67 a month reaches it by Dec 2027.');
    expect(t).toContain('Vacation: $500.00 of $4,000.00 (12.50%). Setting aside $388.89 a month reaches it by Jun 2027.');
    expect(t).toContain('Together that is $1,055.56 a month');
  });

  it('investments and the plan invitation, then the saved plan', async () => {
    expect(text('How is my portfolio doing?')).toContain('You have put in $32,000.00 net, so the gain is +$8,350.00 (+26.09%).');
    expect(text('How is my portfolio doing?')).toContain('Allocation: Stocks 91.08%, Bonds 8.92%.');
    expect(text('When can I retire?')).toContain('You have not saved a plan yet');

    const own = await createMemoryStore();
    await seedPortfolio(own);
    await createScenario(own, 'USD', 'Base plan');
    const withPlan = await loadOverview(own, '2026-09');
    await own.close();
    const reply = answerLocally('When can I retire?', withPlan);
    expect(reply.text[0]).toContain(`Your plan "Base plan" projects a net worth of`);
    expect(reply.facts.find((f) => f.id === 'plan-final')?.value).toEqual({ kind: 'money', money: withPlan.plan!.finalNetWorth });
  });

  it('affordability against available capacity, exactly', () => {
    expect(text('Can I afford $500?')).toContain('Yes, $500.00 fits within your available capacity of $28,500.00, leaving $28,000.00 unassigned.');
    expect(text('Can I afford $30,000?')).toContain('$30,000.00 is more than your available capacity of $28,500.00, by $1,500.00.');
    expect(text('Can I afford it?')).toContain('Tell me the amount');
  });

  it('insights report what stands out and say they are not advice', () => {
    const t = text('Any tips to spend less?');
    expect(t).toContain('Dining is over budget by $50.00 this month.');
    expect(t).toContain('not financial advice');
  });

  it('summary and help', () => {
    expect(text('How am I doing this month?')).toContain('Income $6,000.00, spending $3,000.00, kept +$3,000.00 (50.00% savings rate).');
    expect(text('How am I doing this month?')).toContain('Budget: $0.00 left, 1 category over.');
    expect(answerLocally('Tell me a joke', model).suggestions.length).toBeGreaterThan(0);
  });

  it('is honest on an empty ledger', async () => {
    const empty = await createMemoryStore();
    const blank = await loadOverview(empty, '2026-09');
    await empty.close();
    expect(answerLocally('What is my net worth?', blank).text[0]).toContain('nothing to analyse yet');
  });
});

describe('net-worth temporal attribution (1.0.0-rc.1 finding M2)', () => {
  it('never labels the all-dates book value as the month-end figure when later cleared facts exist', async () => {
    // The assistant always answers for the current month. A cleared transaction
    // dated after that month (entered ahead, the form's default status) is in
    // `Ledger.netWorth()` but not in the month-end history point.
    const later = await createMemoryStore();
    try {
      await seedPortfolio(later);
      await later.transactions.create(createTransaction({
        id: 'rent-october', accountId: 'p-checking', date: '2026-10-05', amount: Money.fromDecimalString('-2000.00', 'USD'), kind: 'expense',
      }));
      const september = await loadOverview(later, '2026-09');
      const monthEnd = september.netWorthHistory.points.at(-1)!;
      expect(monthEnd.date).toBe('2026-09-30');
      expect(monthEnd.value.toDecimalString()).toBe('70700.00');
      expect(september.netWorth.toDecimalString()).toBe('68700.00');

      const answer = answerLocally('What is my net worth?', september).text.join(' ');
      expect(answer).toContain('Your net worth is $68,700.00 at book value');
      expect(answer).not.toMatch(/\$68,700\.00[^.]*end of Sep 2026/);
      expect(answer).toContain('across all recorded dates');
      // Month-end movements are named as month-end figures, never as "it" (the all-dates value).
      expect(answer).not.toMatch(/\bit (changed|moved)\b/i);
      expect(answer).toContain('Month-end net worth changed by +$3,000.00 during Sep 2026.');
      expect(answer).toContain('Over the 12 months to the end of Sep 2026, month-end net worth moved +$70,700.00, from $0.00 at the end of Sep 2025 to $70,700.00.');

      const summary = answerLocally('How am I doing this month?', september).text.join(' ');
      expect(summary).toContain('Net worth across all recorded dates: $68,700.00');
    } finally {
      await later.close();
    }
  });
});
