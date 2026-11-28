import { afterEach, describe, expect, it } from 'vitest';
import { isCommercialVerticalAvailable } from '@shared/commercialLaunchPolicy';
import { primeCommercialAvailability, setServerReportedCommercialEnabled } from '../commercialRuntime';

afterEach(() => setServerReportedCommercialEnabled(false));

describe('client commercial availability', () => {
  it('defaults to held', () => {
    expect(isCommercialVerticalAvailable()).toBe(false);
  });

  it('follows the server when it reports enabled', async () => {
    await primeCommercialAvailability(async () => ({ enabled: true }));
    expect(isCommercialVerticalAvailable()).toBe(true);
  });

  it('stays held when the server says off or the call fails', async () => {
    await primeCommercialAvailability(async () => ({ enabled: false }));
    expect(isCommercialVerticalAvailable()).toBe(false);
    await primeCommercialAvailability(async () => {
      throw new Error('down');
    });
    expect(isCommercialVerticalAvailable()).toBe(false);
  });
});
