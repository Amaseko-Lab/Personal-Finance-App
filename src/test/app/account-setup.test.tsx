// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { AccountSetup } from '../../app/transactions/AccountSetup';
import { TWO_DECIMAL_CURRENCIES } from '../../domain/money/currency';
import { createMemoryStore, type Store } from '../../store';

let store: Store | undefined;

afterEach(async () => {
  cleanup();
  await store?.close();
  store = undefined;
});

async function setup(path = '/transactions?setup=account') {
  store = await createMemoryStore();
  const onCreated = vi.fn(async () => undefined);
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={[path]}><AccountSetup store={store} onCreated={onCreated} /></MemoryRouter>);
  return { onCreated, user };
}

describe('AccountSetup', () => {
  it('welcomes a fresh profile with local storage and two clear choices', async () => {
    await setup('/transactions');
    expect(screen.getByRole('heading', { name: 'Welcome to Meridian' })).toBeTruthy();
    expect(screen.getByText(/Everything you enter stays on this device/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Set up an account' }).getAttribute('href')).toBe('/transactions?setup=account');
    expect(screen.getByRole('link', { name: 'Import a statement' }).getAttribute('href')).toBe('/transactions?setup=import');
    expect(screen.queryByLabelText('Account name')).toBeNull();
    expect(screen.queryByText(/sample data/i)).toBeNull();
  });

  it('explains the account prerequisite on the import path and creates no transactions', async () => {
    const { user, onCreated } = await setup('/transactions?setup=import');
    expect(screen.getByText(/First, name the account/)).toBeTruthy();
    await user.type(screen.getByLabelText('Account name'), 'Bank');
    await user.click(screen.getByRole('button', { name: 'Create account and import' }));
    expect(onCreated).toHaveBeenCalledOnce();
    expect(await store!.transactions.list()).toEqual([]);
  });
  it('offers only the supported two-decimal currencies in a labeled select', async () => {
    await setup();

    const currency = screen.getByRole('combobox', { name: 'Currency' }) as HTMLSelectElement;
    expect(Array.from(currency.options, (option) => option.value)).toEqual(TWO_DECIMAL_CURRENCIES);
    expect(currency.value).toBe('USD');
    expect(screen.queryByRole('textbox', { name: 'Currency' })).toBeNull();
    expect(screen.getByText('This choice applies to all accounts.')).toBeTruthy();
    expect(currency.getAttribute('aria-describedby')).toContain('helper');
    for (const unsupported of ['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'BHD', 'KWD', 'OMR', 'JOD', 'TND', 'HUF', 'IDR']) {
      expect(Array.from(currency.options, (option) => option.value)).not.toContain(unsupported);
    }
  });

  it('keeps the select in keyboard tab order and saves a listed currency', async () => {
    const { onCreated, user } = await setup();

    await user.tab();
    await user.tab();
    await user.tab();
    const currency = screen.getByRole('combobox', { name: 'Currency' }) as HTMLSelectElement;
    expect(document.activeElement).toBe(currency);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Create account' }));
    await user.selectOptions(currency, 'EUR');
    await user.type(screen.getByRole('textbox', { name: 'Account name' }), 'Everyday account');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await expect(store!.accounts.list()).resolves.toMatchObject([
      expect.objectContaining({ name: 'Everyday account', currency: 'EUR' }),
    ]);
    expect(onCreated).toHaveBeenCalledOnce();
  });
});
