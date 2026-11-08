/**
 * The download boundary.
 *
 * The only place in the application that touches a Blob, an object URL or a
 * synthetic anchor click. It stays in the application layer (never `src/domain`,
 * never `src/store`) and it is injectable, so a jsdom test can assert the exact
 * filename and payload without a real browser download.
 *
 * In the Android app the WebView drops web downloads, so the file goes through
 * the native FileSave plugin (android/.../FileSavePlugin.java) instead, which
 * opens Android's "Save to" screen. That path is async and rejects when the
 * person cancels, so callers await it before reporting a saved file.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';

/** Performs the user-visible download (injectable for tests). */
export type DownloadAction = (filename: string, text: string, mimeType?: string) => void | Promise<void>;

interface FileSavePlugin {
  save(options: { filename: string; text: string; mimeType: string }): Promise<void>;
}

const fileSave = registerPlugin<FileSavePlugin>('FileSave');

/** Download `text` as a file named `filename` (application/json by default). */
export async function downloadTextFile(
  filename: string,
  text: string,
  mimeType = 'application/json',
): Promise<void> {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      await fileSave.save({ filename, text, mimeType });
    } catch (caught) {
      // The plugin's messages are plain and written for the person; anything else is not.
      const code = (caught as { code?: unknown } | null)?.code;
      throw new Error(code === 'CANCELLED' ? 'The file was not saved.' : 'The file could not be saved.');
    }
    return;
  }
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
