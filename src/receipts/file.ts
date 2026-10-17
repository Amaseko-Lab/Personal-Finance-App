/**
 * A receipt file ready to send: a photo shrunk and re-saved as JPEG on this
 * device, or a PDF as chosen.
 *
 * Re-encoding a photo through a canvas keeps only its pixels, so the hidden
 * details a camera adds (EXIF metadata, including the GPS location) are not
 * sent. Shrinking the longest side to {@link MAX_IMAGE_SIDE} pixels keeps the
 * text legible while cutting upload size, cost and wait time.
 */

export type ReceiptFile =
  | { readonly kind: 'image'; readonly mediaType: 'image/jpeg'; readonly base64: string }
  | { readonly kind: 'pdf'; readonly mediaType: 'application/pdf'; readonly base64: string; /** The chosen file's real name, for showing on screen only; never put it in a request. */ readonly fileName: string };

/** The only file name a provider request ever carries for a PDF. The person's real name stays on this device. */
export const RECEIPT_PDF_REQUEST_FILE_NAME = 'receipt.pdf';

export const MAX_IMAGE_SIDE = 1600;
/** Larger photos are refused before decoding (phone photos are far smaller). */
export const MAX_IMAGE_FILE_BYTES = 30 * 1024 * 1024;
/** Kept well under the providers' request limits once base64-encoded. */
export const MAX_PDF_FILE_BYTES = 10 * 1024 * 1024;

export class ReceiptFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReceiptFileError';
  }
}

/** The size that fits within `max` on the longest side, never enlarging. */
export function fitWithin(width: number, height: number, max: number = MAX_IMAGE_SIDE): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

async function blobToBase64(blob: Blob): Promise<string> {
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}

/** Read a chosen file into a {@link ReceiptFile}. Browser only (uses a canvas for photos). */
export async function prepareReceiptFile(file: File): Promise<ReceiptFile> {
  if (isPdf(file)) {
    if (file.size > MAX_PDF_FILE_BYTES) throw new ReceiptFileError('This PDF is larger than 10 MB. Choose a smaller file or a photo of the receipt.');
    return { kind: 'pdf', mediaType: 'application/pdf', base64: await blobToBase64(file), fileName: file.name };
  }
  if (!file.type.startsWith('image/')) throw new ReceiptFileError('Choose a photo (JPEG, PNG or WebP) or a PDF.');
  if (file.size > MAX_IMAGE_FILE_BYTES) throw new ReceiptFileError('This image is too large. Choose a smaller photo.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ReceiptFileError('This image could not be read here. Try a JPEG or PNG photo, or a screenshot.');
  }
  try {
    const size = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (context === null) throw new ReceiptFileError('This browser cannot prepare the photo.');
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (blob === null) throw new ReceiptFileError('This browser cannot prepare the photo.');
    return { kind: 'image', mediaType: 'image/jpeg', base64: await blobToBase64(blob) };
  } finally {
    bitmap.close();
  }
}
