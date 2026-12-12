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

/** Pixel size read from the file header; null when it cannot be determined. */
export function readImageDimensions(
  mimeType: string,
  bytes: Buffer,
): { width: number; height: number } | null {
  try {
    if (mimeType === 'image/png' && bytes.length >= 24) {
      return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    }
    if (mimeType === 'image/jpeg') {
      let offset = 2;
      while (offset + 9 < bytes.length) {
        if (bytes[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = bytes[offset + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          offset += 2;
          continue;
        }
        const length = bytes.readUInt16BE(offset + 2);
        const isFrame =
          marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
        if (isFrame) {
          return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
        }
        offset += 2 + length;
      }
      return null;
    }
    if (mimeType === 'image/webp' && bytes.length >= 30) {
      const chunk = bytes.subarray(12, 16).toString('ascii');
      if (chunk === 'VP8X') {
        return {
          width: 1 + bytes.readUIntLE(24, 3),
          height: 1 + bytes.readUIntLE(27, 3),
        };
      }
      if (chunk === 'VP8 ') {
        return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
      }
      if (chunk === 'VP8L') {
        const bits = bytes.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export type BillboardImageKind = 'desktop' | 'mobile' | 'any';

/** Desktop 16:5 (min width 1200), mobile 4:5 (min width 720); ratio tolerance 5%. */
export const BILLBOARD_IMAGE_SPECS = {
  desktop: { ratio: 16 / 5, minWidth: 1200, label: '1600 x 500 px (16:5)' },
  mobile: { ratio: 4 / 5, minWidth: 720, label: '1080 x 1350 px (4:5)' },
} as const;
export const BILLBOARD_RATIO_TOLERANCE = 0.05;

export function assertBillboardImageDimensions(
  kind: BillboardImageKind,
  dimensions: { width: number; height: number } | null,
) {
  if (kind === 'any') return;
  const spec = BILLBOARD_IMAGE_SPECS[kind];
  if (!dimensions || dimensions.width <= 0 || dimensions.height <= 0) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'We could not read the image size. Use a standard JPEG, PNG or WebP file.',
    });
  }
  const ratio = dimensions.width / dimensions.height;
  if (Math.abs(ratio - spec.ratio) / spec.ratio > BILLBOARD_RATIO_TOLERANCE) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `The ${kind} image must be ${spec.label}. Yours is ${dimensions.width} x ${dimensions.height} px.`,
    });
  }
  if (dimensions.width < spec.minWidth) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `The ${kind} image must be at least ${spec.minWidth} px wide.`,
    });
  }
}

/**
 * Upload of one billboard image. `kind` checks the size for the advertiser
 * workspace ('desktop' 16:5, 'mobile' 4:5); 'any' (the operator override) does not.
 * Returns only the storage key; the render URL is always derived server-side
 * from a key this function produced.
 */
export async function uploadBillboardImage(input: {
  mimeType: string;
  sizeBytes: number;
  contentBase64: string;
  kind?: BillboardImageKind;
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

  assertBillboardImageDimensions(input.kind ?? 'any', readImageDimensions(mimeType, buffer));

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
