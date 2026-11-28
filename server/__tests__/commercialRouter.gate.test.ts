import { describe, expect, it } from 'vitest';

import { commercialRouter } from '../commercialOfficeRouter';
import { COMMERCIAL_CANONICAL_ASSIGNMENT_BLOCKER } from '../../shared/commercial-domain';

const callerContext = (user?: { id: number; role: string }) =>
  ({ user, req: { headers: {} }, res: {}, requestId: 'commercial-gate-test' }) as any;

const PLACE = 'pl-place-01-000000000000000000000001';
const now = Date.now();
const draft = {
  asset: {
    mode: 'new' as const,
    assetKind: 'office_building' as const,
    name: 'Gate test building',
    canonicalPlaceId: PLACE,
    privateAddress: { streetName: 'Test Street' },
    coordinateSource: 'manual_confirmed' as const,
    confirmPhysicalLocation: true as const,
  },
  space: {
    spaceClass: 'office' as const,
    spaceKind: 'office_suite' as const,
    identifier: 'Suite 1',
    rentableAreaM2: 120,
  },
  availability: {
    availabilityState: 'available_confirmed' as const,
    confirmationSource: 'broker' as const,
    lastConfirmedAt: new Date(now).toISOString(),
    reconfirmationDueAt: new Date(now + 86_400_000).toISOString(),
    pricingMode: 'componentised' as const,
    vatTreatment: 'excluded' as const,
  },
  economics: [
    {
      componentCode: 'base_rent' as const,
      valueState: 'supplied' as const,
      chargeBasis: 'per_m2_month' as const,
      amountMinor: 15000,
      rangeMaximumMinor: null,
    },
  ],
  specifications: [],
  marketing: {
    title: 'A sufficiently long title',
    description: 'A sufficiently detailed Commercial description that is well over fifty characters.',
  },
};

describe('Commercial router gate (off outside the local preview)', () => {
  const agent = () => commercialRouter.createCaller(callerContext({ id: 7, role: 'agent' }));

  it('reports Commercial as off', async () => {
    const caller = commercialRouter.createCaller(callerContext());
    await expect(caller.status()).resolves.toEqual({ enabled: false });
  });

  it('refuses every authoring and lifecycle action while off', async () => {
    const caller = agent();
    const refused = { code: 'PRECONDITION_FAILED', message: COMMERCIAL_CANONICAL_ASSIGNMENT_BLOCKER };
    await expect(caller.createDraft(draft)).rejects.toMatchObject(refused);
    await expect(caller.myInventory()).rejects.toMatchObject(refused);
    await expect(caller.submit({ listingId: 1 })).rejects.toMatchObject(refused);
    await expect(
      caller.setAvailabilityStatus({ commercialAvailabilityId: 1, availabilityState: 'occupied' }),
    ).rejects.toMatchObject(refused);
    await expect(
      caller.attachMarketingMedia({ listingId: 1, uploadToken: 'token' }),
    ).rejects.toMatchObject(refused);
  });

  it('answers public search with nothing and detail with not-found while off', async () => {
    const caller = commercialRouter.createCaller(callerContext());
    await expect(caller.search({ canonicalPlaceId: PLACE })).resolves.toEqual([]);
    await expect(caller.detail({ slug: 'anything' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('requires a canonical place to search', async () => {
    const caller = commercialRouter.createCaller(callerContext());
    await expect(caller.search({ canonicalPlaceId: 'city:12' } as any)).rejects.toBeTruthy();
    await expect(caller.search({} as any)).rejects.toBeTruthy();
  });

  it('keeps review for super admins only and held while off', async () => {
    await expect(agent().reviewQueue()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const admin = commercialRouter.createCaller(callerContext({ id: 1, role: 'super_admin' }));
    await expect(admin.reviewQueue()).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
    await expect(admin.review({ listingId: 1, action: 'approve' })).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
    });
  });

  it('only suppliers author', async () => {
    const buyer = commercialRouter.createCaller(callerContext({ id: 9, role: 'visitor' }));
    await expect(buyer.createDraft(draft)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
