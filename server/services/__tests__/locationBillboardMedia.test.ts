import { describe, expect, it, vi } from 'vitest';

vi.mock('../../_core/mediaStorage', async importOriginal => {
  const original = await importOriginal<typeof import('../../_core/mediaStorage')>();
  return {
    ...original,
    getMediaStorageAdapter: () => 'local' as const,
    writeLocalMediaObject: vi.fn(async () => ({ contentLength: 1 })),
  };
});

import {
  BILLBOARD_IMAGE_MAX_BYTES,
  resolveBillboardImageUrl,
  uploadBillboardImage,
} from '../locationBillboardMedia';
import { isBillboardMediaKey } from '../../_core/mediaStorage';

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(16),
]);
const upload = (mimeType: string, buffer: Buffer) =>
  uploadBillboardImage({
    mimeType,
    sizeBytes: buffer.length,
    contentBase64: buffer.toString('base64'),
  });

describe('billboard image upload', () => {
  it('stores a valid image under a server-generated key', async () => {
    const { key } = await upload('image/png', png);
    expect(isBillboardMediaKey(key)).toBe(true);
    expect(key).toMatch(/^properties\/billboard\/\d+-[0-9a-f-]{36}\.png$/);
  });

  it.each(['image/gif', 'image/svg+xml', 'application/pdf', 'text/html'])(
    'rejects %s',
    async type => {
      await expect(upload(type, png)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    },
  );

  it('rejects content that does not match the declared type', async () => {
    await expect(upload('image/jpeg', png)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(upload('image/png', Buffer.from('<svg onload=alert(1)>'))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('rejects over 5 MB and a size that disagrees with the bytes', async () => {
    const big = Buffer.concat([png, Buffer.alloc(BILLBOARD_IMAGE_MAX_BYTES)]);
    await expect(upload('image/png', big)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      uploadBillboardImage({
        mimeType: 'image/png',
        sizeBytes: 3,
        contentBase64: png.toString('base64'),
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('billboard image keys', () => {
  it('only accepts keys from the upload path; derived URLs are never taken from client strings', () => {
    for (const bad of [
      'https://evil.example/x.png',
      'properties/123/1-3f2b8c1e-1111-4222-8333-444455556666.png',
      'properties/billboard/../../etc/passwd',
      'properties/billboard/1-x.png',
      '',
      undefined,
    ]) {
      expect(isBillboardMediaKey(bad)).toBe(false);
      expect(resolveBillboardImageUrl(bad)).toBeNull();
    }
    const key = 'properties/billboard/1760000000000-3f2b8c1e-1111-4222-8333-444455556666.webp';
    expect(isBillboardMediaKey(key)).toBe(true);
    expect(resolveBillboardImageUrl(key)).toContain(encodeURIComponent(key));
  });
});
