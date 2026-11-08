// @vitest-environment jsdom
/**
 * Stage 11 data-management panel — component tests.
 *
 * Renders the panel directly with a real (in-memory) Store and an injected
 * download/clock so no real download or browser storage is touched. Throwing or
 * controllable behaviour is injected by wrapping the real Store in a small
 * proxy that overrides one method — never a hand-built fake Store.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataManagementPanel } from '../../app/settings/DataManagementPanel';
import {
  RESTORE_CONFIRMATION_WORD,
} from '../../app/settings/useDataManagement';
import { createMemoryStore, type BackupData, type StorageStatus, type Store } from '../../store';
import type { DownloadAction } from '../../app/settings/download';

let openStores: Store[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await Promise.all(openStores.map((s) => s.close().catch(() => undefined)));
  openStores = [];
});

const NOW = (): Date => new Date('2026-09-20T05:34:03Z');
const FILENAME = 'meridian-backup-2026-09-20.json';

function panelOptions(download: DownloadAction = vi.fn()) {
  return { download, now: NOW };
}

function renderPanel(store: Store, download: DownloadAction = vi.fn()): DownloadAction {
  render(<DataManagementPanel store={store} options={panelOptions(download)} />);
  return download;
}

async function newStore(seed?: (store: Store) => Promise<void>): Promise<Store> {
  const store = await createMemoryStore();
  openStores.push(store);
  if (seed !== undefined) await seed(store);
  return store;
}

/** A valid format 2 payload whose goals/goalContributions can be dropped. */
function v2Backup(): Record<string, unknown> {
  return {
    formatVersion: 2,
    schemaVersion: 1,
    currency: 'USD',
    created: '2026-09-20T05:34:03Z',
    accounts: [{ id: 'a1', name: 'Checking', type: 'checking', currency: 'USD' }],
    transactions: [
      {
        id: 't1',
        accountId: 'a1',
        date: '2026-01-01',
        amount: { minorUnits: '-100', currency: 'USD' },
        status: 'cleared',
        kind: 'expense',
        categoryId: 'food',
      },
    ],
    budgetAssignments: [
      {
        categoryId: 'food',
        month: '2026-01',
        assigned: { minorUnits: '100', currency: 'USD' },
        rollover: 'none',
      },
    ],
    goals: [],
    goalContributions: [],
    importBatches: [],
    importRows: [],
    categories: [{ id: 'food', name: 'Food', archived: false }],
    categorizationRules: [
      { id: 'r1', payeePattern: 'cafe', categoryId: 'food', enabled: true, order: 0 },
    ],
    categorizationProvenance: [],
  };
}

/** A minimal legacy format 1 payload (no optional collections at all). */
function v1Backup(): Record<string, unknown> {
  return {
    formatVersion: 1,
    schemaVersion: 1,
    currency: 'USD',
    accounts: [{ id: 'a1', name: 'Checking', type: 'checking', currency: 'USD' }],
    transactions: [],
    budgetAssignments: [],
  };
}

async function uploadBackup(user: ReturnType<typeof userEvent.setup>, text: string): Promise<void> {
  const input = screen.getByLabelText('Choose a backup file');
  const file = new File([text], 'backup.json', { type: 'application/json' });
  await user.upload(input, file);
}

/** The real Store bound to the panel, with one method overridden via a proxy. */
function withOverride<K extends keyof Store>(
  store: Store,
  key: K,
  value: Store[K],
): Store {
  return Object.assign(Object.create(store), { [key]: value });
}

/** Wait for a validated restore summary to appear. */
async function validateBackup(user: ReturnType<typeof userEvent.setup>, json: string): Promise<void> {
  await uploadBackup(user, json);
  await screen.findByText(/entire dataset/);
}

describe('DataManagementPanel — structure', () => {
  it('renders the three sub-blocks with correct labels', async () => {
    const store = await newStore();
    renderPanel(store);
    expect(screen.getByRole('heading', { name: 'Your data' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Backup' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Storage durability' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Integrity' })).toBeDefined();
    expect(screen.getByLabelText('Choose a backup file')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Download backup' })).toBeDefined();
    expect(await screen.findByText('Storage backend')).toBeDefined();
  });

  it('renders every durability row label', async () => {
    const store = await newStore();
    renderPanel(store);
    await screen.findByText('Storage backend');
    for (const label of [
      'Storage backend',
      'Durability',
      'Persistent storage',
      'Usage',
      'Quota',
      'Private-mode signal',
    ]) {
      expect(screen.getByText(label)).toBeDefined();
    }
  });
});

describe('DataManagementPanel — export', () => {
  it('downloads with a deterministic filename and reports it as status', async () => {
    const store = await newStore(async (s) => {
      await s.accounts.create({ id: 'a1', name: 'Checking', type: 'checking', currency: 'USD' });
    });
    const download = vi.fn();
    renderPanel(store, download);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Download backup' }));
    await screen.findByText(new RegExp(FILENAME));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0]![0]).toBe(FILENAME);
    expect(download.mock.calls[0]![1]).toContain('"accounts"');
  });

  it('shows a disabled "Preparing backup…" state while exporting', async () => {
    const store = await newStore();
    const deferred: { resolve: (v: unknown) => void; promise: Promise<unknown> } = {
      resolve: () => undefined,
      promise: Promise.resolve(),
    };
    deferred.promise = new Promise((resolve) => {
      deferred.resolve = resolve;
    });
    vi.spyOn(store.backup, 'export').mockImplementation(
      () => deferred.promise as Promise<BackupData>,
    );
    renderPanel(store);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Download backup' }));
    const busy = await screen.findByRole('button', { name: 'Preparing backup…' });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    deferred.resolve(v2Backup());
    await screen.findByText(/Backup downloaded/);
  });

  it('surfaces an export failure as an alert', async () => {
    const store = await newStore();
    vi.spyOn(store.backup, 'export').mockRejectedValue(new Error('simulated export failure'));
    renderPanel(store);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Download backup' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/simulated export failure/)).toBeDefined();
  });

  it('does not report a backup when the save is cancelled', async () => {
    const store = await newStore();
    renderPanel(store, vi.fn().mockRejectedValue(new Error('The file was not saved.')));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Download backup' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/The file was not saved/)).toBeDefined();
    expect(screen.queryByText(/Backup downloaded/)).toBeNull();
  });
});

describe('DataManagementPanel — restore validation', () => {
  it('rejects malformed JSON without touching data', async () => {
    const store = await newStore();
    renderPanel(store);
    const user = userEvent.setup();
    await uploadBackup(user, '{ this is not json');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/backup JSON is not valid JSON/)).toBeDefined();
    expect(
      within(alert).getByText(/Nothing was changed — your current data is untouched\./),
    ).toBeDefined();
  });

  it('rejects an unsupported format version', async () => {
    const store = await newStore();
    const bad = v2Backup();
    bad.formatVersion = 99;
    renderPanel(store);
    const user = userEvent.setup();
    await uploadBackup(user, JSON.stringify(bad));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/unsupported backup format version 99/)).toBeDefined();
  });

  it('renders the validation summary counts', async () => {
    const store = await newStore();
    renderPanel(store);
    const user = userEvent.setup();
    const payload = v2Backup();
    delete payload.goals;
    delete payload.goalContributions;
    await uploadBackup(user, JSON.stringify(payload));
    await screen.findByText(/entire dataset/);
    const summary = screen.getByText('Source schema version').closest('dl')!;
    expect(summary).not.toBeNull();
    expect(within(summary).getByText('Accounts')).toBeDefined();
    expect(within(summary).getByText('Transactions')).toBeDefined();
    expect(within(summary).getByText('Budget assignments')).toBeDefined();
    expect(within(summary).getByText('Savings goals')).toBeDefined();
    expect(within(summary).getByText('Categories')).toBeDefined();
    expect(within(summary).getByText('Categorization rules')).toBeDefined();
    expect(within(summary).getByText('Category assignment history')).toBeDefined();
    expect(within(summary).getByText('Import batches')).toBeDefined();
    expect(within(summary).getByText('Import rows')).toBeDefined();
    expect(within(summary).getByText('Format version')).toBeDefined();
    expect(within(summary).getByText('Source schema version')).toBeDefined();
    expect(within(summary).getByText('Currency')).toBeDefined();
    expect(within(summary).getByText('Created')).toBeDefined();
  });

  it('names absent collections and says they will be empty', async () => {
    const store = await newStore();
    renderPanel(store);
    const user = userEvent.setup();
    const payload = v2Backup();
    delete payload.goals;
    delete payload.goalContributions;
    await uploadBackup(user, JSON.stringify(payload));
    await screen.findByText(/savings goals/);
    expect(screen.getByText(/goal contributions/)).toBeDefined();
    expect(screen.getByText(/will be empty/)).toBeDefined();
  });

  it('labels a legacy format 1 backup plainly', async () => {
    const store = await newStore();
    renderPanel(store);
    const user = userEvent.setup();
    await uploadBackup(user, JSON.stringify(v1Backup()));
    await screen.findByText(/legacy format 1/);
    expect(screen.getByText(/no categories/)).toBeDefined();
  });

  it('warns that the restore replaces the entire dataset', async () => {
    const store = await newStore();
    renderPanel(store);
    const user = userEvent.setup();
    await validateBackup(user, JSON.stringify(v2Backup()));
    expect(screen.getByText(/entire dataset/)).toBeDefined();
  });
});

describe('DataManagementPanel — restore confirmation', () => {
  it('gates the destructive button on the exact typed word', async () => {
    const store = await newStore();
    renderPanel(store);
    const user = userEvent.setup();
    await validateBackup(user, JSON.stringify(v2Backup()));
    const replaceButton = screen.getByRole('button', { name: 'Replace my data' });
    expect((replaceButton as HTMLButtonElement).disabled).toBe(true);

    const confirm = screen.getByLabelText('Type REPLACE to confirm');
    await user.type(confirm, 'wrong');
    expect(
      (screen.getByRole('button', { name: 'Replace my data' }) as HTMLButtonElement).disabled,
    ).toBe(true);

    await user.clear(confirm);
    await user.type(confirm, `  ${RESTORE_CONFIRMATION_WORD}  `);
    expect(
      (screen.getByRole('button', { name: 'Replace my data' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('runs "Export current data first" without restoring', async () => {
    const store = await newStore();
    const download = vi.fn();
    renderPanel(store, download);
    const user = userEvent.setup();
    await validateBackup(user, JSON.stringify(v2Backup()));
    await user.click(screen.getByRole('button', { name: 'Export current data first' }));
    await screen.findByText(new RegExp(FILENAME));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0]![0]).toBe(FILENAME);
    // Still validated — no restore happened.
    expect(
      (screen.getByRole('button', { name: 'Replace my data' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('cancels the restore flow and clears the validated payload', async () => {
    const store = await newStore();
    renderPanel(store);
    const user = userEvent.setup();
    await validateBackup(user, JSON.stringify(v2Backup()));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/entire dataset/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replace my data' })).toBeNull();
  });
});

describe('DataManagementPanel — restore execution', () => {
  it('replaces the store contents and announces it as status', async () => {
    const target = await newStore(async (s) => {
      await s.accounts.create({ id: 'old', name: 'Target account', type: 'checking', currency: 'USD' });
    });
    const origin = await createMemoryStore();
    openStores.push(origin);
    await origin.accounts.create({ id: 'new', name: 'Origin account', type: 'savings', currency: 'USD' });
    const json = await origin.backup.exportJSON({ created: '2026-09-20T05:34:03Z' });

    renderPanel(target);
    const user = userEvent.setup();
    await validateBackup(user, json);
    await user.type(screen.getByLabelText('Type REPLACE to confirm'), RESTORE_CONFIRMATION_WORD);
    await user.click(screen.getByRole('button', { name: 'Replace my data' }));

    await screen.findByText(/Backup restored\./);
    const accounts = await target.accounts.list();
    expect(accounts.some((a) => a.id === 'new' && a.name === 'Origin account')).toBe(true);
    expect(accounts.some((a) => a.id === 'old')).toBe(false);
  });

  it('rejects a failed restore without changing anything', async () => {
    const store = await newStore(async (s) => {
      await s.accounts.create({ id: 'keep', name: 'Keep me', type: 'checking', currency: 'USD' });
    });
    renderPanel(store);
    const user = userEvent.setup();
    await validateBackup(user, JSON.stringify(v2Backup()));
    vi.spyOn(store.backup, 'restore').mockRejectedValue(new Error('simulated restore failure'));
    await user.type(screen.getByLabelText('Type REPLACE to confirm'), RESTORE_CONFIRMATION_WORD);
    await user.click(screen.getByRole('button', { name: 'Replace my data' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/simulated restore failure/)).toBeDefined();
    expect(
      within(alert).getByText(/Nothing was changed — your current data is untouched\./),
    ).toBeDefined();
    // The live data was not replaced.
    const accounts = await store.accounts.list();
    expect(accounts.some((a) => a.id === 'keep')).toBe(true);
  });
});

describe('DataManagementPanel — durability', () => {
  function statusOf(durability: StorageStatus['durability']): StorageStatus {
    const backend =
      durability === 'durable'
        ? 'opfs-sahpool'
        : durability === 'best_effort'
          ? 'memory'
          : durability === 'unavailable'
            ? 'unavailable'
            : 'opfs-sahpool';
    const persistentGranted =
      durability === 'durable' ? true : durability === 'best_effort' ? false : null;
    return {
      backend,
      durability,
      capability: {
        opfsSupported: backend !== 'unavailable',
        secureContext: true,
        workerSupported: true,
        persistentGranted,
        persistRequestAvailable: true,
        quotaBytes: durability === 'durable' ? 5_000_000 : null,
        usageBytes: durability === 'durable' ? 1234 : null,
      },
      privateModeRisk: durability === 'durable' ? 'unlikely' : 'unknown',
    };
  }

  /** The durability block renders asynchronously; wait for the button first. */
  async function clickRequest(user: ReturnType<typeof userEvent.setup>): Promise<void> {
    const button = await screen.findByRole('button', { name: 'Request durable storage' });
    await user.click(button);
  }

  it('maps each durability classification and reports usage/quota honestly', async () => {
    for (const [durability, label] of [
      ['durable', 'Durable'],
      ['best_effort', 'Best effort — could be evicted'],
      ['unavailable', 'Unavailable'],
      ['unknown', 'Unknown'],
    ] as const) {
      cleanup();
      const store = await newStore();
      renderPanel(withOverride(store, 'status', async () => statusOf(durability)));
      // 'Unknown' also appears as the private-mode signal, so search all.
      expect((await screen.findAllByText(label)).length).toBeGreaterThanOrEqual(1);
    }
  });

  it('stays neutral for unknown/absent facts and formats usage/quota', async () => {
    cleanup();
    const store = await newStore();
    renderPanel(withOverride(store, 'status', async () => statusOf('unknown')));
    // Neutral wording — never danger.
    expect(await screen.findByText(/These details come from your browser/)).toBeDefined();
    expect(screen.getAllByText('Not reported by this browser').length).toBeGreaterThanOrEqual(2);
  });

  it('formats reported usage and quota in human units', async () => {
    cleanup();
    const store = await newStore();
    renderPanel(withOverride(store, 'status', async () => statusOf('durable')));
    expect(await screen.findByText('Durable')).toBeDefined();
    expect(screen.getByText('1.2 KB')).toBeDefined(); // 1234 bytes
  });

  it('requests and reports granted persistent storage', async () => {
    cleanup();
    const store = await newStore();
    const proxy = withOverride(store, 'status', async () => statusOf('best_effort'));
    const withGrant = withOverride(proxy, 'requestPersistentStorage', async () => true);
    renderPanel(withGrant);
    const user = userEvent.setup();
    await clickRequest(user);
    expect(await screen.findByText(/Persistent storage granted\./)).toBeDefined();
  });

  it('requests and reports denied persistent storage', async () => {
    cleanup();
    const store = await newStore();
    const proxy = withOverride(store, 'status', async () => statusOf('best_effort'));
    const withDeny = withOverride(proxy, 'requestPersistentStorage', async () => false);
    renderPanel(withDeny);
    const user = userEvent.setup();
    await clickRequest(user);
    expect(await screen.findByText(/Persistent storage was not granted\./)).toBeDefined();
  });

  it('reports when persistent storage is unavailable', async () => {
    cleanup();
    const store = await newStore();
    renderPanel(withOverride(store, 'status', async () => statusOf('unavailable')));
    const user = userEvent.setup();
    await clickRequest(user);
    expect(await screen.findByText(/could not respond to the persistent-storage request/)).toBeDefined();
  });

  it('reports a failed persistence request as an alert', async () => {
    cleanup();
    const store = await newStore();
    const proxy = withOverride(store, 'status', async () => statusOf('best_effort'));
    const withFail = withOverride(
      proxy,
      'requestPersistentStorage',
      async () => {
        throw new Error('simulated persist failure');
      },
    );
    renderPanel(withFail);
    const user = userEvent.setup();
    await clickRequest(user);
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/durable-storage request failed/)).toBeDefined();
  });

  it('disables the request with an explanation when the browser offers no API', async () => {
    cleanup();
    const store = await newStore();
    const base = statusOf('best_effort');
    const noApi: StorageStatus = {
      ...base,
      capability: { ...base.capability, persistRequestAvailable: false },
    };
    renderPanel(withOverride(store, 'status', async () => noApi));
    const button = await screen.findByRole('button', { name: 'Request durable storage' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/This browser has no way to ask for persistent storage/)).toBeDefined();
  });
});

describe('DataManagementPanel — integrity', () => {
  it('reports a clean check and one with problems and guidance', async () => {
    cleanup();
    const store = await newStore();
    renderPanel(store);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Run integrity check' }));
    expect(await screen.findByText('No storage problems found.')).toBeDefined();

    cleanup();
    const store2 = await newStore();
    renderPanel(withOverride(store2, 'integrity', async () => 'page 1: malloc hard'),
    );
    const user2 = userEvent.setup();
    await user2.click(screen.getByRole('button', { name: 'Run integrity check' }));
    expect(await screen.findByText(/Storage problems found\./)).toBeDefined();
    expect(screen.getByText(/not guaranteed to repair every storage problem/)).toBeDefined();
  });

  it('surfaces a failed integrity check as an alert', async () => {
    cleanup();
    const store = await newStore();
    renderPanel(
      withOverride(store, 'integrity', async () => {
        throw new Error('simulated integrity failure');
      }),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Run integrity check' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/simulated integrity failure/)).toBeDefined();
  });
});

describe('DataManagementPanel — keyboard-complete journey', () => {
  it('export → restore → confirm is fully completable via typeable/clickable controls', async () => {
    const target = await newStore();
    await target.accounts.create({ id: 'old', name: 'Old', type: 'checking', currency: 'USD' });
    const origin = await createMemoryStore();
    openStores.push(origin);
    await origin.accounts.create({ id: 'new', name: 'Fresh', type: 'checking', currency: 'USD' });
    const json = await origin.backup.exportJSON({ created: '2026-09-20T05:34:03Z' });

    const download = vi.fn();
    renderPanel(target, download);
    const user = userEvent.setup();

    // 1. Export via the button.
    await user.click(screen.getByRole('button', { name: 'Download backup' }));
    await screen.findByText(new RegExp(FILENAME));
    expect(download).toHaveBeenCalledTimes(1);

    // 2. Tab to the file input and choose the backup.
    screen.getByLabelText('Choose a backup file').focus();
    await uploadBackup(user, json);
    await screen.findByText(/entire dataset/);

    // 3. Tab through to the confirmation field and type the word, then activate
    //    the destructive button (real <button>, Enter/click both work).
    const confirm = screen.getByLabelText('Type REPLACE to confirm');
    confirm.focus();
    await user.keyboard(RESTORE_CONFIRMATION_WORD);
    const replace = screen.getByRole('button', { name: 'Replace my data' });
    expect((replace as HTMLButtonElement).disabled).toBe(false);
    await user.click(replace);

    await screen.findByText(/Backup restored\./);
    const accounts = await target.accounts.list();
    expect(accounts.some((a) => a.id === 'new')).toBe(true);
    expect(accounts.some((a) => a.id === 'old')).toBe(false);
  });
});

describe('DataManagementPanel — compact width (structural)', () => {
  it('renders the durability table with the reflow classes jsdom can observe', async () => {
    const store = await newStore();
    renderPanel(store);
    const table = (await screen.findByText('Storage backend')).closest('table')!;
    expect(table.querySelector('.dm-durability-label')).not.toBeNull();
    expect(table.querySelector('.dm-durability-value')).not.toBeNull();
  });
});

describe('DataManagementPanel — failure focus', () => {
  it('moves focus to the error summary when a backup file is rejected', async () => {
    const store = await newStore();
    renderPanel(store);
    const user = userEvent.setup();

    await user.upload(
      screen.getByLabelText('Choose a backup file') as HTMLInputElement,
      new File(['not a backup'], 'bad.json', { type: 'application/json' }),
    );

    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(document.activeElement).toBe(alert.parentElement));
  });

  it('moves focus to the error summary when the export download fails', async () => {
    const store = await newStore();
    const failing = vi.fn(() => {
      throw new Error('download blocked');
    });
    renderPanel(store, failing);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Download backup' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('download blocked');
    await waitFor(() => expect(document.activeElement).toBe(alert.parentElement));
  });
});

describe('DataManagementPanel — backup status row', () => {
  const KEY = 'meridian.backup.lastDownloadedAt.v1';
  const statusRow = (): HTMLElement => screen.getByTestId('backup-status');

  beforeEach(() => window.localStorage.removeItem(KEY));
  afterEach(() => window.localStorage.removeItem(KEY));

  it('starts with no backup, records only a successful download, then shows its date', async () => {
    const store = await newStore();
    render(<DataManagementPanel store={store} options={{ download: vi.fn(), now: () => new Date() }} />);
    // Sync is not configured here, so it counts as off and the reminder applies.
    expect(statusRow().textContent).toContain('No backup yet');
    expect(statusRow().textContent).toContain('cannot tell whether the file was kept');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Download backup' }));
    await screen.findByText(/meridian-backup-/);
    expect(window.localStorage.getItem(KEY)).not.toBeNull();
    expect(statusRow().textContent).toContain('Last backup:');
    expect(statusRow().textContent).toContain('2026');
  });

  it('does not record a failed export or a restore', async () => {
    const store = await newStore();
    vi.spyOn(store.backup, 'export').mockRejectedValueOnce(new Error('simulated export failure'));
    renderPanel(store);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Download backup' }));
    await screen.findByRole('alert');
    expect(window.localStorage.getItem(KEY)).toBeNull();

    const origin = await createMemoryStore();
    openStores.push(origin);
    await origin.accounts.create({ id: 'new', name: 'Origin', type: 'savings', currency: 'USD' });
    await validateBackup(user, await origin.backup.exportJSON({ created: '2026-09-20T05:34:03Z' }));
    await user.type(screen.getByLabelText('Type REPLACE to confirm'), RESTORE_CONFIRMATION_WORD);
    await user.click(screen.getByRole('button', { name: 'Replace my data' }));
    await screen.findByText(/Backup restored\./);
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it('still works when localStorage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const store = await newStore();
    renderPanel(store);
    expect(statusRow().textContent).toContain('No backup yet');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Download backup' }));
    await screen.findByText(new RegExp(FILENAME));
  });
});
