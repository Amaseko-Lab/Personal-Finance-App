/**
 * Formula-looking user or identifier text stays intact in the ledger but gains
 * an apostrophe in CSV, which common spreadsheets interpret as literal text.
 */
export function spreadsheetSafeText(value: string): string {
  return /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value;
}
