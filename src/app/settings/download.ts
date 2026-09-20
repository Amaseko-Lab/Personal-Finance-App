/**
 * The download boundary.
 *
 * The only place in the application that touches a Blob, an object URL or a
 * synthetic anchor click. It stays in the application layer (never `src/domain`,
 * never `src/store`) and it is injectable, so a jsdom test can assert the exact
 * filename and payload without a real browser download.
 */

/** Performs the user-visible download (injectable for tests). */
export type DownloadAction = (filename: string, text: string, mimeType?: string) => void;

/** Download `text` as a file named `filename` (application/json by default). */
export function downloadTextFile(
  filename: string,
  text: string,
  mimeType = 'application/json',
): void {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}