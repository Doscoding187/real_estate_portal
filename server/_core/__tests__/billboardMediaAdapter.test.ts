import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ runtime: 'development', adapter: '' }));

vi.mock('../env', () => ({
  ENV: {
    get mediaStorageAdapter() {
      return state.adapter;
    },
    s3BucketName: '',
    awsRegion: '',
    cloudFrontUrl: '',
    mediaLocalStorageDir: '',
  },
}));
vi.mock('../runtimeBootstrap', () => ({ resolveAppRuntimeEnv: () => state.runtime }));

import {
  createBillboardMediaKey,
  getMediaStorageAdapter,
  isBillboardMediaKey,
  resolveMediaDeliveryUrl,
} from '../mediaStorage';

beforeEach(() => {
  state.runtime = 'development';
  state.adapter = '';
});

describe('billboard media storage adapter', () => {
  it('uses the local adapter only outside a deployed runtime, for billboard keys too', () => {
    expect(getMediaStorageAdapter()).toBe('local');
    const key = createBillboardMediaKey('image/png');
    expect(isBillboardMediaKey(key)).toBe(true);
    expect(resolveMediaDeliveryUrl(key)).toBe(
      `/api/local-media/object?key=${encodeURIComponent(key)}`,
    );
  });

  it('is inactive in production and staging: local media is never a deployed fallback', () => {
    for (const runtime of ['production', 'staging']) {
      state.runtime = runtime;
      state.adapter = 'local';
      expect(() => getMediaStorageAdapter()).toThrow(/local media is not permitted/);
      state.adapter = '';
      expect(() => getMediaStorageAdapter()).toThrow(/requires MEDIA_STORAGE_ADAPTER=s3/);
    }
  });
});
