/**
 * Design-system preview — developer-facing proof surface (internal route).
 * Demonstrates tokens, typography, colors, primitives, states, and the table
 * treatment with clearly-labeled sample content. Not production navigation.
 */

import { useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { PageHeader } from '../shell/AppShell';
import {
  Drawer,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  MonthNav,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  Select,
  Tooltip,
  Button,
  Badge,
  CategoryChip,
  StatusIndicator,
  TextField,
  TextArea,
  SelectField,
  Checkbox,
  MoneyText,
  PercentageText,
  DeltaText,
  Table,
  THead,
  TBody,
  TR,
  TH,
  TD,
  EmptyState,
  ErrorNote,
  Skeleton,
} from '../../components/ui';
import { Money } from '../../domain/money/money';
import { month, nextMonth, previousMonth } from '../../domain/budget/month';
import { formatMonth } from '../format/dates';
import './DesignSystemPage.css';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

function Section({ title, children, meta }: { readonly title: string; readonly meta?: string; readonly children: React.ReactNode }): ReactElement {
  return (
    <section className="ds-section" aria-labelledby={`ds-${title.replace(/\s+/g, '-').toLowerCase()}`}>
      <div className="ds-section__head">
        <h2 id={`ds-${title.replace(/\s+/g, '-').toLowerCase()}`}>{title}</h2>
        {meta !== undefined && <span className="ds-section__meta">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

/** Popover, Dropdown menu, Select, Tooltip, Drawer and MonthNav, each openable (sample content). */
function OverlaysSection(): ReactElement {
  const [sampleMonth, setSampleMonth] = useState(month('2026-08'));
  const [cadence, setCadence] = useState('monthly');
  const [sheetOpen, setSheetOpen] = useState(false);
  return (
    <Section title="Menus and sheets" meta="popover · menu · select · tooltip · bottom sheet (sample content)">
      <div className="ds-row">
        <MonthNav
          id="ds-month"
          label="Sample month controls"
          value={sampleMonth}
          display={formatMonth(sampleMonth)}
          onPrevious={() => setSampleMonth(previousMonth(sampleMonth))}
          onNext={() => setSampleMonth(nextMonth(sampleMonth))}
          onSelect={setSampleMonth}
        />
      </div>
      <div className="ds-row">
        <Popover>
          <PopoverTrigger asChild>
            <Button>Show a popover</Button>
          </PopoverTrigger>
          <PopoverContent labelledBy="ds-popover-title">
            <h3 id="ds-popover-title" className="ds-popover-title">Left to spend</h3>
            <p className="ds-popover-text">What you budgeted this month, less what you have spent so far.</p>
            <PopoverClose asChild>
              <Button size="sm">Close</Button>
            </PopoverClose>
          </PopoverContent>
        </Popover>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button>More</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem>Export CSV</DropdownMenuItem>
            <DropdownMenuItem disabled>Shortcuts</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem tone="destructive">Delete sample</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip content="Add a transaction">
          <Button aria-label="Add a transaction">
            <Plus size={16} aria-hidden="true" />
          </Button>
        </Tooltip>
        <Button onClick={() => setSheetOpen(true)}>Open a bottom sheet</Button>
      </div>
      <div className="ds-form">
        <Select
          id="ds-cadence"
          label="Repeats"
          helper="A styled select, for where a native one is not enough."
          value={cadence}
          onValueChange={setCadence}
          options={[
            { value: 'weekly', label: 'Every week' },
            { value: 'monthly', label: 'Every month' },
            { value: 'yearly', label: 'Every year' },
          ]}
        />
      </div>
      <Drawer open={sheetOpen} onOpenChange={setSheetOpen} title="Add a transaction" description="Sample sheet: nothing here is saved.">
        <div className="ds-stack">
          <Button>Type it in</Button>
          <Button>Scan a receipt</Button>
          <Button variant="ghost" onClick={() => setSheetOpen(false)}>Cancel</Button>
        </div>
      </Drawer>
    </Section>
  );
}

export function DesignSystemPage(): ReactElement {
  return (
    <>
      <PageHeader
        title="Design system"
        context="developer preview · tokens · primitives · not production UI"
      />

      <div className="ds-body">
        <Section title="Typography" meta="system grotesque · tabular numerals">
          <div className="ds-typography">
            <div className="ds-type-row ds-display">Display — net worth headline <span className="num">$128,440.00</span></div>
            <div className="ds-type-row ds-title">Title — page and section titles</div>
            <div className="ds-type-row ds-label">LABEL — COLUMN HEADERS, NAV, CAPTIONS</div>
            <div className="ds-type-row ds-body">Body — general interface text at the dense 14px base.</div>
            <div className="ds-type-row ds-compact">Compact body — helper and secondary text, 12px floor for essential UI.</div>
            <div className="ds-type-row ds-number">Financial value <span className="num">−$1,250.75</span> <span className="num">$10,000.00</span> <span className="num">+12.4%</span></div>
          </div>
        </Section>

        <Section title="Color" meta="warm paper light · desaturated near-black dark · one accent">
          <div className="ds-swatches" role="list">
            {(
              [
                ['page', 'var(--c-page)'],
                ['surface', 'var(--c-surface)'],
                ['surface-raised', 'var(--c-surface-raised)'],
                ['surface-inset', 'var(--c-surface-inset)'],
                ['border', 'var(--c-border)'],
                ['border-strong', 'var(--c-border-strong)'],
                ['text', 'var(--c-text)'],
                ['text-muted', 'var(--c-text-muted)'],
                ['text-faint', 'var(--c-text-faint)'],
                ['accent', 'var(--c-accent)'],
                ['positive', 'var(--c-positive)'],
                ['spending', 'var(--c-spending)'],
                ['negative', 'var(--c-negative)'],
                ['attention', 'var(--c-attention)'],
                ['info', 'var(--c-info)'],
              ] as const
            ).map(([name, value]) => (
              <div key={name} role="listitem" className="ds-swatch">
                <span className="ds-swatch__chip" style={{ background: value }} aria-hidden="true" />
                <span className="ds-swatch__name">{name}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Buttons" meta="primary / secondary / ghost / destructive — one primary CTA per screen">
          <div className="ds-row">
            <Button variant="primary">Primary action</Button>
            <Button>Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Delete</Button>
            <Button disabled>Disabled</Button>
          </div>
          <div className="ds-row">
            <Button size="sm" variant="secondary">Small</Button>
            <Button size="sm" variant="primary">Small primary</Button>
          </div>
        </Section>

        <Section title="Financial values" meta="tabular · signed · muted zero · semantics set by caller">
          <div className="ds-grid">
            <div>Exact: <MoneyText value={usd('1042.50')} /></div>
            <div>Negative: <MoneyText value={usd('-42.18')} tone="negative" /></div>
            <div>Muted zero: <MoneyText value={usd('0.00')} mutedZero /></div>
            <div>Percent: <PercentageText basisPoints={3333} /> <PercentageText basisPoints={10412} signed tone="positive" /></div>
            <div>Delta good: <DeltaText value={usd('128.90')} /></div>
            <div>Delta bad-when-up (spending): <DeltaText value={usd('54.20')} positiveIsGood={false} /></div>
          </div>
        </Section>

        <Section title="Category chips" meta="dot + name, never color alone">
          <div className="ds-row">
            <CategoryChip categoryId="groceries" name="Groceries" />
            <CategoryChip categoryId="dining" name="Dining out" />
            <CategoryChip />
          </div>
        </Section>

        <Section title="Badges & status" meta="glyph + color, never color alone">
          <div className="ds-row">
            <Badge tone="positive">Cleared</Badge>
            <Badge tone="attention">Needs review</Badge>
            <Badge tone="negative">Overdrawn</Badge>
            <Badge tone="info">Imported</Badge>
            <Badge>Neutral</Badge>
          </div>
          <div className="ds-row">
            <StatusIndicator tone="positive">Durable</StatusIndicator>
            <StatusIndicator tone="attention">Best effort</StatusIndicator>
          </div>
        </Section>

        <Section title="Inputs" meta="visible labels · persistent helpers · inline errors">
          <div className="ds-form">
            <TextField label="Payee" placeholder="e.g. Whole Foods" helper="Matches your rule 'Groceries'." />
            <TextField
              label="Amount"
              prefix="$"
              defaultValue="-42.18"
              validation="invalid"
              error="Enter a valid amount with up to two decimals, e.g. -42.18."
            />
            <SelectField
              label="Account"
              options={[
                { value: 'checking', label: 'Checking ····4821' },
                { value: 'savings', label: 'Savings ····1093' },
              ]}
            />
            <TextArea label="Notes" helper="Optional; searchable." />
            <Checkbox label="Mark as cleared" hint="Cleared transactions count toward reporting." />
          </div>
        </Section>

        <OverlaysSection />

        <Section title="Table treatment" meta="dense rows · hairline rules · tabular amounts (sample data)">
          <Table stickyHeader={true}>
            <THead>
              <tr>
                <TH width="34%">Payee</TH>
                <TH>Category</TH>
                <TH numeric={true} width="18%">Amount</TH>
              </tr>
            </THead>
            <TBody>
              <TR>
                <TD>Acme Payroll</TD>
                <TD>Income</TD>
                <TD numeric={true}><MoneyText value={usd('5000.00')} align="right" /></TD>
              </TR>
              <TR>
                <TD>Whole Foods Market</TD>
                <TD>Groceries</TD>
                <TD numeric={true}><MoneyText value={usd('-112.48')} tone="negative" align="right" /></TD>
              </TR>
              <TR>
                <TD>Savings transfer</TD>
                <TD>Transfer</TD>
                <TD numeric={true}><MoneyText value={usd('-400.00')} align="right" /></TD>
              </TR>
              <TR>
                <TD>Refund — kitchen scale</TD>
                <TD>Household</TD>
                <TD numeric={true}><MoneyText value={usd('29.99')} tone="positive" align="right" /></TD>
              </TR>
            </TBody>
          </Table>
        </Section>

        <Section title="States" meta="cause + fix · calm">
          <div className="ds-stack">
            <EmptyState
              title="No transactions yet"
              guidance="Add your bank's export (CSV) or record your first transaction to start the ledger."
              action={<Button variant="primary" size="sm">Import CSV</Button>}
            />
            <ErrorNote
              title="We couldn't match 3 rows from your import"
              detail="Category names didn't match your category list. Review the marked rows and assign categories."
            />
            <div className="ds-row">
              <Skeleton width={180} /> <Skeleton width={90} /> <Skeleton width={140} />
            </div>
          </div>
        </Section>

        <Section title="Surfaces & structure" meta="flat regions + hairlines, not cards">
          <div className="ds-surfaces">
            <div className="ds-surface ds-surface--page">page</div>
            <div className="ds-surface ds-surface--primary">surface</div>
            <div className="ds-surface ds-surface--inset">surface-inset</div>
            <div className="ds-surface ds-surface--raised">surface-raised (transient only)</div>
          </div>
        </Section>
      </div>
    </>
  );
}
