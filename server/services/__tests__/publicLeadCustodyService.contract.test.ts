import { describe, expect, it } from 'vitest';
import {
  isEligiblePublicAgency,
  resolvePublicAgencyCustody,
  resolvePublicAgentProfileCustody,
  resolvePublicBrandOnlyCustody,
  resolvePublicDevelopmentCustody,
  resolvePublicPropertyCustody,
} from '../publicLeadCustodyService';

const activeAgent = {
  id: 33,
  userId: 70,
  agencyId: null,
  status: 'approved',
  isVerified: 1,
  hasActivePaidEntitlement: true,
  userRole: 'agent',
};

const verifiedAgency = {
  id: 44,
  isVerified: 1,
  name: 'Verified Agency',
  slug: 'verified-agency',
  hasActivePaidEntitlement: true,
};
const approvedDeveloper = {
  id: 7,
  userId: 70,
  status: 'approved',
  userRole: 'property_developer',
};

describe('publicLeadCustodyService contract', () => {
  it('routes an eligible public agent profile directly to that agent', () => {
    expect(resolvePublicAgentProfileCustody({ agent: activeAgent })).toMatchObject({
      supplyOrigin: 'customer_managed',
      leadCustody: 'verified_customer_recipient',
      recipientType: 'agent',
      recipientId: 33,
      agentId: 33,
      agencyId: null,
    });
  });

  it('does not route a public agent profile after its commercial entitlement ends', () => {
    expect(
      resolvePublicAgentProfileCustody({
        agent: { ...activeAgent, isVerified: 0, hasActivePaidEntitlement: false },
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });
  });

  it('does not let a verified/badged agent substitute identity for Launch Access', () => {
    expect(
      resolvePublicAgentProfileCustody({
        agent: { ...activeAgent, hasActivePaidEntitlement: false, isVerified: 1 },
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });
  });

  it('routes a current unbadged agency member through the agency entitlement from a direct profile', () => {
    expect(
      resolvePublicAgentProfileCustody({
        agent: {
          ...activeAgent,
          id: 34,
          agencyId: 44,
          isVerified: 0,
          hasActivePaidEntitlement: false,
          hasActiveAgencyEntitlement: true,
          hasCurrentMembership: true,
        },
      }),
    ).toMatchObject({
      leadCustody: 'verified_customer_recipient',
      recipientType: 'agent',
      recipientId: 34,
      agencyId: null,
    });
  });

  it('does not let an agency entitlement bypass a missing current membership on a direct profile', () => {
    expect(
      resolvePublicAgentProfileCustody({
        agent: {
          ...activeAgent,
          id: 34,
          agencyId: 44,
          isVerified: 0,
          hasActivePaidEntitlement: false,
          hasActiveAgencyEntitlement: true,
          hasCurrentMembership: false,
        },
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });
  });

  it('routes a standalone verified entitled agency enquiry to the agency CRM recipient', () => {
    expect(isEligiblePublicAgency(verifiedAgency)).toBe(true);
    expect(resolvePublicAgencyCustody(verifiedAgency)).toMatchObject({
      supplyOrigin: 'customer_managed',
      leadCustody: 'verified_customer_recipient',
      recipientType: 'agency',
      recipientId: 44,
      agencyId: 44,
      agentId: null,
      leadDeliveryMethod: 'crm_export',
    });
  });

  it('does not route an agency enquiry when verification or paid entitlement is missing', () => {
    expect(resolvePublicAgencyCustody({ ...verifiedAgency, isVerified: 0 })).toMatchObject({
      leadCustody: 'attention_required',
      recipientType: 'manual',
    });
    expect(
      resolvePublicAgencyCustody({
        ...verifiedAgency,
        hasActivePaidEntitlement: false,
      }),
    ).toMatchObject({
      leadCustody: 'attention_required',
      recipientType: 'manual',
    });
    expect(isEligiblePublicAgency(null)).toBe(false);
  });

  it('requires the same usable public identity as discovery and profiles for direct agency receipt', () => {
    expect(
      resolvePublicAgencyCustody({
        id: 44,
        isVerified: 1,
        hasActivePaidEntitlement: true,
      }),
    ).toMatchObject({
      leadCustody: 'attention_required',
      recipientType: 'manual',
    });
    expect(
      resolvePublicAgencyCustody({
        ...verifiedAgency,
        slug: '   ',
      }),
    ).toMatchObject({
      leadCustody: 'attention_required',
      recipientType: 'manual',
    });
  });

  it('routes an active direct agent to a verified customer recipient', () => {
    expect(
      resolvePublicPropertyCustody({
        propertyAgentId: 33,
        directAgent: activeAgent,
      }),
    ).toMatchObject({
      supplyOrigin: 'customer_managed',
      leadCustody: 'verified_customer_recipient',
      recipientType: 'agent',
      recipientId: 33,
    });
  });

  it('routes an approved solo agent with an active paid entitlement to a verified recipient', () => {
    expect(
      resolvePublicPropertyCustody({
        propertyAgentId: 34,
        directAgent: { ...activeAgent, id: 34, isVerified: 0, hasActivePaidEntitlement: true },
      }),
    ).toMatchObject({
      supplyOrigin: 'customer_managed',
      leadCustody: 'verified_customer_recipient',
      recipientType: 'agent',
      recipientId: 34,
      agentId: 34,
    });
  });

  it('routes an approved agency member through the agency entitlement without a personal plan or badge', () => {
    expect(
      resolvePublicPropertyCustody({
        propertyAgentId: 34,
        sourceListingAgencyId: 44,
        directAgent: {
          ...activeAgent,
          id: 34,
          agencyId: 44,
          isVerified: 0,
          hasActivePaidEntitlement: false,
          hasActiveAgencyEntitlement: true,
          hasCurrentMembership: true,
        },
        directAgentAgency: verifiedAgency,
        sourceAgency: verifiedAgency,
      }),
    ).toMatchObject({
      leadCustody: 'verified_customer_recipient',
      recipientType: 'agent',
      recipientId: 34,
      agencyId: 44,
    });
  });

  it('does not let an agency entitlement bypass a missing current membership', () => {
    expect(
      resolvePublicPropertyCustody({
        propertyAgentId: 34,
        sourceListingAgencyId: 44,
        directAgent: {
          ...activeAgent,
          id: 34,
          agencyId: 44,
          isVerified: 0,
          hasActivePaidEntitlement: false,
          hasActiveAgencyEntitlement: true,
          hasCurrentMembership: false,
        },
        directAgentAgency: verifiedAgency,
        sourceAgency: verifiedAgency,
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });
  });

  it('holds an approved solo agent without commercial entitlement for attention', () => {
    const resolution = resolvePublicPropertyCustody({
      propertyAgentId: 35,
      directAgent: {
        ...activeAgent,
        id: 35,
        isVerified: 0,
        hasActivePaidEntitlement: false,
      },
    });
    expect(resolution).toMatchObject({
      leadCustody: 'attention_required',
      recipientType: 'manual',
    });
    expect(resolution.reason).toContain('not an eligible active recipient');
  });

  it('does not let a paid entitlement bypass profile approval', () => {
    expect(
      resolvePublicPropertyCustody({
        propertyAgentId: 36,
        directAgent: {
          ...activeAgent,
          id: 36,
          status: 'pending',
          isVerified: 0,
          hasActivePaidEntitlement: true,
        },
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });
  });

  it('preserves assigned agent and verified agency attribution together', () => {
    expect(
      resolvePublicPropertyCustody({
        propertyAgentId: 33,
        directAgent: {
          ...activeAgent,
          agencyId: 44,
          hasActivePaidEntitlement: false,
          hasActiveAgencyEntitlement: true,
          hasCurrentMembership: true,
        },
        directAgentAgency: verifiedAgency,
      }),
    ).toMatchObject({
      recipientType: 'agent',
      recipientId: 33,
      agentId: 33,
      agencyId: 44,
      leadCustody: 'verified_customer_recipient',
    });
  });

  it('stops public enquiry delivery when an affiliated agent loses membership currency', () => {
    expect(
      resolvePublicPropertyCustody({
        propertyAgentId: 33,
        directAgent: {
          ...activeAgent,
          agencyId: 44,
          hasActivePaidEntitlement: false,
          hasActiveAgencyEntitlement: true,
          hasCurrentMembership: false,
        },
        directAgentAgency: verifiedAgency,
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });
  });

  it('holds an inactive direct agent assignment for attention', () => {
    expect(
      resolvePublicPropertyCustody({
        propertyAgentId: 33,
        directAgent: { ...activeAgent, status: 'suspended' },
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });
  });

  it('routes an agency-owned property when no direct agent is assigned', () => {
    expect(
      resolvePublicPropertyCustody({
        sourceListingAgencyId: 44,
        sourceAgency: verifiedAgency,
      }),
    ).toMatchObject({
      recipientType: 'agency',
      recipientId: 44,
      leadCustody: 'verified_customer_recipient',
    });
  });

  it('holds a direct agent whose agency conflicts with listing ownership', () => {
    expect(
      resolvePublicPropertyCustody({
        propertyAgentId: 33,
        sourceListingAgencyId: 55,
        directAgent: { ...activeAgent, agencyId: 44 },
        directAgentAgency: verifiedAgency,
        sourceAgency: { id: 55, isVerified: 1, hasActivePaidEntitlement: true },
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });
  });

  it('holds a direct agent when the listing has an agency but the agent relationship is missing', () => {
    expect(
      resolvePublicPropertyCustody({
        propertyAgentId: 33,
        ownerAgencyId: 44,
        directAgent: activeAgent,
        ownerAgency: verifiedAgency,
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });
  });

  it('routes a registered development only when developer and brand ownership agree', () => {
    expect(
      resolvePublicDevelopmentCustody({
        developerId: 7,
        developerBrandProfileId: 13,
        devOwnerType: 'developer',
        hasActiveCommercialEntitlement: true,
        developer: approvedDeveloper,
        brand: {
          id: 13,
          ownerType: 'developer',
          linkedDeveloperAccountId: 7,
          isVisible: 1,
          isSubscriber: 1,
        },
      }),
    ).toMatchObject({
      recipientType: 'developer',
      recipientId: 7,
      leadCustody: 'verified_customer_recipient',
    });
  });

  it('does not let legacy developer policy input bypass current Launch Access', () => {
    expect(
      resolvePublicDevelopmentCustody({
        developerId: 7,
        developerBrandProfileId: 13,
        devOwnerType: 'developer',
        hasActiveCommercialEntitlement: false,
        developer: approvedDeveloper,
        brand: {
          id: 13,
          ownerType: 'developer',
          linkedDeveloperAccountId: 7,
          isVisible: 1,
        },
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });
  });

  it('holds conflicting developer and brand ownership for attention', () => {
    expect(
      resolvePublicDevelopmentCustody({
        developerId: 7,
        developerBrandProfileId: 13,
        devOwnerType: 'developer',
        developer: approvedDeveloper,
        brand: {
          id: 13,
          ownerType: 'developer',
          linkedDeveloperAccountId: 8,
          isVisible: 1,
        },
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });
  });

  it('keeps platform-curated development and property supply in platform custody', () => {
    const brand = {
      id: 13,
      ownerType: 'platform',
      linkedDeveloperAccountId: null,
      isVisible: 1,
      isSubscriber: 0,
      sourceAttribution: 'Curated by Property Listify operations',
    };

    expect(
      resolvePublicDevelopmentCustody({
        developerBrandProfileId: 13,
        devOwnerType: 'platform',
        brand,
      }),
    ).toMatchObject({
      supplyOrigin: 'platform_curated',
      leadCustody: 'platform_managed',
      recipientId: null,
    });

    expect(
      resolvePublicPropertyCustody({
        developerBrandProfileId: 13,
        brand,
      }),
    ).toMatchObject({
      supplyOrigin: 'platform_curated',
      leadCustody: 'platform_managed',
      recipientId: null,
    });
  });

  it('does not route platform-curated property attribution to an active agent', () => {
    const platformBrand = {
      id: 13,
      ownerType: 'platform',
      linkedDeveloperAccountId: null,
      isVisible: 1,
      sourceAttribution: 'Curated by Property Listify operations',
    };

    expect(
      resolvePublicPropertyCustody({
        propertyAgentId: 33,
        developerBrandProfileId: 13,
        directAgent: activeAgent,
        brand: platformBrand,
      }),
    ).toMatchObject({
      supplyOrigin: 'platform_curated',
      leadCustody: 'attention_required',
      recipientType: 'manual',
      recipientId: null,
    });
  });

  it('holds missing or inactive customer recipients instead of guessing a public contact', () => {
    expect(
      resolvePublicBrandOnlyCustody({
        developerBrandProfileId: 13,
        brand: {
          id: 13,
          ownerType: 'developer',
          linkedDeveloperAccountId: 7,
          isVisible: 1,
        },
        developer: { ...approvedDeveloper, status: 'pending' },
      }),
    ).toMatchObject({
      leadCustody: 'attention_required',
      recipientType: 'manual',
      recipientId: null,
    });

    expect(
      resolvePublicDevelopmentCustody({
        developerId: 7,
        developerBrandProfileId: 13,
        devOwnerType: 'developer',
        developer: approvedDeveloper,
        brand: {
          id: 13,
          ownerType: 'developer',
          linkedDeveloperAccountId: 7,
          isVisible: 1,
        },
        brandReferenceInvalid: true,
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });

    expect(
      resolvePublicDevelopmentCustody({
        developerBrandProfileId: 13,
        devOwnerType: 'developer',
        brand: {
          id: 13,
          ownerType: 'developer',
          linkedDeveloperAccountId: null,
          isVisible: 1,
        },
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });

    expect(
      resolvePublicDevelopmentCustody({
        developerBrandProfileId: 13,
        devOwnerType: 'developer',
        brand: {
          id: 13,
          ownerType: 'platform',
          linkedDeveloperAccountId: null,
          isVisible: 1,
        },
      }),
    ).toMatchObject({ leadCustody: 'attention_required', recipientType: 'manual' });
  });
});
