// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { AppShell, PageHeader } from '../../app/shell/AppShell';
import { Button } from '../../components/ui/Button';
import { TextField, Checkbox } from '../../components/ui/Field';
import { MoneyText, DeltaText, PercentageText } from '../../components/ui/MoneyText';
import { Badge } from '../../components/ui/Badge';
import { EmptyState, ErrorNote } from '../../components/ui/States';
import { Money } from '../../domain/money/money';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

afterEach(() => {
  cleanup();
});

function renderShell(ui: React.ReactNode): ReturnType<typeof render> {
  return render(<MemoryRouter initialEntries={['/']}>{ui}</MemoryRouter>);
}

// AppShell renders one desktop sidebar nav AND one mobile tabbar nav (CSS
// chooses which is visible). Test helpers below scope queries to desktop.
function desktopNav(name: string | RegExp): HTMLElement {
  const navs = screen.getAllByRole('navigation', { name });
  return navs[0]!;
}

describe('AppShell — navigation & landmarks', () => {
  it('renders primary navigation with stable deep links', () => {
    renderShell(
      <AppShell>
        <p>content</p>
      </AppShell>,
    );
    const nav = desktopNav(/primary navigation/i);
    expect(nav).toBeDefined();
    for (const label of ['Overview', 'Transactions', 'Budget', 'Goals', 'Plan']) {
      const link = Array.from(nav.querySelectorAll('a')).find((a) => new RegExp(label, 'i').test(a.textContent ?? ''));
      expect(link?.getAttribute('href')).toBeTruthy();
    }
  });

  it('marks only the active destination with aria-current="page"', () => {
    render(
      <MemoryRouter initialEntries={['/budget']}>
        <AppShell>
          <p>content</p>
        </AppShell>
      </MemoryRouter>,
    );
    const current = Array.from(document.querySelectorAll('a[aria-current]'));
    // One desktop link and one mobile tab-bar link, both to /budget.
    expect(current.map((a) => a.getAttribute('href'))).toEqual(['/budget', '/budget']);
    expect(current.every((a) => a.getAttribute('aria-current') === 'page')).toBe(true);

    for (const label of ['Overview', 'Transactions', 'Goals', 'Reports', 'Settings']) {
      for (const link of screen.getAllByRole('link', { name: label })) {
        expect(link.hasAttribute('aria-current')).toBe(false);
      }
    }
  });

  it('marks a secondary destination current without marking Overview', () => {
    render(
      <MemoryRouter initialEntries={['/reports']}>
        <AppShell>
          <p>content</p>
        </AppShell>
      </MemoryRouter>,
    );
    const current = Array.from(document.querySelectorAll('a[aria-current="page"]'));
    expect(current.map((a) => a.getAttribute('href'))).toEqual(['/reports']);
  });

  it('has a skip link and a labeled main content region', () => {
    renderShell(
      <AppShell>
        <p>content</p>
      </AppShell>,
    );
    expect(screen.getAllByRole('link', { name: /skip to content/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('main').length).toBeGreaterThan(0);
  });

  it('telemetry rail renders labeled readings', () => {
    renderShell(
      <AppShell>
        <p>content</p>
      </AppShell>,
    );
    expect(screen.getAllByTestId('telemetry-rail').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Net worth').length).toBeGreaterThan(0);
  });

  it('collapse control toggles accessible state', async () => {
    const user = userEvent.setup();
    renderShell(
      <AppShell>
        <p>content</p>
      </AppShell>,
    );
    const toggle = screen.getAllByRole('button', { name: /collapse navigation/i })[0]!;
    await user.click(toggle);
    expect(screen.getAllByRole('button', { name: /expand navigation/i }).length).toBeGreaterThan(0);
  });
});

describe('Financial presentation primitives', () => {
  it('MoneyText renders exact decimal, sign, and muted zero', () => {
    render(
      <div>
        <MoneyText value={usd('1042.50')} testId="a" />
        <MoneyText value={usd('-42.18')} testId="b" />
        <MoneyText value={usd('0.00')} mutedZero testId="c" />
        <MoneyText value={usd('12.00')} sign="signed" testId="d" />
      </div>,
    );
    expect(screen.getByTestId('a').textContent).toBe('$1,042.50');
    expect(screen.getByTestId('b').textContent).toBe('−$42.18');
    expect(screen.getByTestId('c').textContent).toBe('$0.00');
    expect(screen.getByTestId('d').textContent).toBe('+$12.00');
  });

  it('DeltaText pairs direction glyph with value (never color alone)', () => {
    render(<DeltaText value={usd('-50.00')} />);
    expect(screen.getByText('↓', { exact: false })).toBeDefined();
    expect(screen.getByText(/50\.00/)).toBeDefined();
  });

  it('PercentageText formats basis points exactly', () => {
    render(
      <div>
        <PercentageText basisPoints={3333} testId="p1" />
        <PercentageText basisPoints={10412} signed testId="p2" />
      </div>,
    );
    expect(screen.getByTestId('p1').textContent).toBe('33.33%');
    expect(screen.getByTestId('p2').textContent).toBe('+104.12%');
  });
});

describe('Form primitives — labels & errors', () => {
  it('associates a visible label with its input', () => {
    render(<TextField label="Payee" />);
    const input = screen.getByLabelText('Payee');
    expect(input).toBeDefined();
  });

  it('invalid state wires aria-invalid and error via aria-describedby', () => {
    render(<TextField label="Amount" validation="invalid" error="Enter a valid amount." />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const described = input.getAttribute('aria-describedby') ?? '';
    const errorEl = document.getElementById(described);
    expect(errorEl?.textContent).toContain('Enter a valid amount.');
  });

  it('checkbox label is a real click target', async () => {
    const user = userEvent.setup();
    render(<Checkbox label="Mark as cleared" />);
    const box = screen.getByRole('checkbox', { name: /mark as cleared/i }) as HTMLInputElement;
    await user.click(screen.getByText('Mark as cleared'));
    expect(box.checked).toBe(true);
  });
});

describe('Chrome primitives', () => {
  it('Badge carries a glyph for non-neutral tones', () => {
    render(<Badge tone="attention">Needs review</Badge>);
    const badge = screen.getByText('Needs review').closest('span');
    expect(badge?.textContent).toContain('!');
  });

  it('EmptyState shows guidance; ErrorNote has role=alert', () => {
    render(
      <div>
        <EmptyState title="No transactions yet" guidance="Import a CSV to begin." />
        <ErrorNote title="3 rows unmatched" detail="Assign categories." />
      </div>,
    );
    expect(screen.getByText('No transactions yet')).toBeDefined();
    expect(screen.getByRole('alert')).toBeDefined();
  });
});

describe('Button variants & keyboard', () => {
  it('renders variants and fires on keyboard activation', async () => {
    const user = userEvent.setup();
    let clicked = 0;
    render(<Button variant="primary">Save</Button>);
    const btn = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    btn.addEventListener('click', () => {
      clicked += 1;
    });
    btn.focus();
    await user.keyboard('{Enter}');
    expect(clicked).toBe(1);
    expect(btn.className).toContain('meridian-btn--primary');
  });
});

describe('PageHeader', () => {
  it('renders a level-1 heading once per page', () => {
    renderShell(
      <AppShell>
        <PageHeader title="Overview" context="sample" />
      </AppShell>,
    );
    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings.length).toBe(1);
    expect(headings[0]!.textContent).toBe('Overview');
  });
});
