import { InvalidCategoryError } from './errors';

/**
 * An authoritative spending/income category for the daily ledger.
 *
 * Minimal on purpose: an id, a display name, and an archived flag. No
 * hierarchy, no icons/colors, no budget amounts (budget assignments live in
 * their own table and reference categories by id).
 *
 * ## Archive, never delete
 *
 * Categories accumulate history: transactions, split legs, budget assignments,
 * rules and provenance all reference a category id. A referenced category must
 * therefore never be destructively deleted — {@link archiveCategory} is the
 * lifecycle transition. Archiving hides a category from *new* assignment
 * (application-level concern) while every historical reference keeps resolving.
 */
export interface Category {
  readonly id: string;
  /** Non-empty display name. Uniqueness across categories is a Store-level concern. */
  readonly name: string;
  /** Archived categories are retired from new assignment; history is preserved. */
  readonly archived: boolean;
}

export interface CreateCategoryInput {
  readonly id: string;
  readonly name: string;
  readonly archived?: boolean;
}

/**
 * Constructs a {@link Category}, enforcing intra-record invariants: non-empty
 * id and name. `archived` defaults to `false` explicitly (no hidden null
 * semantics).
 */
export function createCategory(input: CreateCategoryInput): Category {
  if (typeof input.id !== 'string' || input.id.length === 0) {
    throw new InvalidCategoryError('a category requires a non-empty id');
  }
  if (typeof input.name !== 'string' || input.name.trim().length === 0) {
    throw new InvalidCategoryError(`category '${input.id}' requires a non-empty name`);
  }
  const archived = input.archived ?? false;
  if (typeof archived !== 'boolean') {
    throw new InvalidCategoryError(`category '${input.id}' archived flag must be a boolean`);
  }
  return {
    id: input.id,
    name: input.name,
    archived,
  };
}

/**
 * Returns a copy of `category` with `archived: true`. The original value is
 * untouched (domain values are immutable); archiving is the *only* lifecycle
 * transition and never deletes anything.
 */
export function archiveCategory(category: Category): Category {
  return { ...category, archived: true };
}

/**
 * Returns a copy of `category` with `archived: false` (undo of an archive).
 * Kept explicit and symmetric with {@link archiveCategory}.
 */
export function restoreCategory(category: Category): Category {
  return { ...category, archived: false };
}
