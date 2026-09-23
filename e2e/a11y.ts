/**
 * Automated WCAG checks for production E2E (Stage 16).
 *
 * axe-core is injected into the real page and run in whichever engine the
 * project uses. The rule set is the WCAG 2.0/2.1/2.2 A + AA tags — the
 * UX_RULES accessibility floor. Every violation fails the test: there are no
 * disabled rules, no excluded selectors and no impact filter. `incomplete`
 * ("needs review") results are logged, not failed on.
 *
 * Callers scan only once the state is stable: the Store is ready and an exact
 * value for that state is already visible.
 */

import path from 'node:path';
import { expect, type Page } from '@playwright/test';

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const;

const AXE_SOURCE = path.resolve('node_modules/axe-core/axe.min.js');

interface AxeNodeSummary {
  readonly target: string;
  readonly message: string;
}

interface AxeRuleSummary {
  readonly id: string;
  readonly impact: string | null;
  readonly help: string;
  readonly nodes: readonly AxeNodeSummary[];
}

interface AxeSummary {
  readonly violations: readonly AxeRuleSummary[];
  readonly incomplete: readonly string[];
  readonly passes: number;
}

function describe(violations: readonly AxeRuleSummary[]): string {
  return violations
    .map((rule) =>
      [
        `${rule.id} [${rule.impact ?? 'n/a'}] ${rule.help}`,
        ...rule.nodes.map((node) => `    ${node.target} — ${node.message}`),
      ].join('\n'),
    )
    .join('\n');
}

/**
 * Run axe against the whole document and fail on any WCAG A/AA violation.
 * `label` names the application state in the failure message and in the
 * `[axe]` evidence line printed for the stage report.
 */
export async function expectNoAxeViolations(page: Page, label: string): Promise<void> {
  // A hovered control is a transient state; scan the resting UI.
  await page.mouse.move(0, 0);
  const injected = await page.evaluate(() => 'axe' in window);
  if (!injected) await page.addScriptTag({ path: AXE_SOURCE });

  const summary = await page.evaluate(async (tags: string[]): Promise<AxeSummary> => {
    interface AxeCheck { readonly message: string }
    interface AxeNode {
      readonly target: readonly unknown[];
      readonly any: readonly AxeCheck[];
      readonly all: readonly AxeCheck[];
      readonly none: readonly AxeCheck[];
    }
    interface AxeRule {
      readonly id: string;
      readonly impact?: string | null;
      readonly help: string;
      readonly nodes: readonly AxeNode[];
    }
    interface AxeResults {
      readonly violations: readonly AxeRule[];
      readonly incomplete: readonly AxeRule[];
      readonly passes: readonly AxeRule[];
    }
    const axe = (window as unknown as { axe: { run: (context: Document, options: unknown) => Promise<AxeResults> } }).axe;
    const results = await axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return {
      violations: results.violations.map((rule) => ({
        id: rule.id,
        impact: rule.impact ?? null,
        help: rule.help,
        nodes: rule.nodes.map((node) => ({
          target: node.target.map(String).join(' '),
          message: [...node.any, ...node.all, ...node.none].map((check) => check.message).join('; '),
        })),
      })),
      incomplete: results.incomplete.map((rule) => `${rule.id}(${rule.nodes.length})`),
      passes: results.passes.length,
    };
  }, [...WCAG_TAGS]);

  console.log(
    `[axe] ${engineOf(page)} ${label}: violations=${summary.violations.length} passes=${summary.passes}` +
      (summary.incomplete.length > 0 ? ` incomplete=${summary.incomplete.join(',')}` : ''),
  );
  expect(summary.violations, `axe WCAG A/AA violations in "${label}":\n${describe(summary.violations)}`).toEqual([]);
}

/**
 * Scan one stable state in the light and the dark theme (both are designed
 * themes with their own contrast pairs), and at the 390 px compact target when
 * `compact` is set. The viewport and colour scheme are restored afterwards.
 */
export async function expectAccessibleInThemes(
  page: Page,
  label: string,
  options: { readonly compact?: boolean } = {},
): Promise<void> {
  await expectNoAxeViolations(page, `${label} · light`);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectNoAxeViolations(page, `${label} · dark`);
  await page.emulateMedia({ colorScheme: 'light' });
  if (options.compact === true) {
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoAxeViolations(page, `${label} · 390px`);
    if (viewport !== null) await page.setViewportSize(viewport);
  }
}

function engineOf(page: Page): string {
  return page.context().browser()?.browserType().name() ?? 'unknown';
}
