/**
 * Categorization module — typed domain errors.
 *
 * Same contract as the ledger/goals error modules: failures are thrown (never
 * silently corrected) and carry a machine `code` an application layer can map
 * to user-facing copy later.
 */

/** Base class for every categorization-module error. */
export class CategorizationError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/** Thrown when a Category cannot be constructed (empty id/name). */
export class InvalidCategoryError extends CategorizationError {
  constructor(message: string) {
    super(message, 'invalid_category');
  }
}

/** Thrown when a categorization rule cannot be constructed or is misused. */
export class InvalidCategorizationRuleError extends CategorizationError {
  constructor(message: string) {
    super(message, 'invalid_categorization_rule');
  }
}

/** Thrown when a categorization provenance record cannot be constructed. */
export class InvalidCategorizationProvenanceError extends CategorizationError {
  constructor(message: string) {
    super(message, 'invalid_categorization_provenance');
  }
}
