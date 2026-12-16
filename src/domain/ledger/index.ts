/**
 * Ledger module — the Stage 1B authoritative transaction & ledger semantics.
 *
 * Pure, framework-independent TypeScript with **no React**, **no DOM**, **no
 * database**, and **no floating point** for money. It builds on the `Money`
 * primitive (`src/domain/money`) and implements the transaction/account model,
 * account-balance and net-worth derivation, transfer semantics, split
 * reconciliation, and the reporting queries. It runs under Vitest in a plain
 * Node environment.
 */
export type { Account, AccountType, CreateAccountInput } from './account';
export { createAccount } from './account';

export type {
  Transaction,
  TransactionKind,
  TransactionStatus,
  TransactionSplit,
  CreateTransactionInput,
} from './transaction';
export { createTransaction } from './transaction';

export type { CalendarDate } from './calendar-date';
export { calendarDate, compareCalendarDates, daysBetween } from './calendar-date';

export type { TransferPair } from './ledger';
export { Ledger } from './ledger';

export {
  LedgerError,
  InvalidDateError,
  InvalidAccountError,
  InvalidTransactionError,
  InvalidSplitError,
  InvalidTransferError,
  DuplicateTransactionIdError,
  DuplicateAccountIdError,
  UnknownAccountError,
  IncompatibleCurrencyError,
  InvalidAttachmentError,
} from './errors';

export type { CreateTransactionAttachmentInput, ReceiptMime, ReceiptPhoto, TransactionAttachment } from './attachment';
export { createTransactionAttachment, isReceiptMime, MAX_NOTE_LENGTH, MAX_RECEIPT_BYTES, RECEIPT_MIME_TYPES } from './attachment';