// @vitest-environment jsdom
/**
 * Design round 3 primitives (Popover, DropdownMenu, Select, Tooltip, Drawer):
 * each is named, opens and closes from the keyboard, and returns focus to
 * the control that opened it. Axe checks of the open surfaces run in the
 * browser (e2e/primitives.spec.ts), where layout and colour are real.
 */
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  Button,
  Drawer,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  Select,
  Tooltip,
} from '../../components/ui';

// jsdom has no layout or pointer capture; Radix calls these while opening.
beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
});
afterEach(cleanup);

describe('Popover', () => {
  it('is a named dialog anchored to its trigger; Escape closes it and focus returns', async () => {
    const user = userEvent.setup();
    render(
      <Popover>
        <PopoverTrigger asChild>
          <Button>Filters</Button>
        </PopoverTrigger>
        <PopoverContent label="Filter transactions">
          <Button>Apply</Button>
          <PopoverClose asChild>
            <Button>Close</Button>
          </PopoverClose>
        </PopoverContent>
      </Popover>,
    );
    const trigger = screen.getByRole('button', { name: 'Filters' });
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    await user.click(trigger);
    const panel = screen.getByRole('dialog', { name: 'Filter transactions' });
    expect(panel.classList.contains('meridian-popover')).toBe(true);
    expect(trigger.getAttribute('aria-controls')).toBe(panel.id);
    expect(document.activeElement).toBe(within(panel).getByRole('button', { name: 'Apply' }));

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('can be named by a heading inside it', async () => {
    const user = userEvent.setup();
    render(
      <Popover>
        <PopoverTrigger asChild>
          <Button>Help</Button>
        </PopoverTrigger>
        <PopoverContent labelledBy="help-title">
          <h2 id="help-title">About left to spend</h2>
        </PopoverContent>
      </Popover>,
    );
    await user.click(screen.getByRole('button', { name: 'Help' }));
    expect(screen.getByRole('dialog', { name: 'About left to spend' })).toBeDefined();
  });
});

describe('DropdownMenu', () => {
  function Menu({ onExport, onDelete }: { onExport: () => void; onDelete: () => void }) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>More</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={onExport}>Export CSV</DropdownMenuItem>
          <DropdownMenuItem disabled>Shortcuts</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem tone="destructive" onSelect={onDelete}>Delete all</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  it('opens from the keyboard on the first item, moves with arrows, and selects with Enter', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    render(<Menu onExport={() => calls.push('export')} onDelete={() => calls.push('delete')} />);
    const trigger = screen.getByRole('button', { name: 'More' });
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    trigger.focus();
    await user.keyboard('{Enter}');

    // Radix names the menu by its trigger.
    const menu = screen.getByRole('menu', { name: 'More' });
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual(['Export CSV', 'Shortcuts', 'Delete all']);
    expect(items[1]!.getAttribute('aria-disabled')).toBe('true');
    expect(items[2]!.classList.contains('meridian-menu__item--destructive')).toBe(true);
    expect(within(menu).getByRole('separator')).toBeDefined();
    expect(document.activeElement).toBe(items[0]);

    // The disabled item is skipped.
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[2]);
    await user.keyboard('{Enter}');
    expect(calls).toEqual(['delete']);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on Escape without selecting, and focus returns to the trigger', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    render(<Menu onExport={() => calls.push('export')} onDelete={() => calls.push('delete')} />);
    const trigger = screen.getByRole('button', { name: 'More' });
    trigger.focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(calls).toEqual([]);
    expect(document.activeElement).toBe(trigger);
  });
});

describe('Select', () => {
  function Harness() {
    const [value, setValue] = useState('monthly');
    return (
      <>
        <Select
          id="cadence"
          label="Repeats"
          helper="How often this bill comes round."
          value={value}
          onValueChange={setValue}
          options={[
            { value: 'weekly', label: 'Every week' },
            { value: 'monthly', label: 'Every month' },
            { value: 'yearly', label: 'Every year', disabled: true },
          ]}
        />
        <output data-testid="value">{value}</output>
      </>
    );
  }

  it('is a labelled combobox with its helper text, showing the chosen option', () => {
    render(<Harness />);
    const trigger = screen.getByRole('combobox', { name: 'Repeats' });
    expect(trigger.id).toBe('cadence');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-describedby')).toBe('cadence-helper');
    expect(document.getElementById('cadence-helper')?.textContent).toBe('How often this bill comes round.');
    expect(trigger.textContent).toContain('Every month');
  });

  it('opens from the keyboard on the selected option and picks with Enter', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const trigger = screen.getByRole('combobox', { name: 'Repeats' });
    trigger.focus();
    await user.keyboard('{Enter}');

    const list = screen.getByRole('listbox');
    const options = within(list).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Every week', 'Every month', 'Every year']);
    expect(options[1]!.getAttribute('aria-selected')).toBe('true');
    expect(options[2]!.getAttribute('aria-disabled')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(options[1]));

    await user.keyboard('{ArrowUp}');
    // Radix moves focus on the next tick.
    await waitFor(() => expect(document.activeElement).toBe(options[0]));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(screen.getByTestId('value').textContent).toBe('weekly');
    expect(trigger.textContent).toContain('Every week');
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on Escape and keeps the value', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const trigger = screen.getByRole('combobox', { name: 'Repeats' });
    trigger.focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{ArrowUp}');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(screen.getByTestId('value').textContent).toBe('monthly');
    expect(document.activeElement).toBe(trigger);
  });

  it('shows the placeholder until something is chosen', () => {
    render(<Select label="Account" placeholder="Choose an account" options={[{ value: 'a', label: 'Checking' }]} />);
    const trigger = screen.getByRole('combobox', { name: 'Account' });
    expect(trigger.textContent).toContain('Choose an account');
    expect(trigger.hasAttribute('data-placeholder')).toBe(true);
    expect(trigger.getAttribute('aria-describedby')).toBeNull();
  });
});

describe('Tooltip', () => {
  it('shows on keyboard focus, describes the trigger, and Escape hides it', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Button>Before</Button>
        <Tooltip content="Add a transaction">
          <Button aria-label="Add">+</Button>
        </Tooltip>
      </>,
    );
    const trigger = screen.getByRole('button', { name: 'Add' });
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(trigger);

    const tip = await screen.findByRole('tooltip');
    expect(tip.textContent).toBe('Add a transaction');
    expect(trigger.getAttribute('aria-describedby')).toBe(tip.id);
    // The tooltip adds a description; the button keeps its own name.
    expect(screen.getByRole('button', { name: 'Add' })).toBe(trigger);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });
});

describe('Drawer', () => {
  function Harness({ description }: { description?: string }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Add</Button>
        <Drawer open={open} onOpenChange={setOpen} title="Add a transaction" description={description}>
          <Button>Scan a receipt</Button>
          <Button onClick={() => setOpen(false)}>Done</Button>
        </Drawer>
      </>
    );
  }

  it('is a modal dialog named by its title; Escape closes it and focus returns to the opener', async () => {
    const user = userEvent.setup();
    render(<Harness description="Type it in or scan a receipt." />);
    const opener = screen.getByRole('button', { name: 'Add' });
    await user.click(opener);

    const sheet = screen.getByRole('dialog', { name: 'Add a transaction' });
    expect(sheet.classList.contains('meridian-drawer')).toBe(true);
    const describedBy = sheet.getAttribute('aria-describedby');
    expect(describedBy === null ? null : document.getElementById(describedBy)?.textContent).toBe('Type it in or scan a receipt.');
    await waitFor(() => expect(sheet.contains(document.activeElement)).toBe(true));

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it('closes from a control inside it, and has no dangling description', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Add' });
    await user.click(opener);
    const sheet = screen.getByRole('dialog', { name: 'Add a transaction' });
    expect(sheet.getAttribute('aria-describedby')).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
  });
});
