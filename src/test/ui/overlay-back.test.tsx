// @vitest-environment jsdom
// Design audit A01: Android Back closes the topmost overlay, then guards a draft, else is left to
// the native shell. The overlays are Dialog and Drawer; nothing is pushed to `history`.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState, type ReactElement } from 'react';
import { cleanup, render, screen, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog } from '../../components/ui/Dialog';
import { Drawer } from '../../components/ui/Drawer';
import { handleBack, registerBackGuard, registerOverlay } from '../../components/ui/overlayBack';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function back(): boolean {
  let handled = false;
  act(() => { handled = handleBack(); });
  return handled;
}

function DialogHarness({ dismissible = true }: { readonly dismissible?: boolean }): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <main>
      <button onClick={() => setOpen(true)}>Open</button>
      <Dialog open={open} label="Scan" onDismiss={() => setOpen(false)} dismissible={dismissible}>
        <button>Inside</button>
      </Dialog>
    </main>
  );
}

function DrawerHarness(): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <main>
      <button onClick={() => setOpen(true)}>Open sheet</button>
      <Drawer open={open} onOpenChange={setOpen} title="Sheet"><button>Inside sheet</button></Drawer>
    </main>
  );
}

describe('handleBack', () => {
  it('is false with nothing open, so the shell goes back or exits', () => {
    expect(handleBack()).toBe(false);
  });

  it('closes the topmost overlay first, then the one under it, one press each', () => {
    const closed: string[] = [];
    const offA = registerOverlay(() => closed.push('a'));
    const offB = registerOverlay(() => closed.push('b'));
    expect(back()).toBe(true);
    offB();
    expect(back()).toBe(true);
    offA();
    expect(closed).toEqual(['b', 'a']);
    expect(back()).toBe(false);
  });

  it('lets a guard act only when no overlay is open', () => {
    const calls: string[] = [];
    const offGuard = registerBackGuard(() => { calls.push('guard'); return true; });
    const offOverlay = registerOverlay(() => calls.push('overlay'));
    back();
    offOverlay();
    back();
    offGuard();
    expect(calls).toEqual(['overlay', 'guard']);
  });

  it('passes on to an older guard, and on to the shell, when a guard declines', () => {
    const offOld = registerBackGuard(() => true);
    const offNew = registerBackGuard(() => false);
    expect(handleBack()).toBe(true);
    offOld();
    expect(handleBack()).toBe(false);
    offNew();
  });
});

describe('Dialog and Drawer on Back', () => {
  it('Back closes an open Dialog; a second Back is left to the shell', async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('button', { name: 'Inside' })).toBeDefined();
    expect(back()).toBe(true);
    expect(screen.queryByRole('button', { name: 'Inside' })).toBeNull();
    expect(handleBack()).toBe(false);
  });

  it('Back is swallowed, not acted on, while the Dialog may not be dismissed', async () => {
    const user = userEvent.setup();
    render(<DialogHarness dismissible={false} />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(back()).toBe(true);
    expect(screen.getByRole('button', { name: 'Inside' })).toBeDefined();
  });

  it('Escape closes the Dialog and leaves nothing registered and nothing in history', async () => {
    const user = userEvent.setup();
    const depth = window.history.length;
    render(<DialogHarness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(window.history.length).toBe(depth);
    fireEvent.keyDown(screen.getByRole('dialog', { hidden: true }), { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Inside' })).toBeNull();
    expect(window.history.length).toBe(depth);
    expect(handleBack()).toBe(false);
  });

  it('Back closes an open Drawer, and once only', async () => {
    const user = userEvent.setup();
    render(<DrawerHarness />);
    await user.click(screen.getByRole('button', { name: 'Open sheet' }));
    expect(await screen.findByRole('button', { name: 'Inside sheet' })).toBeDefined();
    expect(back()).toBe(true);
    expect(handleBack()).toBe(false);
  });

  it('is exposed to the Android shell as window.__meridianHandleBack', () => {
    expect(window.__meridianHandleBack).toBe(handleBack);
  });
});
