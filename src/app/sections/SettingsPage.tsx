import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router';
import { Archive, ArchiveRestore, ChevronLeft, ChevronRight, EllipsisVertical, Pencil, Plus, X } from 'lucide-react';
import { PageHeader } from '../shell/AppShell';
import { useIsPhone } from '../shell/useIsPhone';
import {
  Button, SelectField, TextField, Badge, CategoryChip, Callout, ErrorNote, Table, THead, TBody, TR, TH, TD,
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, IconButton, useFocusFirstFieldOnMount, useReturnFocus, useToast,
} from '../../components/ui';
import { createAccount, type Account, type AccountType, restoreAccount } from '../../domain/ledger/account';
import { createCategory, archiveCategory, type Category } from '../../domain/categorization/category';
import { createCategorizationRule, previewRuleImpact, type CategorizationRule } from '../../domain/categorization/rule';
import type { Store } from '../../store';
import { useStore } from '../store/StoreProvider';
import { applyCategorizationRules } from '../transactions/categorization-commands';
import { AiProvidersPanel } from '../settings/AiProvidersPanel';
import { PriceSourcePanel } from '../settings/PriceSourcePanel';
import { DataManagementPanel } from '../settings/DataManagementPanel';
import { DeleteEverythingSection } from '../settings/DeleteEverythingSection';
import { ImportHistoryPanel } from '../settings/ImportHistoryPanel';
import { AppearancePanel } from '../theme/AppearancePanel';
import { SyncPanel } from '../sync/SyncPanel';
import { useSync } from '../sync/SyncProvider';
import { syncStatusText } from '../sync/format';
import { StatusText } from '../settings/StatusText';
import { backupStatus, readLastDownloadedAt } from '../settings/backup-status';
import { useDataRevision } from '../store/data-revision';
import { ACCOUNT_TYPE_OPTIONS, accountTypeLabel } from '../format/account-types';
import { formatDate } from '../format/dates';
import { PhoneSecurity, PhoneSettingsIndex } from './SettingsPhone';
import './SettingsPage.css';

const SETTINGS_SECTIONS = [
  { id: 'accounts', label: 'Accounts', summary: 'Add, rename and archive accounts' },
  { id: 'categories', label: 'Categories', summary: 'The categories you sort spending into' },
  { id: 'rules', label: 'Rules', summary: 'Sort payees into categories automatically' },
  { id: 'data', label: 'Data', summary: 'Backups, restore, import history, storage and deleting everything' },
  { id: 'sync', label: 'Sync', summary: 'Keep your devices in step through Google Drive' },
  { id: 'ai-providers', label: 'AI providers', summary: 'Keys and models for receipts and the assistant, and the price source' },
  { id: 'appearance', label: 'Appearance', summary: 'Theme, accent colour and text size' },
  { id: 'security', label: 'Security', summary: 'App lock and hiding balances when Home opens' },
] as const;
type SettingsSection = typeof SETTINGS_SECTIONS[number];
type SettingsSectionId = SettingsSection['id'];

/** The Plus button's name, for the sections whose form opens from it on a phone. */
const ADD_LABEL: Readonly<Partial<Record<SettingsSectionId, string>>> = { accounts: 'Add account', categories: 'Add category', rules: 'Add rule' };

/** The element id a URL hash names; a malformed escape such as `#%E0` falls back to the raw text. */
function hashId(hash: string): string {
  const raw = hash.replace(/^#/, '');
  try { return decodeURIComponent(raw); } catch { return raw; }
}

/** The section an old `/settings#…` link points at: `#rules`, or an id inside it such as `#sync-title`. */
function sectionForHash(hash: string): SettingsSectionId | null {
  const id = hashId(hash);
  return SETTINGS_SECTIONS.find((section) => id === section.id || id.startsWith(`${section.id}-`))?.id ?? null;
}

function newId(prefix: string): string {
  return `${prefix}-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now()}`;
}

/** `/settings` lists the sections; `/settings/:section` opens one, with a way back. */
export function SettingsPage(): ReactElement {
  const { section: sectionId } = useParams();
  const { hash } = useLocation();
  if (sectionId === undefined) {
    const linked = sectionForHash(hash);
    return linked === null ? <SettingsIndex /> : <Navigate to={`/settings/${linked}`} replace={true} />;
  }
  const section = SETTINGS_SECTIONS.find((candidate) => candidate.id === sectionId);
  return section === undefined ? <Navigate to="/settings" replace={true} /> : <SettingsSectionPage section={section} />;
}

/** Live status for the Sync and Data entries; null keeps the fixed summary. */
function useLiveSummaries(): Readonly<Partial<Record<SettingsSectionId, { text: string; attention: boolean }>>> {
  const { configured, status } = useSync();
  const [lastDownloadedAt] = useState(readLastDownloadedAt);
  return {
    ...(status === null ? {} : { sync: syncStatusText(status) }),
    data: backupStatus(lastDownloadedAt, status?.phase ?? (configured ? null : 'off')),
  };
}

function SettingsIndex(): ReactElement {
  const live = useLiveSummaries();
  const phone = useIsPhone();
  if (phone) {
    const status = (id: 'sync' | 'data'): ReactNode => { const value = live[id]; return value === undefined ? undefined : <StatusText {...value} />; };
    return <>
      <PageHeader title="Settings" back="more" />
      <PhoneSettingsIndex live={{ sync: status('sync'), data: status('data') }} />
    </>;
  }
  return <>
    <PageHeader title="Settings" />
    <nav aria-label="Settings sections">
      <ul className="settings-list">{SETTINGS_SECTIONS.map((section) => {
        const liveSummary = live[section.id];
        const summary = liveSummary !== undefined ? <StatusText {...liveSummary} /> : section.summary;
        return <li key={section.id}>
          <Link to={`/settings/${section.id}`}>
            <span className="settings-list__text">
              <span className="settings-list__label">{section.label}</span>
              {summary !== null && <span className="settings-list__summary">{summary}</span>}
            </span>
            <ChevronRight aria-hidden="true" size={20} />
          </Link>
        </li>;
      })}</ul>
    </nav>
  </>;
}

/** A phone's add/edit form mounts only while open, and takes focus when it does. */
function PhoneForm({ children }: { readonly children: ReactNode }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useFocusFirstFieldOnMount(ref);
  return <div ref={ref} className="settings-form">{children}</div>;
}

/** The add/edit form: always shown on a desktop; on a phone only while `open`. */
function FormBlock({ phone, open, children }: { readonly phone: boolean; readonly open: boolean; readonly children: ReactNode }): ReactElement | null {
  if (!phone) return <div className="settings-form">{children}</div>;
  return open ? <PhoneForm>{children}</PhoneForm> : null;
}

function SettingsSectionPage({ section }: { readonly section: SettingsSection }): ReactElement {
  const store = useStore();
  const phone = useIsPhone();
  const toast = useToast();
  // Bumped by a successful restore, so these lists re-read the replaced Store.
  const revision = useDataRevision();
  const [accounts, setAccounts] = useState<Awaited<ReturnType<Store['accounts']['list']>>>([]);
  const [categories, setCategories] = useState<Awaited<ReturnType<Store['categories']['list']>>>([]);
  const [rules, setRules] = useState<Awaited<ReturnType<Store['categorizationRules']['list']>>>([]);
  const [transactions, setTransactions] = useState<Awaited<ReturnType<Store['transactions']['list']>>>([]);
  const [accountName, setAccountName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('checking');
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [pattern, setPattern] = useState('');
  const [ruleCategory, setRuleCategory] = useState('');
  const [editingRule, setEditingRule] = useState<CategorizationRule | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Phone: the section whose Plus button opened its form.
  const [adding, setAdding] = useState<SettingsSectionId | null>(null);
  const plusRef = useRef<HTMLButtonElement>(null);
  const back = useReturnFocus();

  async function reload(): Promise<void> {
    const [nextAccounts, nextCategories, nextRules, nextTransactions] = await Promise.all([
      store.accounts.list(), store.categories.list(), store.categorizationRules.list(), store.transactions.list(),
    ]);
    setAccounts(nextAccounts); setCategories(nextCategories); setRules(nextRules); setTransactions(nextTransactions);
  }
  useEffect(() => { void reload(); }, [store, revision]);

  // A phone shows a success as a toast; a desktop keeps the note at the top of the section.
  async function run(action: () => Promise<void>, success: string): Promise<void> {
    try {
      setError(null); setMessage(null); await action(); await reload();
      if (phone) toast.show({ message: success }); else setMessage(success);
    } catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); }
  }

  const formOpen = adding === section.id
    || (section.id === 'accounts' && editingAccount !== null)
    || (section.id === 'categories' && editingCategory !== null)
    || (section.id === 'rules' && editingRule !== null);
  function openForm(): void { back.capture(); setAdding(section.id); }
  function closeForm(): void { setAdding(null); if (phone) back.restore(() => plusRef.current); }
  function cancelButton(onCancel: () => void): ReactElement {
    return phone ? <IconButton icon={X} label="Cancel" onClick={onCancel} /> : <Button onClick={onCancel}>Cancel</Button>;
  }

  const activeCategories = categories.filter((category) => !category.archived);
  // Keep the rule's own category selectable while editing, even when archived.
  const editingArchivedCategory = editingRule === null ? undefined : categories.find((c) => c.id === editingRule.categoryId && c.archived);
  const ruleCategoryOptions = [
    ...(editingArchivedCategory === undefined ? [] : [{ value: editingArchivedCategory.id, label: `${editingArchivedCategory.name} (archived)` }]),
    ...activeCategories.map((c) => ({ value: c.id, label: c.name })),
  ];
  const orderedRules = useMemo(() => [...rules].sort((a, b) => (a.order - b.order) || a.id.localeCompare(b.id)), [rules]);
  const preview = previewRuleImpact(rules, transactions);
  const categoryNameFor = (id: string): string => categories.find((c) => c.id === id)?.name ?? id;

  function beginAccountEdit(account: Account): void {
    if (phone) back.capture();
    setEditingAccount(account); setAccountName(account.name); setAccountType(account.type);
  }
  function beginCategoryEdit(category: Category): void {
    if (phone) back.capture();
    setEditingCategory(category); setCategoryName(category.name);
  }
  function beginRuleEdit(rule: CategorizationRule): void {
    if (phone) back.capture();
    setEditingRule(rule); setPattern(rule.payeePattern); setRuleCategory(rule.categoryId); setError(null);
  }
  function cancelRuleEdit(): void { setEditingRule(null); setPattern(''); setRuleCategory(''); }
  const toggleRule = (rule: CategorizationRule): Promise<void> =>
    run(() => store.categorizationRules.update({ ...rule, enabled: !rule.enabled }), rule.enabled ? 'Rule disabled.' : 'Rule enabled.');
  const moveRule = (index: number, offset: -1 | 1): Promise<void> =>
    run(async () => {
      const next = [...orderedRules];
      const moved = next[index]!;
      next[index] = next[index + offset]!;
      next[index + offset] = moved;
      await store.transaction(async (tx) => { for (const [position, current] of next.entries()) await tx.categorizationRules.update({ ...current, order: position }); });
    }, 'Rule order saved.');

  const addLabel = ADD_LABEL[section.id];
  const header = <PageHeader title={section.label} />;
  const addAction = phone && addLabel !== undefined && !formOpen ? <IconButton ref={plusRef} icon={Plus} label={addLabel} onClick={openForm} /> : null;
  // The visible text stays in the name (WCAG 2.5.3); "Back to" tells it apart from the Settings nav link.
  const backLink = phone
    ? <Link className="settings-back settings-back--icon" to="/settings" aria-label="Back to Settings"><ChevronLeft aria-hidden="true" size={22} /></Link>
    : <Link className="settings-back" to="/settings" aria-label="Back to Settings"><ChevronLeft aria-hidden="true" size={20} />Settings</Link>;

  return <>
    {/* One grid for every child page: Back, title, then a trailing slot that stays reserved when Add is absent. */}
    {phone
      ? <div className="settings-head" data-testid="settings-head">{backLink}{header}<div className="settings-head__action">{addAction}</div></div>
      : <>{backLink}{header}</>}
    {error !== null && <ErrorNote title="That change did not save" detail={error} />}
    {message !== null && <Callout tone="info" role="status">{message}</Callout>}

    {section.id === 'accounts' && <div className="settings-group">
    <section className="settings-section m-card" aria-labelledby="accounts-title">
      <h2 id="accounts-title">Accounts</h2>
      <FormBlock phone={phone} open={formOpen}>
        <TextField label="Account name" value={accountName} onChange={(e) => setAccountName(e.target.value)} />
        <SelectField label="Type" value={accountType} onChange={(e) => setAccountType(e.target.value as AccountType)} options={ACCOUNT_TYPE_OPTIONS} />
        <Button variant="primary" onClick={() => void run(async () => {
          if (!accountName.trim()) throw new Error('Give the account a name.');
          if (editingAccount === null) await store.accounts.create(createAccount({ id: newId('account'), name: accountName.trim(), type: accountType, ...(accounts[0] !== undefined ? { currency: accounts[0].currency } : {}) }));
          else await store.accounts.update(createAccount({ id: editingAccount.id, name: accountName.trim(), type: accountType, currency: editingAccount.currency, ...(editingAccount.archived ? { archived: true } : {}) }));
          setAccountName(''); setEditingAccount(null); closeForm();
        }, editingAccount === null ? 'Account created.' : 'Account updated.')}>{editingAccount === null ? (phone ? 'Add' : 'Create account') : (phone ? 'Save' : 'Save account')}</Button>
        {(editingAccount !== null || phone) && cancelButton(() => { setEditingAccount(null); setAccountName(''); closeForm(); })}
      </FormBlock>
      {accounts.length > 0 && (
        <Table caption="Accounts" {...(phone ? { className: 'settings-compact' } : {})}>
          <THead><TR><TH scope="col">Name</TH>{!phone && <TH scope="col">Type</TH>}<TH scope="col">Actions</TH></TR></THead>
          <TBody>{accounts.map((account) => <TR key={account.id}>
            <TD>
              {account.name}
              {phone && <span className="settings-row-sub">{accountTypeLabel(account.type)}{account.archived && <> <Badge>Archived</Badge></>}</span>}
            </TD>
            {!phone && <TD><Badge>{accountTypeLabel(account.type)}</Badge> {account.archived && <Badge>Archived</Badge>}</TD>}
            <TD><span className="settings-actions">
              {phone ? <>
                <IconButton icon={Pencil} label={`${account.archived ? 'View / edit' : 'Edit'} ${account.name}`} tip={account.archived ? 'View / edit' : 'Edit'} onClick={() => beginAccountEdit(account)} />
                {account.archived
                  ? <IconButton icon={ArchiveRestore} label={`Restore ${account.name}`} tip="Restore" onClick={() => void run(() => store.accounts.update(restoreAccount(account)), 'Account restored.')} />
                  : <IconButton icon={Archive} label={`Archive ${account.name}`} tip="Archive" onClick={() => void run(() => store.accounts.archive(account.id), 'Account archived.')} />}
              </> : <>
                <Button size="sm" aria-label={`${account.archived ? 'View / edit' : 'Edit'} ${account.name}`} onClick={() => beginAccountEdit(account)}>{account.archived ? 'View / edit' : 'Edit'}</Button>
                {account.archived ? <Button size="sm" aria-label={`Restore ${account.name}`} onClick={() => void run(() => store.accounts.update(restoreAccount(account)), 'Account restored.')}>Restore</Button> : <Button size="sm" aria-label={`Archive ${account.name}`} onClick={() => void run(() => store.accounts.archive(account.id), 'Account archived.')}>Archive</Button>}
              </>}
            </span></TD>
          </TR>)}</TBody>
        </Table>
      )}
    </section>
    </div>}

    {section.id === 'categories' && <div className="settings-group">
    <section className="settings-section m-card" aria-labelledby="categories-title">
      <h2 id="categories-title">Categories</h2>
      <FormBlock phone={phone} open={formOpen}>
        <TextField label="Category name" value={categoryName} onChange={(e) => setCategoryName(e.target.value)} />
        <Button variant="primary" onClick={() => void run(async () => {
          if (!categoryName.trim()) throw new Error('Give the category a name.');
          if (editingCategory === null) await store.categories.create(createCategory({ id: newId('category'), name: categoryName.trim() }));
          else await store.categories.update(createCategory({ id: editingCategory.id, name: categoryName.trim(), archived: editingCategory.archived }));
          setCategoryName(''); setEditingCategory(null); closeForm();
        }, editingCategory === null ? 'Category created.' : 'Category updated.')}>{editingCategory === null ? (phone ? 'Add' : 'Create category') : (phone ? 'Save' : 'Save category')}</Button>
        {(editingCategory !== null || phone) && cancelButton(() => { setEditingCategory(null); setCategoryName(''); closeForm(); })}
      </FormBlock>
      {categories.length > 0 && (
        <Table caption="Categories" {...(phone ? { className: 'settings-compact' } : {})}>
          <THead><TR><TH scope="col">Name</TH><TH scope="col">Actions</TH></TR></THead>
          <TBody>{categories.map((category) => <TR key={category.id}>
            <TD><CategoryChip categoryId={category.id} name={category.name} /> {category.archived && <Badge>Archived</Badge>}</TD>
            <TD><span className="settings-actions">
              {phone ? <>
                <IconButton icon={Pencil} label={`Edit ${category.name}`} tip="Edit" onClick={() => beginCategoryEdit(category)} />
                {!category.archived && <IconButton icon={Archive} label={`Archive ${category.name}`} tip="Archive" onClick={() => void run(() => store.categories.update(archiveCategory(category)), 'Category archived.')} />}
              </> : <>
                <Button size="sm" aria-label={`Edit ${category.name}`} onClick={() => beginCategoryEdit(category)}>Edit</Button>
                {!category.archived && <Button size="sm" aria-label={`Archive ${category.name}`} onClick={() => void run(() => store.categories.update(archiveCategory(category)), 'Category archived.')}>Archive</Button>}
              </>}
            </span></TD>
          </TR>)}</TBody>
        </Table>
      )}
    </section>
    </div>}

    {section.id === 'rules' && <div className="settings-group">
    <section className="settings-section m-card" aria-labelledby="rules-title">
      <h2 id="rules-title">Categorization rules</h2>
      <FormBlock phone={phone} open={formOpen}>
        <TextField label="Payee pattern" value={pattern} onChange={(e) => setPattern(e.target.value)} />
        <SelectField label="Category" value={ruleCategory} onChange={(e) => setRuleCategory(e.target.value)} options={[{ value: '', label: 'Choose category' }, ...ruleCategoryOptions]} />
        <Button variant="primary" onClick={() => void run(async () => {
          if (!pattern.trim() || !ruleCategory) throw new Error('Choose a pattern and category.');
          const rule = createCategorizationRule({ id: editingRule?.id ?? newId('rule'), payeePattern: pattern.trim(), categoryId: ruleCategory, enabled: editingRule?.enabled ?? true, order: editingRule?.order ?? (orderedRules.length === 0 ? 0 : Math.max(...orderedRules.map((r) => r.order)) + 1) });
          if (editingRule === null) await store.categorizationRules.create(rule); else await store.categorizationRules.update(rule);
          cancelRuleEdit(); closeForm();
        }, editingRule === null ? 'Rule created.' : 'Rule updated.')}>{editingRule === null ? (phone ? 'Add' : 'Create rule') : (phone ? 'Save' : 'Save rule')}</Button>
        {(editingRule !== null || phone) && cancelButton(() => { cancelRuleEdit(); closeForm(); })}
      </FormBlock>
      {phone ? (
        preview.length > 0 && <details className="settings-review">
          <summary>Review changes</summary>
          <ul>{preview.map((item) => {
            const txn = transactions.find((t) => t.id === item.transactionId);
            return <li key={item.transactionId}>{txn?.memo ?? '—'}: {item.previousCategoryId === undefined ? 'Uncategorized' : categoryNameFor(item.previousCategoryId)} → {categoryNameFor(item.categoryId)}</li>;
          })}</ul>
        </details>
      ) : <>
        <p>{preview.length} transaction{preview.length === 1 ? '' : 's'} would change if the current rules are applied.</p>
        {preview.length > 0 && (
          <Table caption="Inspect affected transactions before applying">
            <THead><TR><TH scope="col">Date</TH><TH scope="col">Payee / memo</TH><TH scope="col">Current category</TH><TH scope="col">New category</TH><TH scope="col">Rule</TH></TR></THead>
            <TBody>{preview.map((item) => {
              const txn = transactions.find((t) => t.id === item.transactionId);
              const rule = rules.find((r) => r.id === item.ruleId);
              return <TR key={item.transactionId}>
                <TD>{txn === undefined ? '—' : formatDate(String(txn.date))}</TD>
                <TD>{txn?.memo ?? '—'}</TD>
                <TD>{item.previousCategoryId === undefined ? 'Uncategorized' : categoryNameFor(item.previousCategoryId)}</TD>
                <TD>{categoryNameFor(item.categoryId)}</TD>
                <TD>{rule?.payeePattern ?? item.ruleId}</TD>
              </TR>;
            })}</TBody>
          </Table>
        )}
      </>}
      <Button disabled={preview.length === 0} onClick={() => void run(async () => { await applyCategorizationRules(store, rules, transactions); }, 'Rules applied.')}>{phone ? `Apply ${preview.length} change${preview.length === 1 ? '' : 's'}` : 'Apply inspected changes'}</Button>
      {orderedRules.length > 0 && (
        <Table caption="Rules, in the order they are tried" {...(phone ? { className: 'settings-compact' } : {})}>
          {phone
            ? <THead><TR><TH scope="col">Rule</TH><TH scope="col">Actions</TH></TR></THead>
            : <THead><TR><TH scope="col">Order</TH><TH scope="col">Payee pattern</TH><TH scope="col">Category</TH><TH scope="col">Status</TH><TH scope="col">Actions</TH></TR></THead>}
          <TBody>{orderedRules.map((rule, index) => phone
            ? <TR key={rule.id}>
              <TD>{rule.payeePattern} → {categoryNameFor(rule.categoryId)}{!rule.enabled && <> <Badge>Disabled</Badge></>}</TD>
              <TD><span className="settings-actions">
                <IconButton icon={Pencil} label={`Edit rule ${rule.payeePattern}`} tip="Edit" onClick={() => beginRuleEdit(rule)} />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><IconButton icon={EllipsisVertical} label={`More for rule ${rule.payeePattern}`} tip="More" /></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => void toggleRule(rule)}>{rule.enabled ? 'Disable' : 'Enable'}</DropdownMenuItem>
                    {index > 0 && <DropdownMenuItem onSelect={() => void moveRule(index, -1)}>Move up</DropdownMenuItem>}
                    {index < orderedRules.length - 1 && <DropdownMenuItem onSelect={() => void moveRule(index, 1)}>Move down</DropdownMenuItem>}
                  </DropdownMenuContent>
                </DropdownMenu>
              </span></TD>
            </TR>
            : <TR key={rule.id}>
              <TD><strong>Priority {index + 1}</strong></TD>
              <TD>{rule.payeePattern}</TD>
              <TD>{categoryNameFor(rule.categoryId)}</TD>
              <TD>{rule.enabled ? <Badge>Enabled</Badge> : <Badge>Disabled</Badge>}</TD>
              <TD><span className="settings-actions">
                <Button size="sm" aria-label={`Edit rule ${rule.payeePattern}`} onClick={() => beginRuleEdit(rule)}>Edit</Button>
                <Button size="sm" aria-label={`${rule.enabled ? 'Disable' : 'Enable'} rule ${rule.payeePattern}`} onClick={() => void toggleRule(rule)}>{rule.enabled ? 'Disable' : 'Enable'}</Button>
                {index > 0 && <Button size="sm" aria-label={`Move up: ${rule.payeePattern} rule`} onClick={() => void moveRule(index, -1)}>Move up</Button>}
                {index < orderedRules.length - 1 && <Button size="sm" aria-label={`Move down: ${rule.payeePattern} rule`} onClick={() => void moveRule(index, 1)}>Move down</Button>}
              </span></TD>
            </TR>)}</TBody>
        </Table>
      )}
    </section>
    </div>}

    {section.id === 'data' && <div className="settings-group">
      {/* A phone leads with the backup; import history sits below it. */}
      {phone ? <><DataManagementPanel store={store} /><ImportHistoryPanel store={store} /></> : <><ImportHistoryPanel store={store} /><DataManagementPanel store={store} /></>}
      <DeleteEverythingSection store={store} />
    </div>}

    {section.id === 'sync' && <div className="settings-group">
      <SyncPanel />
    </div>}

    {section.id === 'ai-providers' && <div className="settings-group">
      <AiProvidersPanel />
      <PriceSourcePanel />
    </div>}

    {section.id === 'appearance' && <div className="settings-group">
      <AppearancePanel />
    </div>}

    {section.id === 'security' && <div className="settings-group">
      <PhoneSecurity />
    </div>}
  </>;
}
