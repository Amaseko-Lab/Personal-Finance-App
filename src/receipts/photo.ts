/**
 * A receipt photo kept with a transaction on this device.
 *
 * The chosen picture is redrawn through a canvas and saved as JPEG, so only
 * its pixels are kept (no EXIF metadata, no GPS location), and shrunk until it
 * fits the stored limit. Backups carry the photo, so it is kept small.
 */

import { MAX_RECEIPT_BYTES, type ReceiptPhoto } from '../domain/ledger';
import { MAX_IMAGE_FILE_BYTES, ReceiptFileError, fitWithin } from './file';

/** The longest side tried first, then smaller sizes, until the photo fits. */
const PHOTO_SIDES = [1280, 1024, 800, 640] as const;
const PHOTO_QUALITY = 0.7;
/** Aim a little under the stored limit so a photo never fails to save. */
const PHOTO_TARGET_BYTES = Math.floor(MAX_RECEIPT_BYTES * 0.9);

/** Shrink a chosen picture into a {@link ReceiptPhoto}. Browser only. */
export async function shrinkReceiptPhoto(file: File): Promise<ReceiptPhoto> {
  if (!file.type.startsWith('image/')) throw new ReceiptFileError('Choose a photo (JPEG, PNG or WebP).');
  if (file.size > MAX_IMAGE_FILE_BYTES) throw new ReceiptFileError('This photo is too large. Choose a smaller one.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ReceiptFileError('This photo could not be read here. Try a JPEG or PNG photo, or a screenshot.');
  }
  try {
    for (const side of PHOTO_SIDES) {
      const size = fitWithin(bitmap.width, bitmap.height, side);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext('2d');
      if (context === null) throw new ReceiptFileError('This browser cannot prepare the photo.');
      context.drawImage(bitmap, 0, 0, size.width, size.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', PHOTO_QUALITY));
      if (blob === null) throw new ReceiptFileError('This browser cannot prepare the photo.');
      if (blob.size > 0 && blob.size <= PHOTO_TARGET_BYTES) {
        return { mime: 'image/jpeg', data: new Uint8Array(await blob.arrayBuffer()) };
      }
    }
    throw new ReceiptFileError('This photo is too detailed to keep. Try a closer, simpler shot of the receipt.');
  } finally {
    bitmap.close();
  }
}

/** A short-lived address that shows a stored photo in an image tag. Revoke it when done. */
export function receiptPhotoUrl(photo: ReceiptPhoto): string {
  // Copy into a fresh ArrayBuffer so the Blob never holds a SharedArrayBuffer view.
  const copy = new Uint8Array(photo.data.byteLength);
  copy.set(photo.data);
  return URL.createObjectURL(new Blob([copy.buffer], { type: photo.mime }));
}
