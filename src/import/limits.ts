/**
 * File-size limits (roadmap Stage 20 hardening).
 *
 * Files are read whole into memory and parsed on the main thread, so an
 * accidental multi-hundred-megabyte file would freeze the tab. Limits are
 * checked before reading, generous for real use (a 10 MB CSV is roughly
 * 100 000 rows), and the message says what to do instead.
 */

export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_BACKUP_FILE_BYTES = 100 * 1024 * 1024;

export class FileTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FileTooLargeError';
  }
}

function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Throws {@link FileTooLargeError} when `file` is over `maxBytes`. */
export function assertFileSize(file: { readonly size: number }, maxBytes: number, advice: string): void {
  if (file.size > maxBytes) {
    throw new FileTooLargeError(`This file is ${megabytes(file.size)}; the limit is ${megabytes(maxBytes)}. ${advice}`);
  }
}
