import { afterEach, describe, expect, it, vi } from 'vitest';

const authorityMock = vi.hoisted(() => ({
  target: null as null | { targetClass: string; host: string; port: string; local: boolean },
}));
vi.mock('../../_core/databaseAuthority/context', async importOriginal => {
  const original = await importOriginal<typeof import('../../_core/databaseAuthority/context')>();
  return {
    ...original,
    // Only the explicit pilot-gate tests set a target; everything else (for
    // example db-connection in CI) uses the real resolver unchanged.
    resolveDatabaseAuthority: ((...args: Parameters<typeof original.resolveDatabaseAuthority>) =>
      authorityMock.target
        ? { context: authorityMock.target }
        : original.resolveDatabaseAuthority(...args)) as typeof original.resolveDatabaseAuthority,
  };
});

import {
  getCommercialActivationStatus,
  getCommercialActivationOperatorStatus,
  initializeCommercialActivationPolicy,
  isCommercialActivationAvailable,
  isAnyPaidMvpLaunchAccessActivationAvailable,
  isLocationBillboardEnabled,
  requirePaidMvpOwnerAdmission,
  requirePaidMvpOwnerAdmissionForSettlement,
  resolveCommercialActivationConfiguration,
  requireCommercialActivation,
} from '../commercialActivationPolicy';
import { isPaidMvpLaunchAccessProductEnabled } from '../../../shared/commercialActivation';
import {
  getManualEftBankDetails,
  requestPaidLaunchAccessInvoice,
  requestAgencyCancellationAtPeriodEnd,
  reviewManualPayment,
  restoreAgencySubscription,
  startAgencyManualCheckout,
  submitAgencyPaymentProof,
  submitPaidLaunchAccessPaymentProof,
  updateSubscriptionLifecycle,
} from '../billingFoundationService';
import {
  claimBillingProviderEvent,
  completeBillingProviderEvent,
  failBillingProviderEvent,
  recordBillingProviderEvent,
} from '../billingProviderEventService';
import { getDeveloperPublicationAccess } from '../developerPublicationAccess';
import { activatePaidLaunchAccessForOwner } from '../planAccessService';

describe('commercial activation containment', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    initializeCommercialActivationPolicy();
  });

  it('is disabled for development and deployed runtimes', () => {
    expect(isCommercialActivationAvailable({ NODE_ENV: 'development' })).toBe(false);
    expect(isCommercialActivationAvailable({ NODE_ENV: 'production' })).toBe(false);
    expect(isCommercialActivationAvailable({ NODE_ENV: 'development', VITEST: 'true' })).toBe(
      false,
    );
    expect(isCommercialActivationAvailable({ NODE_ENV: 'production', VITEST: 'true' })).toBe(false);
    expect(getCommercialActivationStatus({ NODE_ENV: 'production' })).toMatchObject({
      mode: 'preparation_only',
      enabled: false,
      productAvailability: {
        agent_launch_access: false,
        agency_launch_access: false,
        developer_launch_access: false,
      },
    });
  });

  it('only permits paid-state fixtures in governed test runtimes', () => {
    expect(isCommercialActivationAvailable({ NODE_ENV: 'test', VITEST: 'true' })).toBe(true);
    expect(
      getCommercialActivationStatus({ NODE_ENV: 'test', VITEST: 'true' }).productAvailability,
    ).toEqual({
      agent_launch_access: true,
      agency_launch_access: true,
      developer_launch_access: true,
    });
    expect(isCommercialActivationAvailable({ NODE_ENV: 'test' })).toBe(false);
    expect(
      isCommercialActivationAvailable({
        NODE_ENV: 'test',
        APP_ENV: 'test',
        PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_FIXTURE: 'true',
        PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_PRODUCT_KEYS: 'agent_launch_access',
        DATABASE_AUTHORITY_PARENT_FINGERPRINT: 'owned-target',
        DATABASE_AUTHORITY_CORRELATION_ID: 'authority-run',
      }),
    ).toBe(true);
    expect(
      isCommercialActivationAvailable({
        NODE_ENV: 'test',
        APP_ENV: 'test',
        PROPERTY_LISTIFY_GOVERNED_SCENARIO_TEST_FIXTURE: 'true',
        DATABASE_AUTHORITY_PARENT_FINGERPRINT: 'owned-target',
        DATABASE_AUTHORITY_CORRELATION_ID: 'authority-run',
      }),
    ).toBe(false);
    expect(
      isCommercialActivationAvailable({
        NODE_ENV: 'test',
        APP_ENV: 'test',
        PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_FIXTURE: 'true',
      }),
    ).toBe(false);
    expect(
      isCommercialActivationAvailable({
        NODE_ENV: 'test',
        APP_ENV: 'test',
        PROPERTY_LISTIFY_GOVERNED_SCENARIO_TEST_FIXTURE: 'true',
      }),
    ).toBe(false);
    expect(
      isCommercialActivationAvailable({
        NODE_ENV: 'development',
        APP_ENV: 'test',
        PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_FIXTURE: 'true',
        DATABASE_AUTHORITY_PARENT_FINGERPRINT: 'owned-target',
        DATABASE_AUTHORITY_CORRELATION_ID: 'authority-run',
      }),
    ).toBe(false);
    expect(
      isCommercialActivationAvailable({
        NODE_ENV: 'production',
        APP_ENV: 'test',
        PROPERTY_LISTIFY_GOVERNED_SCENARIO_TEST_FIXTURE: 'true',
        DATABASE_AUTHORITY_PARENT_FINGERPRINT: 'owned-target',
        DATABASE_AUTHORITY_CORRELATION_ID: 'authority-run',
      }),
    ).toBe(false);
    expect(isCommercialActivationAvailable()).toBe(true);
  });

  it('limits a governed browser fixture to its explicit exact product key', () => {
    const agencyOnlyFixture = {
      NODE_ENV: 'test',
      APP_ENV: 'test',
      PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_FIXTURE: 'true',
      PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_PRODUCT_KEYS: 'agency_launch_access',
      DATABASE_AUTHORITY_PARENT_FINGERPRINT: 'owned-target',
      DATABASE_AUTHORITY_CORRELATION_ID: 'b05-agency-only',
    };

    expect(isCommercialActivationAvailable(agencyOnlyFixture, 'agency_launch_access')).toBe(true);
    expect(isCommercialActivationAvailable(agencyOnlyFixture, 'agent_launch_access')).toBe(false);
    expect(isCommercialActivationAvailable(agencyOnlyFixture, 'developer_launch_access')).toBe(
      false,
    );
    expect(getCommercialActivationStatus(agencyOnlyFixture).productAvailability).toEqual({
      agent_launch_access: false,
      agency_launch_access: true,
      developer_launch_access: false,
    });
  });

  it('keeps email-only browser fixtures in preparation mode without an explicit product selector', () => {
    const prepaymentEmailFixture = {
      NODE_ENV: 'test',
      APP_ENV: 'test',
      PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_FIXTURE: 'true',
      PROPERTY_LISTIFY_GOVERNED_B04_EMAIL_CAPTURE_PATH:
        '/tmp/property-listify-b04-prepayment-browser-email-capture.jsonl',
      DATABASE_AUTHORITY_PARENT_FINGERPRINT: 'owned-target',
      DATABASE_AUTHORITY_CORRELATION_ID: 'prepayment-email-only',
    };

    expect(isCommercialActivationAvailable(prepaymentEmailFixture)).toBe(false);
    expect(getCommercialActivationStatus(prepaymentEmailFixture)).toMatchObject({
      mode: 'preparation_only',
      enabled: false,
      productAvailability: {
        agent_launch_access: false,
        agency_launch_access: false,
        developer_launch_access: false,
      },
    });
  });

  it('rejects a malformed governed product selector', () => {
    const malformedFixture = {
      NODE_ENV: 'test',
      APP_ENV: 'test',
      PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_FIXTURE: 'true',
      PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_PRODUCT_KEYS: 'agency_launch_access,not_a_product',
      DATABASE_AUTHORITY_PARENT_FINGERPRINT: 'owned-target',
      DATABASE_AUTHORITY_CORRELATION_ID: 'b05-malformed-selector',
    };

    expect(() => isCommercialActivationAvailable(malformedFixture)).toThrow(/unknown/i);
  });

  it.each([
    ['unknown', 'agent_launch_access,unapproved_plan'],
    ['wildcard', '*'],
    ['duplicate', 'agent_launch_access,agent_launch_access'],
    ['empty component', 'agent_launch_access,,agency_launch_access'],
  ])('rejects a production activation list with a %s component', (_label, productKeys) => {
    expect(() =>
      resolveCommercialActivationConfiguration({
        NODE_ENV: 'production',
        APP_ENV: 'production',
        PAID_MVP_ENABLED_PRODUCT_KEYS: productKeys,
        PAID_MVP_RELEASE_ID: 'paid-mvp-rc-1',
        PAID_MVP_APPROVAL_REF: 'b16-approval-1',
      }),
    ).toThrow();
  });

  it('retains the full three product keys with release metadata in production', () => {
    const release = resolveCommercialActivationConfiguration({
      NODE_ENV: 'production',
      APP_ENV: 'production',
      PAID_MVP_ENABLED_PRODUCT_KEYS:
        'agent_launch_access,agency_launch_access,developer_launch_access',
      PAID_MVP_RELEASE_ID: 'paid-mvp-rc-1',
      PAID_MVP_APPROVAL_REF: 'b16-approval-1',
    });
    expect(release).toMatchObject({
      mode: 'paid_mvp_release',
      enabled: true,
      enabledProductKeys: [
        'agent_launch_access',
        'agency_launch_access',
        'developer_launch_access',
      ],
      releaseId: 'paid-mvp-rc-1',
      approvalRef: 'b16-approval-1',
    });
    expect(Object.isFrozen(release.enabledProductKeys)).toBe(true);
  });

  it('requires an exact persisted product for mutations in a production paid release', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv(
      'PAID_MVP_ENABLED_PRODUCT_KEYS',
      'agent_launch_access,agency_launch_access,developer_launch_access',
    );
    vi.stubEnv('PAID_MVP_RELEASE_ID', 'b03-containment-rc-1');
    vi.stubEnv('PAID_MVP_APPROVAL_REF', 'b03-review-1');
    vi.stubEnv('PAID_MVP_SALES_PAUSED', 'false');

    try {
      const configuration = initializeCommercialActivationPolicy();
      expect(configuration).toMatchObject({
        mode: 'paid_mvp_release',
        enabled: true,
        releaseId: 'b03-containment-rc-1',
        approvalRef: 'b03-review-1',
        salesPaused: false,
      });
      expect(isCommercialActivationAvailable()).toBe(true);
      for (const productKey of [
        'agent_launch_access',
        'agency_launch_access',
        'developer_launch_access',
      ] as const) {
        expect(() =>
          requireCommercialActivation('Approved product mutation', productKey),
        ).not.toThrow();
      }
      expect(() => requireCommercialActivation('Unbound persisted plan mutation')).toThrow(
        /approved persisted Paid MVP product and matching owner/i,
      );
      const unboundProduct = /approved persisted Paid MVP product and matching owner/i;
      await expect(
        recordBillingProviderEvent({
          provider: 'test-provider',
          providerEventId: 'b03-unbound-event',
          eventType: 'payment.succeeded',
          payload: {},
        }),
      ).rejects.toThrow(unboundProduct);
      await expect(claimBillingProviderEvent(1)).rejects.toThrow(unboundProduct);
      await expect(completeBillingProviderEvent(1, 'b03-claim', 'applied')).rejects.toThrow(
        unboundProduct,
      );
      await expect(failBillingProviderEvent(1, 'b03-claim', 'failed')).rejects.toThrow(
        unboundProduct,
      );
    } finally {
      vi.unstubAllEnvs();
      initializeCommercialActivationPolicy();
    }
  });

  it('does not treat client-like or customer-state fields as activation authority', () => {
    expect(
      isCommercialActivationAvailable({
        NODE_ENV: 'production',
        APP_ENV: 'production',
        enabled: true,
        productAvailability: {
          agent_launch_access: true,
          agency_launch_access: true,
          developer_launch_access: true,
          all: true,
        },
        customerDatabaseCommercialEnabled: true,
      } as any),
    ).toBe(false);
  });

  it('keeps release references in the super-admin status projection only', () => {
    const production = {
      NODE_ENV: 'production',
      APP_ENV: 'production',
      PAID_MVP_ENABLED_PRODUCT_KEYS:
        'agent_launch_access,agency_launch_access,developer_launch_access',
      PAID_MVP_RELEASE_ID: 'paid-mvp-rc-1',
      PAID_MVP_APPROVAL_REF: 'b16-approval-1',
      GITHUB_SHA: 'candidate-sha-1',
    };
    expect(getCommercialActivationOperatorStatus(production)).toEqual({
      status: 'valid',
      enabled: true,
      enabledProductKeys: [
        'agent_launch_access',
        'agency_launch_access',
        'developer_launch_access',
      ],
      releaseId: 'paid-mvp-rc-1',
      approvalRef: 'b16-approval-1',
      salesPaused: false,
      buildSha: 'candidate-sha-1',
    });
    expect(getCommercialActivationStatus(production)).not.toHaveProperty('releaseId');
    expect(getCommercialActivationStatus(production)).not.toHaveProperty('approvalRef');
  });

  describe('location billboard activation in production', () => {
    const base = {
      NODE_ENV: 'production',
      APP_ENV: 'production',
      PAID_MVP_RELEASE_ID: 'paid-mvp-rc-1',
      PAID_MVP_APPROVAL_REF: 'b16-approval-1',
    };
    const three = 'agent_launch_access,agency_launch_access,developer_launch_access';

    it('is off by default with no environment', () => {
      expect(isLocationBillboardEnabled({})).toBe(false);
      expect(isLocationBillboardEnabled({ NODE_ENV: 'production' })).toBe(false);
    });

    it('accepts location_billboard alone and reports Launch Access disabled', () => {
      const env = { ...base, PAID_MVP_ENABLED_PRODUCT_KEYS: 'location_billboard' };
      expect(resolveCommercialActivationConfiguration(env)).toMatchObject({
        mode: 'paid_mvp_release',
        enabledProductKeys: [],
        releaseId: 'paid-mvp-rc-1',
      });
      expect(isLocationBillboardEnabled(env)).toBe(true);
      expect(isCommercialActivationAvailable(env)).toBe(false);
      expect(isCommercialActivationAvailable(env, 'agent_launch_access')).toBe(false);
      expect(isAnyPaidMvpLaunchAccessActivationAvailable(env)).toBe(false);
      expect(() =>
        requirePaidMvpOwnerAdmission('Invoice requests', { ownerType: 'agent', ownerId: 1 }, env),
      ).toThrow(/./);
      expect(() =>
        requirePaidMvpOwnerAdmissionForSettlement({ ownerType: 'agent', ownerId: 1 }, env),
      ).toThrow(/./);
    });

    it('reports locationBillboardEnabled in the public status, separate from Launch Access', () => {
      expect(getCommercialActivationStatus({})).toMatchObject({ locationBillboardEnabled: false });
      const env = { ...base, PAID_MVP_ENABLED_PRODUCT_KEYS: 'location_billboard' };
      const status = getCommercialActivationStatus(env);
      expect(status.locationBillboardEnabled).toBe(true);
      expect(Object.values(status.productAvailability).every(value => value === false)).toBe(true);
    });

    it('admits Agent alone only with release authority and no other product', () => {
      const env = { ...base, PAID_MVP_ENABLED_PRODUCT_KEYS: 'agent_launch_access' };
      expect(getCommercialActivationStatus(env).productAvailability).toEqual({
        agent_launch_access: true, agency_launch_access: false, developer_launch_access: false,
      });
      expect(isLocationBillboardEnabled(env)).toBe(false);
      for (const key of ['PAID_MVP_RELEASE_ID', 'PAID_MVP_APPROVAL_REF']) {
        expect(() => resolveCommercialActivationConfiguration({ ...env, [key]: '' })).toThrow(key);
      }
    });

    it('accepts the three Launch Access keys with or without location_billboard', () => {
      const without = { ...base, PAID_MVP_ENABLED_PRODUCT_KEYS: three };
      const withBillboard = { ...base, PAID_MVP_ENABLED_PRODUCT_KEYS: `${three},location_billboard` };
      expect(isLocationBillboardEnabled(without)).toBe(false);
      expect(isLocationBillboardEnabled(withBillboard)).toBe(true);
      expect(resolveCommercialActivationConfiguration(withBillboard).enabledProductKeys).toEqual([
        'agent_launch_access',
        'agency_launch_access',
        'developer_launch_access',
      ]);
      expect(() =>
        requirePaidMvpOwnerAdmission('x', { ownerType: 'agent', ownerId: 1 }, withBillboard),
      ).not.toThrow();
    });

    it('rejects unapproved combinations of Launch Access keys, with or without location_billboard', () => {
      for (const list of [
        'agency_launch_access',
        'developer_launch_access',
        'agent_launch_access,location_billboard',
        'agent_launch_access,agency_launch_access,location_billboard',
      ]) {
        expect(() =>
          resolveCommercialActivationConfiguration({ ...base, PAID_MVP_ENABLED_PRODUCT_KEYS: list }),
        ).toThrow(/unsupported production/i);
      }
    });

    it('still requires release id and approval ref when only location_billboard is listed', () => {
      expect(() =>
        resolveCommercialActivationConfiguration({
          NODE_ENV: 'production',
          APP_ENV: 'production',
          PAID_MVP_ENABLED_PRODUCT_KEYS: 'location_billboard',
          PAID_MVP_APPROVAL_REF: 'b16-approval-1',
        }),
      ).toThrow(/RELEASE_ID/);
      expect(() =>
        resolveCommercialActivationConfiguration({
          NODE_ENV: 'production',
          APP_ENV: 'production',
          PAID_MVP_ENABLED_PRODUCT_KEYS: 'location_billboard',
          PAID_MVP_RELEASE_ID: 'paid-mvp-rc-1',
        }),
      ).toThrow(/APPROVAL_REF/);
      expect(
        isLocationBillboardEnabled({ NODE_ENV: 'production', APP_ENV: 'production', PAID_MVP_ENABLED_PRODUCT_KEYS: 'location_billboard' }),
      ).toBe(false);
    });

    it('refuses a Launch Access invoice request with billboard-only config', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('APP_ENV', 'production');
      vi.stubEnv('PAID_MVP_ENABLED_PRODUCT_KEYS', 'location_billboard');
      vi.stubEnv('PAID_MVP_RELEASE_ID', 'paid-mvp-rc-1');
      vi.stubEnv('PAID_MVP_APPROVAL_REF', 'b16-approval-1');
      initializeCommercialActivationPolicy();
      await expect(
        requestPaidLaunchAccessInvoice({ user: { id: 1, role: 'agent' } }),
      ).rejects.toThrow(/preparation-only onboarding/);
    });
  });

  it('rejects unsupported production subsets and missing release metadata', () => {
    expect(() =>
      resolveCommercialActivationConfiguration({
        NODE_ENV: 'production',
        APP_ENV: 'production',
        PAID_MVP_ENABLED_PRODUCT_KEYS: 'agency_launch_access,developer_launch_access',
        PAID_MVP_RELEASE_ID: 'paid-mvp-rc-1',
        PAID_MVP_APPROVAL_REF: 'b16-approval-1',
      }),
    ).toThrow(/unsupported production/i);
    expect(() =>
      resolveCommercialActivationConfiguration({
        NODE_ENV: 'staging',
        APP_ENV: 'staging',
        PAID_MVP_ENABLED_PRODUCT_KEYS: 'agent_launch_access',
        PAID_MVP_RELEASE_ID: 'paid-mvp-rc-1',
      }),
    ).toThrow(/APPROVAL_REF/);
    expect(() =>
      resolveCommercialActivationConfiguration({
        NODE_ENV: 'production',
        APP_ENV: 'production',
        PAID_MVP_RELEASE_ID: 'paid-mvp-rc-1',
        PAID_MVP_APPROVAL_REF: 'b16-approval-1',
      }),
    ).toThrow(/without an enabled product list/);
  });

  it('fails closed before a commercial mutation starts', () => {
    vi.stubEnv('NODE_ENV', 'development');
    initializeCommercialActivationPolicy();
    expect(() => requireCommercialActivation('Payment review')).toThrow(
      /preparation-only onboarding/,
    );
  });

  it('allows a future release decision to enable only its explicit paid-MVP product keys', () => {
    const boundedRelease = {
      mode: 'paid_mvp' as const,
      enabled: true,
      enabledProductKeys: ['agent_launch_access'] as const,
    };
    expect(isPaidMvpLaunchAccessProductEnabled('agent_launch_access', boundedRelease)).toBe(true);
    expect(isPaidMvpLaunchAccessProductEnabled('agency_launch_access', boundedRelease)).toBe(false);
    expect(isPaidMvpLaunchAccessProductEnabled('developer_launch_access', boundedRelease)).toBe(
      false,
    );
    expect(isPaidMvpLaunchAccessProductEnabled('land_launch_access', boundedRelease)).toBe(false);
    expect(isCommercialActivationAvailable({ NODE_ENV: 'production' })).toBe(false);
  });

  it('does not expose EFT account details while activation is disabled', () => {
    vi.stubEnv('NODE_ENV', 'development');
    initializeCommercialActivationPolicy();
    expect(getManualEftBankDetails()).toMatchObject({
      configured: false,
      canIssueInvoices: false,
      accountNumber: '',
    });
  });

  it('blocks invoice, proof, finance, entitlement, and provider paths before database work', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    initializeCommercialActivationPolicy();
    const expected = /preparation-only onboarding/;

    await expect(
      requestPaidLaunchAccessInvoice({ user: { id: 1, role: 'agent' } }),
    ).rejects.toThrow(expected);
    await expect(
      startAgencyManualCheckout({
        user: { id: 1, role: 'agency_admin', agencyId: 1 },
        planId: 1,
        billingCycle: 'monthly',
      }),
    ).rejects.toThrow(expected);
    await expect(
      submitPaidLaunchAccessPaymentProof({
        user: { id: 1, role: 'agent' },
        invoiceId: 1,
        amount: 100,
        file: {
          filename: 'proof.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1,
          contentBase64: 'AA==',
        },
      }),
    ).rejects.toThrow(expected);
    await expect(
      submitAgencyPaymentProof({
        user: { id: 1, role: 'agency_admin', agencyId: 1 },
        invoiceId: 1,
        amount: 100,
        file: {
          filename: 'proof.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1,
          contentBase64: 'AA==',
        },
      }),
    ).rejects.toThrow(expected);
    await expect(
      reviewManualPayment({
        actorUser: { id: 1, role: 'super_admin' },
        paymentId: 1,
        decision: 'approve',
      }),
    ).rejects.toThrow(expected);
    await expect(
      updateSubscriptionLifecycle({
        actorUser: { id: 1, role: 'super_admin' },
        subscriptionId: 1,
        status: 'active',
      }),
    ).rejects.toThrow(expected);
    await expect(
      requestAgencyCancellationAtPeriodEnd({ id: 1, role: 'agency_admin', agencyId: 1 }),
    ).rejects.toThrow(expected);
    await expect(
      restoreAgencySubscription({ id: 1, role: 'agency_admin', agencyId: 1 }),
    ).rejects.toThrow(expected);
    await expect(
      activatePaidLaunchAccessForOwner({
        ownerType: 'agent',
        ownerId: 1,
        planId: 1,
        verifiedPayment: { invoiceId: 1, paymentId: 1, amountMinor: 100, state: 'verified' },
      }),
    ).rejects.toThrow(expected);
    await expect(
      recordBillingProviderEvent({
        provider: 'test-provider',
        providerEventId: 'evt-1',
        eventType: 'payment.succeeded',
        payload: {},
      }),
    ).rejects.toThrow(expected);
    await expect(claimBillingProviderEvent(1)).rejects.toThrow(expected);
    await expect(completeBillingProviderEvent(1, 'claim-token', 'applied')).rejects.toThrow(
      expected,
    );
    await expect(failBillingProviderEvent(1, 'claim-token', 'failed')).rejects.toThrow(expected);
    await expect(getDeveloperPublicationAccess(1, { db: {} as any })).resolves.toMatchObject({
      eligible: false,
      reason: 'commercial_activation_unavailable',
    });
  });
});

describe('local preview pilot opt-in', () => {
  const KEYS = 'agent_launch_access,agency_launch_access,developer_launch_access';
  const pilot = {
    NODE_ENV: 'development',
    APP_ENV: 'development',
    PROPERTY_LISTIFY_LOCAL_PARITY_PREVIEW: '1',
    PROPERTY_LISTIFY_LOCAL_PARITY_PILOT: '1',
    PAID_MVP_ENABLED_PRODUCT_KEYS: KEYS,
    PAID_MVP_RELEASE_ID: 'local-parity-pilot',
    PAID_MVP_APPROVAL_REF: 'local-parity-only',
  };
  afterEach(() => {
    authorityMock.target = null;
  });
  const local = { targetClass: 'disposable-worktree', host: '127.0.0.1', port: '3307', local: true };

  it('honours the PAID_MVP keys in the gated local development preview', () => {
    authorityMock.target = local;
    expect(resolveCommercialActivationConfiguration(pilot)).toMatchObject({
      mode: 'paid_mvp_release',
      enabled: true,
      releaseId: 'local-parity-pilot',
    });
  });

  it('stays in preparation_only in development without the pilot opt-in or local target', () => {
    const noOptIn = { ...pilot, PROPERTY_LISTIFY_LOCAL_PARITY_PILOT: undefined };
    expect(resolveCommercialActivationConfiguration(noOptIn).mode).toBe('preparation_only');
    authorityMock.target = {
      targetClass: 'shared-remote',
      host: 'db.example.com',
      port: '3306',
      local: false,
    };
    expect(resolveCommercialActivationConfiguration(pilot).mode).toBe('preparation_only');
    // Unresolvable-target refusal is covered with an injected resolver in
    // server/_core/__tests__/localAuthOutbox.test.ts.
  });

  it('is refused in test: the opt-in grants nothing there', () => {
    authorityMock.target = local;
    const config = resolveCommercialActivationConfiguration({
      ...pilot,
      NODE_ENV: 'test',
      APP_ENV: 'test',
    });
    expect(config.mode).toBe('preparation_only');
    expect(config.enabled).toBe(false);
  });

  it('is refused in production: hosted rules still apply unchanged', () => {
    authorityMock.target = local;
    const base = { ...pilot, NODE_ENV: 'production', APP_ENV: 'production' };
    expect(() =>
      resolveCommercialActivationConfiguration({ ...base, PAID_MVP_ENABLED_PRODUCT_KEYS: 'agency_launch_access' }),
    ).toThrow(/unsupported production/i);
    expect(resolveCommercialActivationConfiguration({
      NODE_ENV: 'production',
      APP_ENV: 'production',
      PROPERTY_LISTIFY_LOCAL_PARITY_PREVIEW: '1',
      PROPERTY_LISTIFY_LOCAL_PARITY_PILOT: '1',
    }).mode).toBe('preparation_only');
  });
});
