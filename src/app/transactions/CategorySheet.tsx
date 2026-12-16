/**
 * The category picker from the Meridian board: one sheet that lists every
 * category, so the next tap picks one, with "New category" at the end. Used by
 * Transaction details and by the purchase review.
 */

import { useState, type FormEvent, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import type { Category } from '../../domain/categorization/category';
import { categoryColor } from '../../viz/category-colors';
import { Button, InlineSheet, SheetOptions, TextField } from '../../components/ui';
import './CategorySheet.css';

/** A category's colour dot, decorative: the name always shows beside it. */
export function CategoryDot({ categoryId }: { readonly categoryId: string | undefined }): ReactElement {
  return categoryId === undefined
    ? <span className="category-dot category-dot--none" aria-hidden="true" />
    : <span className="category-dot" aria-hidden="true" style={{ backgroundColor: categoryColor(categoryId) }} />;
}

export interface CategorySheetProps {
  readonly categories: readonly Category[];
  readonly selectedId: string | undefined;
  readonly note?: string | undefined;
  readonly onPick: (categoryId: string) => void;
  /** Creates the category and returns its id; rejects with a message to show. Leave out to hide "New category". */
  readonly onCreate?: (name: string) => Promise<string>;
  readonly onClose: () => void;
}

export function CategorySheet({ categories, selectedId, note, onPick, onCreate, onClose }: CategorySheetProps): ReactElement {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = categories.filter((c) => !c.archived || c.id === selectedId);

  async function add(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === '') { setError('Enter a name for the category.'); return; }
    const clash = categories.find((c) => c.name.toLowerCase() === trimmed.toLowerCase());
    if (clash !== undefined) { setError(`You already have a category called ${clash.name}.`); return; }
    if (onCreate === undefined) return;
    setBusy(true);
    try { onPick(await onCreate(trimmed)); }
    catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); setBusy(false); }
  }

  if (adding) {
    return (
      <InlineSheet title="New category" onClose={onClose}>
        <form className="meridian-inline-sheet__form" onSubmit={(e) => void add(e)} noValidate={true}>
          <TextField label="Name" placeholder="For example: Pets" value={name} autoFocus={true}
            onChange={(e) => { setName(e.target.value); setError(null); }}
            validation={error !== null ? 'invalid' : 'default'} {...(error !== null ? { error } : {})} />
          <div className="category-sheet__actions">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => { setAdding(false); setError(null); }}>Back</Button>
            <Button type="submit" variant="primary" disabled={busy}>Add and use</Button>
          </div>
        </form>
      </InlineSheet>
    );
  }
  return (
    <InlineSheet title="Category" note={note} onClose={onClose}>
      <SheetOptions label="Categories" selected={selectedId} onPick={onPick}
        options={shown.map((c) => ({ id: c.id, label: c.archived ? `${c.name} (archived)` : c.name, lead: <CategoryDot categoryId={c.id} /> }))} />
      {onCreate !== undefined && (
        <button type="button" className="meridian-sheet-options__add" onClick={() => { setAdding(true); setName(''); }}>
          <Plus size={16} aria-hidden="true" /> New category
        </button>
      )}
    </InlineSheet>
  );
}
