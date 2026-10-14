import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { PageHeader } from '../shell/AppShell';
import { Button, SelectField, TextField, Badge, Callout, ErrorNote, Table, THead, TBody, TR, TH, TD } from '../../components/ui';
import { createAccount, type Account, type AccountType, restoreAccount } from '../../domain/ledger/account';
import { createCategory, archiveCategory, type Category } from '../../domain/categorization/category';
import { createCategorizationRule, previewRuleImpact, type CategorizationRule } from '../../domain/categorization/rule';
import type { Store } from '../../store';
import { useStore } from '../store/StoreProvider';
import { applyCategorizationRules } from '../transactions/categorization-commands';
import { AiProvidersPanel } from '../settings/AiProvidersPanel';
import { DataManagementPanel } from '../settings/DataManagementPanel';
import { ImportHistoryPanel } from '../settings/ImportHistoryPanel';
import { AppearancePanel } from '../theme/AppearancePanel';
import { SyncPanel } from '../sync/SyncPanel';
import { useDataRevision } from '../store/data-revision';
import { ACCOUNT_TYPE_OPTIONS, accountTypeLabel } from '../format/account-types';
import { formatDate } from '../format/dates';
import './SettingsPage.css';

const SETTINGS_SECTIONS = [
  { id: 'accounts', label: 'Accounts' },
  { id: 'categories', label: 'Categories' },
  { id: 'rules', label: 'Rules' },
  { id: 'data', label: 'Data' },
  { id: 'sync', label: 'Sync' },
  { id: 'ai-providers', label: 'AI providers' },
  { id: 'appearance', label: 'Appearance' },
] as const;
type SettingsSectionId = typeof SETTINGS_SECTIONS[number]['id'];

/** The element id a URL hash names; a malformed escape such as `#%E0` falls back to the raw text. */
function hashId(hash: string): string {
  const raw = hash.replace(/^#/, '');
  try { return decodeURIComponent(raw); } catch { return raw; }
}

/** The section a URL hash points at. Also resolves ids inside a section (such as `#sync-title`). */
function sectionForHash(hash: string): SettingsSectionId | null {
  const id = hashId(hash);
  if (id === '') return null;
  const direct = SETTINGS_SECTIONS.find((section) => section.id === id);
  if (direct !== undefined) return direct.id;
  const group = document.getElementById(id)?.closest('[data-settings-section]');
  const groupId = group?.getAttribute('data-settings-section');
  return SETTINGS_SECTIONS.find((section) => section.id === groupId)?.id ?? null;
}

function newId(prefix: string): string {
  return `${prefix}-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now()}`;
}

export function SettingsPage(): ReactElement {
  const store = useStore();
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
  const [loaded, setLoaded] = useState(false);
  const [currentSection, setCurrentSection] = useState<SettingsSectionId>('accounts');

  // Follow the URL hash: deep links such as /settings#rules, and the in-page links.
  const followHash = useCallback((scroll: boolean): void => {
    const section = sectionForHash(window.location.hash);
    if (section === null) return;
    setCurrentSection(section);
    if (scroll) document.getElementById(hashId(window.location.hash))?.scrollIntoView?.();
  }, []);
  useEffect(() => {
    const onHashChange = (): void => followHash(false);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [followHash]);
  // The panels fill in after the store loads, so scroll to a deep link once they exist.
  useEffect(() => { if (loaded) followHash(true); }, [loaded, followHash]);

  async function reload(): Promise<void> {
    const [nextAccounts, nextCategories, nextRules, nextTransactions] = await Promise.all([
      store.accounts.list(), store.categories.list(), store.categorizationRules.list(), store.transactions.list(),
    ]);
    setAccounts(nextAccounts); setCategories(nextCategories); setRules(nextRules); setTransactions(nextTransactions);
    setLoaded(true);
  }
  useEffect(() => { void reload(); }, [store, revision]);

  async function run(action: () => Promise<void>, success: string): Promise<void> {
    try { setError(null); setMessage(null); await action(); await reload(); setMessage(success); }
    catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); }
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

  function beginRuleEdit(rule: CategorizationRule): void {
    setEditingRule(rule); setPattern(rule.payeePattern); setRuleCategory(rule.categoryId); setError(null);
  }
  function cancelRuleEdit(): void { setEditingRule(null); setPattern(''); setRuleCategory(''); }

  return <>
    <PageHeader title="Settings" context="Accounts, categories, rules, your data, sync and appearance" />
    <nav className="settings-nav" aria-label="Settings sections">
      <ul>{SETTINGS_SECTIONS.map((section) => <li key={section.id}>
        <a href={`#${section.id}`} aria-current={currentSection === section.id ? 'location' : undefined} onClick={() => setCurrentSection(section.id)}>{section.label}</a>
      </li>)}</ul>
    </nav>
    {error !== null && <ErrorNote title="That change did not save" detail={error} />}
    {message !== null && <Callout tone="info" role="status">{message}</Callout>}

    <div id="accounts" className="settings-group" data-settings-section="accounts">
    <section className="settings-section" aria-labelledby="accounts-title">
      <h2 id="accounts-title">Accounts</h2>
      <div className="settings-form">
        <TextField label="Account name" value={accountName} onChange={(e) => setAccountName(e.target.value)} />
        <SelectField label="Type" value={accountType} onChange={(e) => setAccountType(e.target.value as AccountType)} options={ACCOUNT_TYPE_OPTIONS} />
        <Button variant="primary" onClick={() => void run(async () => {
          if (!accountName.trim()) throw new Error('Give the account a name.');
          if (editingAccount === null) await store.accounts.create(createAccount({ id: newId('account'), name: accountName.trim(), type: accountType, ...(accounts[0] !== undefined ? { currency: accounts[0].currency } : {}) }));
          else await store.accounts.update(createAccount({ id: editingAccount.id, name: accountName.trim(), type: accountType, currency: editingAccount.currency, ...(editingAccount.archived ? { archived: true } : {}) }));
          setAccountName(''); setEditingAccount(null);
        }, editingAccount === null ? 'Account created.' : 'Account updated.')}>{editingAccount === null ? 'Create account' : 'Save account'}</Button>
        {editingAccount !== null && <Button onClick={() => { setEditingAccount(null); setAccountName(''); }}>Cancel</Button>}
      </div>
      {accounts.length > 0 && (
        <Table caption="Accounts">
          <THead><TR><TH scope="col">Name</TH><TH scope="col">Type</TH><TH scope="col">Actions</TH></TR></THead>
          <TBody>{accounts.map((account) => <TR key={account.id}>
            <TD>{account.name}</TD>
            <TD><Badge>{accountTypeLabel(account.type)}</Badge> {account.archived && <Badge>Archived</Badge>}</TD>
            <TD><span className="settings-actions">
              <Button size="sm" aria-label={`${account.archived ? 'View / edit' : 'Edit'} ${account.name}`} onClick={() => { setEditingAccount(account); setAccountName(account.name); setAccountType(account.type); }}>{account.archived ? 'View / edit' : 'Edit'}</Button>
              {account.archived ? <Button size="sm" aria-label={`Restore ${account.name}`} onClick={() => void run(() => store.accounts.update(restoreAccount(account)), 'Account restored.')}>Restore</Button> : <Button size="sm" aria-label={`Archive ${account.name}`} onClick={() => void run(() => store.accounts.archive(account.id), 'Account archived.')}>Archive</Button>}
            </span></TD>
          </TR>)}</TBody>
        </Table>
      )}
    </section>
    </div>

    <div id="categories" className="settings-group" data-settings-section="categories">
    <section className="settings-section" aria-labelledby="categories-title">
      <h2 id="categories-title">Categories</h2>
      <div className="settings-form">
        <TextField label="Category name" value={categoryName} onChange={(e) => setCategoryName(e.target.value)} />
        <Button variant="primary" onClick={() => void run(async () => {
          if (!categoryName.trim()) throw new Error('Give the category a name.');
          if (editingCategory === null) await store.categories.create(createCategory({ id: newId('category'), name: categoryName.trim() }));
          else await store.categories.update(createCategory({ id: editingCategory.id, name: categoryName.trim(), archived: editingCategory.archived }));
          setCategoryName(''); setEditingCategory(null);
        }, editingCategory === null ? 'Category created.' : 'Category updated.')}>{editingCategory === null ? 'Create category' : 'Save category'}</Button>
        {editingCategory !== null && <Button onClick={() => { setEditingCategory(null); setCategoryName(''); }}>Cancel</Button>}
      </div>
      {categories.length > 0 && (
        <Table caption="Categories">
          <THead><TR><TH scope="col">Name</TH><TH scope="col">Actions</TH></TR></THead>
          <TBody>{categories.map((category) => <TR key={category.id}>
            <TD>{category.name} {category.archived && <Badge>Archived</Badge>}</TD>
            <TD><span className="settings-actions">
              <Button size="sm" aria-label={`Edit ${category.name}`} onClick={() => { setEditingCategory(category); setCategoryName(category.name); }}>Edit</Button>
              {!category.archived && <Button size="sm" aria-label={`Archive ${category.name}`} onClick={() => void run(() => store.categories.update(archiveCategory(category)), 'Category archived.')}>Archive</Button>}
            </span></TD>
          </TR>)}</TBody>
        </Table>
      )}
    </section>
    </div>

    <div id="rules" className="settings-group" data-settings-section="rules">
    <section className="settings-section" aria-labelledby="rules-title">
      <h2 id="rules-title">Categorization rules</h2>
      <div className="settings-form">
        <TextField label="Payee pattern" value={pattern} onChange={(e) => setPattern(e.target.value)} />
        <SelectField label="Category" value={ruleCategory} onChange={(e) => setRuleCategory(e.target.value)} options={[{ value: '', label: 'Choose category' }, ...ruleCategoryOptions]} />
        <Button variant="primary" onClick={() => void run(async () => {
          if (!pattern.trim() || !ruleCategory) throw new Error('Choose a pattern and category.');
          const rule = createCategorizationRule({ id: editingRule?.id ?? newId('rule'), payeePattern: pattern.trim(), categoryId: ruleCategory, enabled: editingRule?.enabled ?? true, order: editingRule?.order ?? (orderedRules.length === 0 ? 0 : Math.max(...orderedRules.map((r) => r.order)) + 1) });
          if (editingRule === null) await store.categorizationRules.create(rule); else await store.categorizationRules.update(rule);
          cancelRuleEdit();
        }, editingRule === null ? 'Rule created.' : 'Rule updated.')}>{editingRule === null ? 'Create rule' : 'Save rule'}</Button>
        {editingRule !== null && <Button onClick={cancelRuleEdit}>Cancel</Button>}
      </div>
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
      <Button disabled={preview.length === 0} onClick={() => void run(async () => { await applyCategorizationRules(store, rules, transactions); }, 'Rules applied.')}>Apply inspected changes</Button>
      {orderedRules.length > 0 && (
        <Table caption="Rules, in the order they are tried">
          <THead><TR><TH scope="col">Order</TH><TH scope="col">Payee pattern</TH><TH scope="col">Category</TH><TH scope="col">Status</TH><TH scope="col">Actions</TH></TR></THead>
          <TBody>{orderedRules.map((rule, index) => <TR key={rule.id}>
            <TD><strong>Priority {index + 1}</strong></TD>
            <TD>{rule.payeePattern}</TD>
            <TD>{categoryNameFor(rule.categoryId)}</TD>
            <TD>{rule.enabled ? <Badge>Enabled</Badge> : <Badge>Disabled</Badge>}</TD>
            <TD><span className="settings-actions">
              <Button size="sm" aria-label={`Edit rule ${rule.payeePattern}`} onClick={() => beginRuleEdit(rule)}>Edit</Button>
              <Button size="sm" aria-label={`${rule.enabled ? 'Disable' : 'Enable'} rule ${rule.payeePattern}`} onClick={() => void run(() => store.categorizationRules.update({ ...rule, enabled: !rule.enabled }), rule.enabled ? 'Rule disabled.' : 'Rule enabled.')}>{rule.enabled ? 'Disable' : 'Enable'}</Button>
              {index > 0 && <Button size="sm" aria-label={`Move up: ${rule.payeePattern} rule`} onClick={() => void run(async () => { const next = [...orderedRules]; const above = next[index - 1]!; next[index - 1] = rule; next[index] = above; await store.transaction(async (tx) => { for (const [position, current] of next.entries()) await tx.categorizationRules.update({ ...current, order: position }); }); }, 'Rule order saved.')}>Move up</Button>}
              {index < orderedRules.length - 1 && <Button size="sm" aria-label={`Move down: ${rule.payeePattern} rule`} onClick={() => void run(async () => { const next = [...orderedRules]; const below = next[index + 1]!; next[index + 1] = rule; next[index] = below; await store.transaction(async (tx) => { for (const [position, current] of next.entries()) await tx.categorizationRules.update({ ...current, order: position }); }); }, 'Rule order saved.')}>Move down</Button>}
            </span></TD>
          </TR>)}</TBody>
        </Table>
      )}
    </section>
    </div>

    <div id="data" className="settings-group" data-settings-section="data">
      <ImportHistoryPanel store={store} />
      <DataManagementPanel store={store} />
    </div>

    <div id="sync" className="settings-group" data-settings-section="sync">
      <SyncPanel />
    </div>

    <div id="ai-providers" className="settings-group" data-settings-section="ai-providers">
      <AiProvidersPanel />
    </div>

    <div id="appearance" className="settings-group" data-settings-section="appearance">
      <AppearancePanel />
    </div>
  </>;
}
