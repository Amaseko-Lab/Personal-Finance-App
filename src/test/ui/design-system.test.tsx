// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { AppShell, PageHeader } from '../../app/shell/AppShell';
import { Button } from '../../components/ui/Button';
import { TextField, Checkbox } from '../../components/ui/Field';
import { MoneyText, DeltaText, PercentageText } from '../../components/ui/MoneyText';
import { Badge } from '../../components/ui/Badge';
import { EmptyState, ErrorNote } from '../../components/ui/States';
import { ToastProvider, handOffToast, useToast, type ToastOptions } from '../../components/ui/Toast';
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

  it('has a skip link and a labeled main content region', () => {
    renderShell(
      <AppShell>
        <p>content</p>
      </AppShell>,
    );
    expect(screen.getAllByRole('link', { name: /skip to content/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('main').length).toBeGreaterThan(0);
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

  it('MoneyText spending tone uses the spending colour, not the negative or positive one', () => {
    render(<MoneyText value={usd('-42.18')} tone="spending" testId="s" />);
    const el = screen.getByTestId('s');
    expect(el.style.color).toBe('var(--c-spending)');
    expect(el.textContent).toBe('−$42.18');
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

  it('checkbox hint is linked with aria-describedby', () => {
    render(<Checkbox label="Share crash reports" hint="Nothing from your ledger is included." aria-describedby="extra" />);
    const box = screen.getByRole('checkbox', { name: 'Share crash reports' });
    const ids = (box.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids).toContain('extra');
    const hintId = ids.find((id) => id !== 'extra');
    expect(document.getElementById(hintId ?? '')?.textContent).toBe('Nothing from your ledger is included.');
    expect(box.getAttribute('aria-describedby')).not.toBeNull();
  });

  it('checkbox without a hint has no aria-describedby', () => {
    render(<Checkbox label="Plain" />);
    expect(screen.getByRole('checkbox', { name: 'Plain' }).hasAttribute('aria-describedby')).toBe(false);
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

describe('Toast', () => {
  /** A trigger that shows a toast through the provider, like a screen does. */
  function Trigger({ options }: { readonly options: () => ToastOptions }): React.ReactElement {
    const toast = useToast();
    return <Button onClick={() => toast.show(options())}>Do it</Button>;
  }

  const liveRegion = (): HTMLElement => document.querySelector<HTMLElement>('[aria-live="polite"]')!;

  it('announces in an always-present polite region, never takes focus, and runs its action once', async () => {
    const user = userEvent.setup();
    const closes: string[] = [];
    let undone = 0;
    render(
      <ToastProvider>
        <Trigger options={() => ({ message: 'Deleted 5 records', action: { label: 'Undo', onAction: () => { undone += 1; } }, onClose: (r) => closes.push(r) })} />
      </ToastProvider>,
    );
    expect(liveRegion().textContent).toBe('');
    const trigger = screen.getByRole('button', { name: 'Do it' });
    await user.click(trigger);
    expect(liveRegion().textContent).toBe('Deleted 5 records');
    expect(document.activeElement).toBe(trigger);

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(undone).toBe(1);
    expect(closes).toEqual(['action']);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(liveRegion().textContent).toBe('');
  });

  it('times out, pauses while hovered, and tells the replaced toast why it left', async () => {
    const user = userEvent.setup();
    const closes: string[] = [];
    let n = 0;
    render(
      <ToastProvider>
        <Trigger options={() => { n += 1; const label = `Toast ${n}`; return { message: label, duration: 60, onClose: (r) => closes.push(`${label}:${r}`) }; }} />
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Do it' }));
    await user.click(screen.getByRole('button', { name: 'Do it' }));
    expect(closes).toEqual(['Toast 1:replaced']);

    const host = document.querySelector<HTMLElement>('.meridian-toast-host')!;
    fireEvent.mouseEnter(host);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(liveRegion().textContent).toBe('Toast 2');
    fireEvent.mouseLeave(host);
    await waitFor(() => expect(closes).toEqual(['Toast 1:replaced', 'Toast 2:timeout']));
    expect(liveRegion().textContent).toBe('');
  });

  it('a handed-off toast shows once on the next page, and its action can toast there', async () => {
    const user = userEvent.setup();
    handOffToast((api) => ({ message: 'Saved · Lunch', action: { label: 'Undo', onAction: () => api.show({ message: 'Removed' }) } }));
    const first = render(<ToastProvider><p>Activity</p></ToastProvider>);
    expect(liveRegion().textContent).toBe('Saved · Lunch');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(liveRegion().textContent).toBe('Removed');
    first.unmount();
    // Spent: the page after that starts empty.
    render(<ToastProvider><p>Next</p></ToastProvider>);
    expect(liveRegion().textContent).toBe('');
  });

  it('Dismiss closes it as dismissed', async () => {
    const user = userEvent.setup();
    const closes: string[] = [];
    render(
      <ToastProvider>
        <Trigger options={() => ({ message: 'Saved', onClose: (r) => closes.push(r) })} />
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Do it' }));
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(closes).toEqual(['dismissed']);
  });
});
