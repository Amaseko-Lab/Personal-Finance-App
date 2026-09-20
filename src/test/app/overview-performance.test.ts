import { describe, it, expect } from 'vitest';
import { loadOverview, DEFAULT_HISTORY_MONTHS } from '../../app/overview/query';
import { queryTransactions, DEFAULT_QUERY } from '../../app/transactions/query';
import { availabilityPulse } from '../../app/goals/availability';
import { Ledger } from '../../domain/ledger/ledger';
import { HistoricalBalances } from '../../domain/ledger/historical';
import { Budget } from '../../domain/budget/budget';
import { monthStartDate, monthEndDate, shiftMonth, type Month } from '../../domain/budget/month';
import { calculateGoals } from '../../domain/goals';
import { createMemoryStore, type Store } from '../../store';
import { largeFixture, type LargeFixture } from '../store/large-fixture';

/**
 * Stage 10 — an ~10,000-record measurement of the Overview read-model path.
 *
 * This is a MEASUREMENT test, kept strictly separate from the correctness
 * suite. Its only committed bounds are the same loose sanity bounds the
 * existing 10k spike asserts (insert < 30s, load < 5s, ledger < 5s); every
 * other number is reported, never asserted. Nothing here optimizes anything:
 * it records what the currently-shipped code actually costs so the lead can
 * decide whether any follow-up is justified.
 *
 * Repetition convention (stated so the medians are reproducible): every phase
 * is run once as an untimed warm-up, then timed R = 9 times; the median is the
 * 5th sorted sample and p95 is a linear-interpolated percentile, both in
 * milliseconds via `performance.now()`. Async (I/O-bound) phases await their
 * underlying promise inside the timed window; CPU-bound phases time the
 * synchronous fold only.
 */

const R = 9;

function pct(sorted: readonly number[], p: number): number {
  if (sorted.length === 1) return sorted[0]!;
  const pos = p * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const below = sorted[lo]!;
  if (lo === hi) return below;
  return below + (sorted[hi]! - below) * (pos - lo);
}

interface Sample {
  readonly median: number;
  readonly p95: number;
  readonly min: number;
  readonly max: number;
  readonly runs: number;
}

function summarize(values: number[], runs: number): Sample {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    median: pct(sorted, 0.5),
    p95: pct(sorted, 0.95),
    min: sorted[0]!,
    max: sorted[sorted.length - 1]!,
    runs,
  };
}

/** Warm up once, then time a synchronous phase `runs` times (ms each). */
function measure(fn: () => void, runs = R): Sample {
  fn(); // warm-up (JIT / lazy micro-allocations), not recorded
  const values: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    values.push(performance.now() - t0);
  }
  return summarize(values, runs);
}

/** Warm up once, then time an async (I/O-bound) phase `runs` times, awaiting inside the window. */
async function measureAsync(fn: () => Promise<unknown>, runs = R): Promise<Sample> {
  await fn(); // warm-up, not recorded
  const values: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    await fn();
    values.push(performance.now() - t0);
  }
  return summarize(values, runs);
}

/**
 * Time one batch-insert rep against a *fresh* store. A batch must not be
 * re-inserted into the same DB (PK conflict), so each rep opens its own
 * migrated in-memory store, seeds the non-transaction facts, and times only the
 * atomic `saveMany` window.
 */
async function measureInsertRuns(corpus: LargeFixture, runs = R): Promise<Sample> {
  const runOnce = async (): Promise<number> => {
    const fresh = await createMemoryStore();
    try {
      await seed(fresh, corpus);
      const t0 = performance.now();
      await fresh.transaction(async () => {
        await fresh.transactions.saveMany(corpus.transactions);
      });
      return performance.now() - t0;
    } finally {
      await fresh.close();
    }
  };
  await runOnce(); // warm-up, not recorded
  const values: number[] = [];
  for (let i = 0; i < runs; i++) values.push(await runOnce());
  return summarize(values, runs);
}

/** The same 24-month series sampling loop `loadOverview` runs. */
function sampleSeries(historical: HistoricalBalances, selectedMonth: Month): void {
  const seq: Month[] = [];
  for (let i = DEFAULT_HISTORY_MONTHS - 1; i >= 0; i--) seq.push(shiftMonth(selectedMonth, -i));
  for (const m of seq) {
    const from = monthStartDate(m);
    const to = monthEndDate(m);
    void historical.flow(from, to);
    void historical.asOf(to);
  }
}

type AccountList = Awaited<ReturnType<Store['accounts']['list']>>;
type TransactionList = Awaited<ReturnType<Store['transactions']['list']>>;

/** The doubled fold: `Ledger.from` AND `HistoricalBalances.from` over one set. */
function doubledFold(accounts: AccountList, transactions: TransactionList): {
  readonly ledger: Ledger;
  readonly historical: HistoricalBalances;
} {
  const ledger = Ledger.from(accounts, transactions);
  const historical = HistoricalBalances.from(accounts, transactions);
  return { ledger, historical };
}

async function seed(store: Store, corpus: LargeFixture): Promise<void> {
  for (const account of corpus.accounts) await store.accounts.create(account);
  for (const category of corpus.categories) await store.categories.create(category);
  for (const assignment of corpus.assignments) await store.budgetAssignments.upsert(assignment);
  for (const goal of corpus.goals) await store.goals.create(goal);
  for (const contribution of corpus.contributions) await store.goalContributions.create(contribution);
}

describe('Stage 10 overview performance measurement (~10k records)', () => {
  it('measures the Overview read-model path and reports real timings', async () => {
    const corpus = largeFixture();
    const store = await createMemoryStore();
    try {
      // ---- Corpus integrity first: a broken corpus must never time anything.
      expect(corpus.counts.transactions).toBeGreaterThanOrEqual(9_000);
      expect(corpus.counts.transactions).toBeLessThanOrEqual(11_000);
      expect(corpus.counts.transfers).toBeGreaterThan(0);
      expect(corpus.counts.splitParents).toBeGreaterThan(0);

      // Accounts/categories/assignments/goals seed the non-measured facts.
      await seed(store, corpus);

      // 1) Store batch insert: one atomic saveMany per fresh, migrated store.
      const insert = await measureInsertRuns(corpus);

      // The main store still needs the corpus for every later phase; insert it
      // once, outside any timed window.
      await store.transaction(async () => {
        await store.transactions.saveMany(corpus.transactions);
      });

      // 2) Full fact load: the six repositories the Overview snapshot reads.
      const load = await measureAsync(async () => {
        await Promise.all([
          store.accounts.list(),
          store.transactions.list(),
          store.budgetAssignments.list(),
          store.goals.list(),
          store.goalContributions.list(),
          store.categories.list(),
        ]);
      });
      const [accounts, transactions, assignments, goals, contributions] = await Promise.all([
        store.accounts.list(),
        store.transactions.list(),
        store.budgetAssignments.list(),
        store.goals.list(),
        store.goalContributions.list(),
        store.categories.list(),
      ]);

      // Guards: persistence must not have lost or duplicated any row.
      expect(transactions.length).toBe(corpus.counts.transactions);
      expect(accounts.length).toBe(corpus.accounts.length);
      const splitParents = transactions.filter((tx) => tx.splits.length > 0).length;
      expect(splitParents).toBe(corpus.counts.splitParents);

      // 3) Authoritative fold.
      const ledgerBuild = measure(() => {
        void Ledger.from(accounts, transactions);
      });
      const ledger = Ledger.from(accounts, transactions);
      expect(ledger.transfers().length).toBe(corpus.counts.transfers);

      // 4a) Historical fold construction.
      const historicBuild = measure(() => {
        void HistoricalBalances.from(accounts, transactions);
      });
      const historical = HistoricalBalances.from(accounts, transactions);

      // Guard: the historical fold agrees with the current fold at the boundary.
      expect(historical.asOf(corpus.asOfBoundary).netWorth.minorUnits)
        .toBe(ledger.netWorth().minorUnits);

      // 4b) 24-point monthly series sampling over the same historical fold.
      const series = measure(() => sampleSeries(historical, corpus.selectedMonth));

      // 5) loadOverview end-to-end (the whole application read-model over a Store).
      const overviewBuild = await measureAsync(async () => {
        await loadOverview(store, corpus.selectedMonth);
      });
      const overview = await loadOverview(store, corpus.selectedMonth);

      // Guard: the composed net-worth history ends at the fold's exact value.
      expect(overview.netWorthHistory.points).toHaveLength(DEFAULT_HISTORY_MONTHS);
      expect(overview.netWorthHistory.points[DEFAULT_HISTORY_MONTHS - 1]!.value.minorUnits)
        .toBe(ledger.netWorth().minorUnits);
      expect(overview.netWorth.minorUnits).toBe(ledger.netWorth().minorUnits);

      // 6) Budget + goal composition over the SAME in-memory snapshot, so the
      // report can show whether the Overview is re-reading or re-folding.
      const budgetStep = measure(() => {
        const budget = Budget.from(assignments, ledger);
        void budget.monthResults(corpus.selectedMonth);
      });
      const goalStep = measure(() => {
        const budgetRows = Budget.from(assignments, ledger).monthResults(corpus.selectedMonth);
        void availabilityPulse({ accounts, ledger, budgetRows, goals, contributions, month: corpus.selectedMonth });
        void calculateGoals(goals, contributions, corpus.selectedMonth);
      });

      // 7) Drill query construction over the full set.
      const drill = measure(() => {
        void queryTransactions(transactions, accounts, {
          ...DEFAULT_QUERY,
          kinds: ['expense'],
          status: 'cleared',
          fromDate: corpus.fromDate,
          toDate: corpus.toDate,
        });
      });

      // Doubled-fold evidence: a load path that builds BOTH the ledger and the
      // historical fold over the same facts layers `Ledger.from` twice over the
      // same transaction set (HistoricalBalances.from validates via its own
      // internal Ledger.from), so measurement must isolate each fold plus the
      // combined path.
      const ledgerAlone = measure(() => {
        void Ledger.from(accounts, transactions);
      });
      const historicalAlone = measure(() => {
        void HistoricalBalances.from(accounts, transactions);
      });
      const combined = measure(() => {
        doubledFold(accounts, transactions);
      });

      // The only committed bounds mirror the existing 10k spike's loose sanity
      // set. Everything else above is observed, not gated.
      expect(insert.median).toBeLessThan(30_000);
      expect(load.median).toBeLessThan(5_000);
      expect(ledgerBuild.median).toBeLessThan(5_000);

      // ---- Report (human-readable lines the runs are read from). ----
      const report: string[] = [];
      const row = (name: string, s: Sample): void => {
        report.push(
          `${name.padEnd(38)} n=${String(s.runs).padStart(2)} ` +
          `median=${s.median.toFixed(1).padStart(8)}ms p95=${s.p95.toFixed(1).padStart(8)}ms ` +
          `min=${s.min.toFixed(1).padStart(8)}ms max=${s.max.toFixed(1).padStart(8)}ms`,
        );
      };
      row('1 store batch insert (saveMany)', insert);
      row('2 full fact load (Promise.all x6)', load);
      row('3 Ledger.from', ledgerBuild);
      row('4a HistoricalBalances.from', historicBuild);
      row('4b 24-pt monthly series', series);
      row('5 loadOverview end-to-end', overviewBuild);
      row('6 budget: Budget.from + monthResults', budgetStep);
      row('6 goal: pulse + calculateGoals', goalStep);
      row('7 drill: queryTransactions', drill);
      row('  doubled-fold combined (L+H)', combined);
      row('    Ledger.from alone', ledgerAlone);
      row('    HistoricalBalances.from alone', historicalAlone);
      report.push(
        `corpus: ${corpus.counts.transactions} tx / ${corpus.counts.transfers} transfers / ` +
        `${corpus.counts.splitParents} split-parents / ${accounts.length} accounts; seed=${corpus.seed}`,
      );
      console.log(`\n[overview-perf] Stage 10 measurement (R=${R} timed runs after 1 warm-up, ms):\n` + report.map((l) => `  ${l}`).join('\n'));
    } finally {
      await store.close();
    }
  }, 180_000);
});