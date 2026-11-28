import { describe, expect, it } from 'vitest';
import {
  isLocalParityCommercialActive,
  LOCAL_PARITY_COMMERCIAL_ENV,
} from '../localParityPreview';
import {
  COMMERCIAL_VERTICAL_LAUNCH_STATE,
  isCommercialVerticalAvailable,
} from '../../../shared/commercialLaunchPolicy';
import { isCommercialVerticalEnabled } from '../commercialRuntime';

const local = { targetClass: 'disposable-worktree', host: '127.0.0.1', port: '3307', local: true } as never;
const LOCAL = {
  NODE_ENV: 'development',
  APP_ENV: 'development',
  PROPERTY_LISTIFY_LOCAL_PARITY_PREVIEW: '1',
  [LOCAL_PARITY_COMMERCIAL_ENV]: '1',
} as Record<string, string | undefined>;

describe('commercial runtime gate', () => {
  it('keeps the committed policy off', () => {
    expect(COMMERCIAL_VERTICAL_LAUNCH_STATE.enabled).toBe(false);
  });

  it('is off under vitest/test', () => {
    expect(isCommercialVerticalEnabled()).toBe(false);
    expect(isCommercialVerticalAvailable()).toBe(false);
  });

  it('is off in production, hosted, test, and without the opt-in', () => {
    const target = () => local;
    expect(isLocalParityCommercialActive({ ...LOCAL, NODE_ENV: 'production' }, target)).toBe(false);
    expect(isLocalParityCommercialActive({ ...LOCAL, APP_ENV: 'production' }, target)).toBe(false);
    expect(isLocalParityCommercialActive({ ...LOCAL, VITEST: 'true' }, target)).toBe(false);
    expect(isLocalParityCommercialActive({ ...LOCAL, RAILWAY_ENVIRONMENT: 'prod' }, target)).toBe(false);
    expect(isLocalParityCommercialActive({ ...LOCAL, [LOCAL_PARITY_COMMERCIAL_ENV]: undefined }, target)).toBe(
      false,
    );
    expect(
      isLocalParityCommercialActive({ ...LOCAL, PROPERTY_LISTIFY_LOCAL_PARITY_PREVIEW: undefined }, target),
    ).toBe(false);
  });

  it('is on only with preview gate, local target and the commercial opt-in', () => {
    expect(isLocalParityCommercialActive(LOCAL, () => local)).toBe(true);
    expect(isLocalParityCommercialActive(LOCAL, () => null)).toBe(false);
  });
});
