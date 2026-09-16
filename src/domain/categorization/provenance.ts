import { InvalidCategorizationProvenanceError } from './errors';

/**
 * How a transaction's category decision was made.
 *
 *   - `manual`  — a user (or the app) set the category explicitly.
 *   - `rule`    — a deterministic categorization rule set the category.
 *
 * Categorization provenance is deliberately **independent** of Stage 6 CSV
 * import provenance (`import_batches` / `import_rows` / `import_row_id`):
 * where a transaction came from and how its category was decided are separate
 * facts with separate lifecycles.
 */
export type CategorizationOrigin = 'manual' | 'rule';

/**
 * One authoritative categorization-provenance record per transaction: the
 * single current fact of how its category was decided.
 *
 * ## Upsert, not append (deterministic reapplication)
 *
 * The natural key is `transactionId`. Reapplying the same rule set — or
 * re-recording the same manual decision — replaces the existing record via
 * the Store's provenance upsert; it never appends a duplicate. History is
 * therefore narrow by construction: the current record plus its `previous`
 * snapshot (the decision that was replaced) is the entire audit trail needed
 * to audit a manual → rule (or rule → rule) transition, deterministically and
 * without unbounded growth.
 */
export interface CategorizationProvenance {
  readonly transactionId: string;
  readonly categoryId: string;
  readonly origin: CategorizationOrigin;
  /** The rule that decided the category; present iff `origin === 'rule'`. */
  readonly ruleId?: string;
  /** The previous provenance record this one replaced, when one existed. */
  readonly previous?: {
    readonly categoryId: string;
    readonly origin: CategorizationOrigin;
    readonly ruleId?: string;
  };
}

export interface CreateCategorizationProvenanceInput {
  readonly transactionId: string;
  readonly categoryId: string;
  readonly origin: CategorizationOrigin;
  readonly ruleId?: string;
  readonly previous?: {
    readonly categoryId: string;
    readonly origin: CategorizationOrigin;
    readonly ruleId?: string;
  };
}

/**
 * Constructs a {@link CategorizationProvenance}. A `rule` origin requires a
 * `ruleId`; a `manual` origin must not carry one.
 */
export function createCategorizationProvenance(
  input: CreateCategorizationProvenanceInput,
): CategorizationProvenance {
  if (typeof input.transactionId !== 'string' || input.transactionId.length === 0) {
    throw new InvalidCategorizationProvenanceError(
      'categorization provenance requires a non-empty transactionId',
    );
  }
  if (typeof input.categoryId !== 'string' || input.categoryId.length === 0) {
    throw new InvalidCategorizationProvenanceError(
      'categorization provenance requires a non-empty categoryId',
    );
  }
  if (input.origin !== 'manual' && input.origin !== 'rule') {
    throw new InvalidCategorizationProvenanceError(
      `categorization provenance origin must be 'manual' or 'rule' (got '${String(input.origin)}')`,
    );
  }
  if (input.origin === 'rule' && (typeof input.ruleId !== 'string' || input.ruleId.length === 0)) {
    throw new InvalidCategorizationProvenanceError(
      'rule-origin categorization provenance requires a non-empty ruleId',
    );
  }
  if (input.origin === 'manual' && input.ruleId !== undefined) {
    throw new InvalidCategorizationProvenanceError(
      'manual-origin categorization provenance must not carry a ruleId',
    );
  }
  const previous = input.previous;
  if (previous !== undefined) {
    if (
      typeof previous.categoryId !== 'string' ||
      previous.categoryId.length === 0 ||
      (previous.origin !== 'manual' && previous.origin !== 'rule')
    ) {
      throw new InvalidCategorizationProvenanceError(
        'categorization provenance previous record is malformed',
      );
    }
    if (previous.origin === 'rule' && (typeof previous.ruleId !== 'string' || previous.ruleId.length === 0)) {
      throw new InvalidCategorizationProvenanceError(
        'categorization provenance previous rule record requires a ruleId',
      );
    }
  }
  return {
    transactionId: input.transactionId,
    categoryId: input.categoryId,
    origin: input.origin,
    ...(input.ruleId !== undefined ? { ruleId: input.ruleId } : {}),
    ...(previous !== undefined
      ? {
          previous: {
            categoryId: previous.categoryId,
            origin: previous.origin,
            ...(previous.ruleId !== undefined ? { ruleId: previous.ruleId } : {}),
          },
        }
      : {}),
  };
}

/**
 * The provenance record produced by applying a rule proposal to a transaction
 * that already carries provenance `existing` (or none). Pure and
 * deterministic: identical inputs always yield the identical record.
 */
export function provenanceForRuleApplication(input: {
  readonly proposal: { readonly transactionId: string; readonly categoryId: string; readonly ruleId: string };
  readonly existing?: CategorizationProvenance;
}): CategorizationProvenance {
  return createCategorizationProvenance({
    transactionId: input.proposal.transactionId,
    categoryId: input.proposal.categoryId,
    origin: 'rule',
    ruleId: input.proposal.ruleId,
    ...(input.existing !== undefined
      ? {
          previous: {
            categoryId: input.existing.categoryId,
            origin: input.existing.origin,
            ...(input.existing.ruleId !== undefined ? { ruleId: input.existing.ruleId } : {}),
          },
        }
      : {}),
  });
}

/**
 * The provenance record produced by a manual categorization of a transaction
 * that already carries provenance `existing` (or none).
 */
export function provenanceForManualDecision(input: {
  readonly transactionId: string;
  readonly categoryId: string;
  readonly existing?: CategorizationProvenance;
}): CategorizationProvenance {
  return createCategorizationProvenance({
    transactionId: input.transactionId,
    categoryId: input.categoryId,
    origin: 'manual',
    ...(input.existing !== undefined
      ? {
          previous: {
            categoryId: input.existing.categoryId,
            origin: input.existing.origin,
            ...(input.existing.ruleId !== undefined ? { ruleId: input.existing.ruleId } : {}),
          },
        }
      : {}),
  });
}
