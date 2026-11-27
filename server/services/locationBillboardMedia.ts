import { TRPCError } from '@trpc/server';
import {
  createBillboardMediaKey,
  getMediaStorageAdapter,
  isBillboardMediaKey,
  resolveMediaDeliveryUrl,
  writeLocalMediaObject,
} from '../_core/mediaStorage';

export const BILLBOARD_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const BILLBOARD_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const BILLBOARD_IMAGE_MAX_BASE64_CHARS = Math.ceil(BILLBOARD_IMAGE_MAX_BYTES / 3) * 4;

function hasMatchingMagicBytes(mimeType: string, bytes: Buffer): boolean {
  if (mimeType === 'image/jpeg')
    return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mimeType === 'image/png') {
    return (
      bytes.length > 8 &&
      bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    );
  }
  if (mimeType === 'image/webp') {
    return (
      bytes.length > 12 &&
      bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
      bytes.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

/**
 * Operator upload of one billboard image. Returns only the storage key; the
 * render URL is always derived server-side from a key this function produced.
 */
export async function uploadBillboardImage(input: {
  mimeType: string;
  sizeBytes: number;
  contentBase64: string;
}): Promise<{ key: string }> {
  const mimeType = input.mimeType.trim().toLowerCase();
  if (!(BILLBOARD_IMAGE_MIME_TYPES as readonly string[]).includes(mimeType)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Billboard images must be JPEG, PNG or WebP.',
    });
  }
  if (input.sizeBytes <= 0 || input.sizeBytes > BILLBOARD_IMAGE_MAX_BYTES) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Billboard images must be 5 MB or smaller.',
    });
  }
  if (input.contentBase64.length > BILLBOARD_IMAGE_MAX_BASE64_CHARS) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Billboard images must be 5 MB or smaller.',
    });
  }
  const buffer = Buffer.from(input.contentBase64, 'base64');
  if (buffer.length !== input.sizeBytes || buffer.length > BILLBOARD_IMAGE_MAX_BYTES) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Image size does not match the upload.' });
  }
  if (!hasMatchingMagicBytes(mimeType, buffer)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'The file content does not match its image type.',
    });
  }

  const key = createBillboardMediaKey(mimeType);
  if (getMediaStorageAdapter() === 'local') {
    await writeLocalMediaObject(
      key,
      mimeType,
      (async function* () {
        yield buffer;
      })(),
      BILLBOARD_IMAGE_MAX_BYTES,
    );
  } else {
    const { putServerMediaObject } = await import('../_core/imageUpload');
    await putServerMediaObject(key, buffer, mimeType);
  }
  return { key };
}

/** Public render URL for a stored billboard image key; null for anything else. */
export function resolveBillboardImageUrl(key: unknown): string | null {
  if (!isBillboardMediaKey(key)) return null;
  try {
    return resolveMediaDeliveryUrl(key);
  } catch {
    return null;
  }
}
