import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { PageHeader } from '../shell/AppShell';
import { Button, SelectField, TextField, Badge, ErrorNote, useReturnFocus } from '../../components/ui';
import { createAccount, type Account, type AccountType, restoreAccount } from '../../domain/ledger/account';
import { createCategory, archiveCategory, type Category } from '../../domain/categorization/category';
import { createCategorizationRule, previewRuleImpact, type CategorizationRule } from '../../domain/categorization/rule';
import type { Store } from '../../store';
import { useStore } from '../store/StoreProvider';
import { applyCategorizationRules } from '../transactions/categorization-commands';
import { DataManagementPanel } from '../settings/DataManagementPanel';
import { useDataRevision } from '../store/data-revision';

const TYPES: readonly { value: AccountType; label: string }[] = [
  { value: 'checking', label: 'Checking' }, { value: 'savings', label: 'Savings' },
  { value: 'credit', label: 'Credit' }, { value: 'cash', label: 'Cash' },
  { value: 'investment', label: 'Investment' }, { value: 'liability', label: 'Liability' },
];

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
  const [failures, setFailures] = useState(0);
  const errorRef = useRef<HTMLDivElement>(null);
  const accountNameRef = useRef<HTMLInputElement>(null);
  const categoryNameRef = useRef<HTMLInputElement>(null);
  const patternRef = useRef<HTMLInputElement>(null);
  const accountFocus = useReturnFocus();
  const categoryFocus = useReturnFocus();
  const ruleFocus = useReturnFocus();

  // A failed action focuses the error summary (UX_RULES §1).
  useEffect(() => {
    if (failures > 0) errorRef.current?.focus();
  }, [failures]);
  // Edit fills the form at the top of its section: take the user there.
  useEffect(() => {
    if (editingAccount !== null) accountNameRef.current?.focus();
  }, [editingAccount?.id]);
  useEffect(() => {
    if (editingCategory !== null) categoryNameRef.current?.focus();
  }, [editingCategory?.id]);
  useEffect(() => {
    if (editingRule !== null) patternRef.current?.focus();
  }, [editingRule?.id]);

  async function reload(): Promise<void> {
    const [nextAccounts, nextCategories, nextRules, nextTransactions] = await Promise.all([
      store.accounts.list(), store.categories.list(), store.categorizationRules.list(), store.transactions.list(),
    ]);
    setAccounts(nextAccounts); setCategories(nextCategories); setRules(nextRules); setTransactions(nextTransactions);
  }
  useEffect(() => { void reload(); }, [store, revision]);

  async function run(action: () => Promise<void>, success: string): Promise<boolean> {
    try { setError(null); setMessage(null); await action(); await reload(); setMessage(success); return true; }
    catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); setFailures((count) => count + 1); return false; }
  }

  const activeCategories = categories.filter((category) => !category.archived);
  const orderedRules = useMemo(() => [...rules].sort((a, b) => (a.order - b.order) || a.id.localeCompare(b.id)), [rules]);
  const preview = previewRuleImpact(rules, transactions);
  const categoryNameFor = (id: string): string => categories.find((c) => c.id === id)?.name ?? id;

  function beginRuleEdit(rule: CategorizationRule): void {
    ruleFocus.capture();
    setEditingRule(rule); setPattern(rule.payeePattern); setRuleCategory(rule.categoryId); setError(null);
  }
  function cancelRuleEdit(): void { setEditingRule(null); setPattern(''); setRuleCategory(''); }

  return <>
    <PageHeader title="Accounts & categories" context="Maintain the facts used by your daily ledger" />
    {error !== null && <div ref={errorRef} tabIndex={-1}><ErrorNote title="That change did not save" detail={error} /></div>}
    {message !== null && <p role="status">{message}</p>}

    <section className="settings-section" aria-labelledby="accounts-title">
      <h2 id="accounts-title">Accounts</h2>
      <div className="settings-form">
        <TextField ref={accountNameRef} label="Account name" value={accountName} onChange={(e) => setAccountName(e.target.value)} />
        <SelectField label="Type" value={accountType} onChange={(e) => setAccountType(e.target.value as AccountType)} options={TYPES} />
        <Button variant="primary" onClick={() => void run(async () => {
          if (!accountName.trim()) throw new Error('Give the account a name.');
          if (editingAccount === null) await store.accounts.create(createAccount({ id: newId('account'), name: accountName.trim(), type: accountType }));
          else await store.accounts.update(createAccount({ id: editingAccount.id, name: accountName.trim(), type: accountType, currency: editingAccount.currency, ...(editingAccount.archived ? { archived: true } : {}) }));
          setAccountName(''); setEditingAccount(null);
        }, editingAccount === null ? 'Account created.' : 'Account updated.').then((saved) => { if (saved && editingAccount !== null) accountFocus.restore(); })}>{editingAccount === null ? 'Create account' : 'Save account'}</Button>
        {editingAccount !== null && <Button onClick={() => { setEditingAccount(null); setAccountName(''); accountFocus.restore(); }}>Cancel</Button>}
      </div>
      <ul>{accounts.map((account) => <li key={account.id}>
        {account.name} <Badge>{account.type}</Badge> {account.archived && <Badge>Archived</Badge>}
        <Button size="sm" onClick={() => { accountFocus.capture(); setEditingAccount(account); setAccountName(account.name); setAccountType(account.type); }}>{account.archived ? 'View / edit' : 'Edit'}</Button>
        {account.archived ? <Button size="sm" onClick={() => void run(() => store.accounts.update(restoreAccount(account)), 'Account restored.')}>Restore</Button> : <Button size="sm" onClick={() => void run(() => store.accounts.archive(account.id), 'Account archived.')}>Archive</Button>}
      </li>)}</ul>
    </section>

    <section className="settings-section" aria-labelledby="categories-title">
      <h2 id="categories-title">Categories</h2>
      <div className="settings-form">
        <TextField ref={categoryNameRef} label="Category name" value={categoryName} onChange={(e) => setCategoryName(e.target.value)} />
        <Button variant="primary" onClick={() => void run(async () => {
          if (!categoryName.trim()) throw new Error('Give the category a name.');
          if (editingCategory === null) await store.categories.create(createCategory({ id: newId('category'), name: categoryName.trim() }));
          else await store.categories.update(createCategory({ id: editingCategory.id, name: categoryName.trim(), archived: editingCategory.archived }));
          setCategoryName(''); setEditingCategory(null);
        }, editingCategory === null ? 'Category created.' : 'Category updated.').then((saved) => { if (saved && editingCategory !== null) categoryFocus.restore(); })}>{editingCategory === null ? 'Create category' : 'Save category'}</Button>
        {editingCategory !== null && <Button onClick={() => { setEditingCategory(null); setCategoryName(''); categoryFocus.restore(); }}>Cancel</Button>}
      </div>
      <ul>{categories.map((category) => <li key={category.id}>{category.name} {category.archived && <Badge>Archived</Badge>}
        <Button size="sm" onClick={() => { categoryFocus.capture(); setEditingCategory(category); setCategoryName(category.name); }}>Edit</Button>
        {!category.archived && <Button size="sm" onClick={() => void run(() => store.categories.update(archiveCategory(category)), 'Category archived.')}>Archive</Button>}
      </li>)}</ul>
    </section>

    <section className="settings-section" aria-labelledby="rules-title">
      <h2 id="rules-title">Categorization rules</h2>
      <div className="settings-form">
        <TextField ref={patternRef} label="Payee pattern" value={pattern} onChange={(e) => setPattern(e.target.value)} />
        <SelectField label="Category" value={ruleCategory} onChange={(e) => setRuleCategory(e.target.value)} options={[{ value: '', label: 'Choose category' }, ...activeCategories.map((c) => ({ value: c.id, label: c.name }))]} />
        <Button variant="primary" onClick={() => void run(async () => {
          if (!pattern.trim() || !ruleCategory) throw new Error('Choose a pattern and category.');
          const rule = createCategorizationRule({ id: editingRule?.id ?? newId('rule'), payeePattern: pattern.trim(), categoryId: ruleCategory, enabled: editingRule?.enabled ?? true, order: editingRule?.order ?? (orderedRules.length === 0 ? 0 : Math.max(...orderedRules.map((r) => r.order)) + 1) });
          if (editingRule === null) await store.categorizationRules.create(rule); else await store.categorizationRules.update(rule);
          cancelRuleEdit();
        }, editingRule === null ? 'Rule created.' : 'Rule updated.').then((saved) => { if (saved && editingRule !== null) ruleFocus.restore(); })}>{editingRule === null ? 'Create rule' : 'Save rule'}</Button>
        {editingRule !== null && <Button onClick={() => { cancelRuleEdit(); ruleFocus.restore(); }}>Cancel</Button>}
      </div>
      <p>{preview.length} transaction{preview.length === 1 ? '' : 's'} would change if the current rules are applied.</p>
      {preview.length > 0 && <table><caption>Inspect affected transactions before applying</caption><thead><tr><th>Date</th><th>Payee / memo</th><th>Current category</th><th>New category</th><th>Rule</th></tr></thead><tbody>{preview.map((item) => { const txn = transactions.find((t) => t.id === item.transactionId); const rule = rules.find((r) => r.id === item.ruleId); return <tr key={item.transactionId}><td>{txn === undefined ? '—' : String(txn.date)}</td><td>{txn?.memo ?? '—'}</td><td>{item.previousCategoryId === undefined ? 'Uncategorized' : categoryNameFor(item.previousCategoryId)}</td><td>{categoryNameFor(item.categoryId)}</td><td>{rule?.payeePattern ?? item.ruleId}</td></tr>; })}</tbody></table>}
      <Button disabled={preview.length === 0} onClick={() => void run(async () => { await applyCategorizationRules(store, rules, transactions); }, 'Rules applied.')}>Apply inspected changes</Button>
      <ol>{orderedRules.map((rule, index) => <li key={rule.id}><strong>Priority {index + 1}</strong>: {rule.payeePattern} → {categoryNameFor(rule.categoryId)} {rule.enabled ? <Badge>Enabled</Badge> : <Badge>Disabled</Badge>}
        <Button size="sm" onClick={() => beginRuleEdit(rule)}>Edit</Button>
        <Button size="sm" onClick={() => void run(() => store.categorizationRules.update({ ...rule, enabled: !rule.enabled }), rule.enabled ? 'Rule disabled.' : 'Rule enabled.')}>{rule.enabled ? 'Disable' : 'Enable'}</Button>
        {index > 0 && <Button size="sm" onClick={() => void run(async () => { const next = [...orderedRules]; const above = next[index - 1]!; next[index - 1] = rule; next[index] = above; await store.transaction(async () => { for (const [position, current] of next.entries()) await store.categorizationRules.update({ ...current, order: position }); }); }, 'Rule order saved.')}>Move up</Button>}
        {index < orderedRules.length - 1 && <Button size="sm" onClick={() => void run(async () => { const next = [...orderedRules]; const below = next[index + 1]!; next[index + 1] = rule; next[index] = below; await store.transaction(async () => { for (const [position, current] of next.entries()) await store.categorizationRules.update({ ...current, order: position }); }); }, 'Rule order saved.')}>Move down</Button>}
      </li>)}</ol>
    </section>

    <DataManagementPanel store={store} />
  </>;
}
