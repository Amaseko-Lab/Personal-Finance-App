/**
 * Ledger module — typed domain errors.
 *
 * The ledger rejects invalid financial state with a typed error so callers can
 * branch on the failure cause rather than parsing messages. Following the
 * product principle "no silent coercing of invalid financial state", these are
 * thrown (not corrected) wherever an invariant is violated. They carry a
 * machine `code` (no UI-format strings) so an application layer can map them to
 * user-facing copy later.
 */

/** Base class for every ledger-module error. */
export class LedgerError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/** Thrown when a canonical calendar date string is not a real ISO `YYYY-MM-DD` date. */
export class InvalidDateError extends LedgerError {
  constructor(message: string) {
    super(message, 'invalid_date');
  }
}

/** Thrown when an Account cannot be constructed (empty id/name, bad type). */
export class InvalidAccountError extends LedgerError {
  constructor(message: string) {
    super(message, 'invalid_account');
  }
}

/** Thrown when a Transaction violates an intra-record invariant (sign, kind, splits vs transfers). */
export class InvalidTransactionError extends LedgerError {
  constructor(message: string) {
    super(message, 'invalid_transaction');
  }
}

/** Thrown when split invariants are violated (sum != parent, currency mismatch, malformed split). */
export class InvalidSplitError extends LedgerError {
  constructor(message: string) {
    super(message, 'invalid_split');
  }
}

/** Thrown when a transfer relationship is malformed (not two legs, same account, amount mismatch…). */
export class InvalidTransferError extends LedgerError {
  constructor(message: string) {
    super(message, 'invalid_transfer');
  }
}

/** Thrown when two authoritative records share the same transaction id. */
export class DuplicateTransactionIdError extends LedgerError {
  constructor(id: string) {
    super(`duplicate transaction id '${id}' in the ledger`, 'duplicate_transaction_id');
  }
}

/** Thrown when two accounts share the same account id. */
export class DuplicateAccountIdError extends LedgerError {
  constructor(id: string) {
    super(`duplicate account id '${id}'`, 'duplicate_account_id');
  }
}

/** Thrown when a transaction references an account that is not in the ledger. */
export class UnknownAccountError extends LedgerError {
  constructor(accountId: string) {
    super(`transaction references unknown account '${accountId}'`, 'unknown_account');
  }
}

/** Thrown when currencies that must be compatible are not (txn vs account, or mixed-ledger). */
export class IncompatibleCurrencyError extends LedgerError {
  constructor(message: string) {
    super(message, 'incompatible_currency');
  }
}
/** Thrown when a transaction's note or receipt photo is not valid. */
export class InvalidAttachmentError extends LedgerError {
  constructor(message: string) {
    super(message, 'invalid_attachment');
  }
}
