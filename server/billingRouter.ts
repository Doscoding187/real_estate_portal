import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import {
  agencyAdminProcedure,
  protectedProcedure,
  publicProcedure,
  superAdminProcedure,
} from './_core/trpc';
import { getDb } from './db';
import { withInvoiceDescriptions } from './services/billingInvoiceDescriptions';
import {
  billableAccounts,
  billingInvoices,
  billingPayments,
  plans,
  subscriptions,
} from '../drizzle/schema';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  getAdminFinanceQueue,
  getAdminSubscriptions,
  getAgentBillingWorkspace,
  getAgencyBillingWorkspace,
  getBillingDocumentForUser,
  getDeveloperBillingWorkspace,
  getManualEftBankDetails,
  listBillingPlans,
  requestAgencyCancellationAtPeriodEnd,
  requestPaidLaunchAccessInvoice,
  requestDeveloperLaunchAccessInvoice,
  restoreAgencySubscription,
  reviewManualPayment,
  recordLaunchPaymentByReference,
  lookupLaunchInvoiceByReference,
  startAgencyManualCheckout,
  submitAgencyPaymentProof,
  submitPaidLaunchAccessPaymentProof,
  submitPaidLaunchAccessPaymentNotice,
  submitDeveloperPaymentProof,
  updateSubscriptionLifecycle,
  revokeLaunchAccess,
  recordEftRefund,
  MAX_PROOF_BASE64_CHARS,
  type BillingCycle,
  type CanonicalSubscriptionStatus,
  type PaymentState,
} from './services/billingFoundationService';
import {
  COMMERCIAL_AUDIENCES,
  getCommercialCatalog,
  type CommercialAudience,
} from './services/commercialCatalogService';
import { requireUser } from './_core/requireUser';
import { getCommercialActivationStatus } from './services/commercialActivationPolicy';
import { paidLegalAcceptanceSchema } from './services/legalAcceptancePolicy';

const billingCycleSchema = z.enum(['monthly', 'annual']);
const commercialAudienceSchema = z.enum(COMMERCIAL_AUDIENCES);

async function getAgencyBillableAccountId(db: Awaited<ReturnType<typeof getDb>>, agencyId: number) {
  if (!db) throw new Error('Database not available');
  const [account] = await db
    .select({ id: billableAccounts.id })
    .from(billableAccounts)
    .where(eq(billableAccounts.agencyId, agencyId))
    .limit(1);
  return account ? Number(account.id) : null;
}

const createCheckoutSessionSchema = z.object({
  legalAcceptance: paidLegalAcceptanceSchema.optional(),
  planId: z.number().int().positive(),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
  billingCycle: billingCycleSchema.default('monthly'),
  couponCode: z.string().optional(),
});

const startManualCheckoutSchema = z.object({
  legalAcceptance: paidLegalAcceptanceSchema.optional(),
  planId: z.number().int().positive(),
  billingCycle: billingCycleSchema.default('monthly'),
  couponCode: z.string().optional(),
});

const submitPaymentProofSchema = z.object({
  invoiceId: z.number().int().positive(),
  // Billing amounts are integer minor units (cents), never rounded rand
  // values. This keeps invoice/payment arithmetic exact at the API boundary.
  amount: z.number().int().positive().safe(),
  bankReference: z.string().max(120).optional(),
  payerName: z.string().max(160).optional(),
  paymentDate: z.string().optional(),
  notes: z.string().max(2000).optional(),
  file: z.object({
    filename: z.string().min(1).max(255),
    mimeType: z.string().min(1).max(120),
    sizeBytes: z.number().int().positive(),
    contentBase64: z.string().min(1).max(MAX_PROOF_BASE64_CHARS),
  }),
});

// Notifications carry no attachment and never verify received funds.
const submitPaymentNoticeSchema = z
  .object({
    invoiceId: z.number().int().positive(),
    requestId: z.string().uuid(),
    payerName: z.string().trim().min(1).max(160),
    paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();

const reviewPaymentSchema = z.object({
  paymentId: z.number().int().positive(),
  decision: z.enum([
    'approve',
    'reject',
    'request_correction',
    'partial_payment',
    'duplicate',
    'unmatched',
  ]),
  note: z.string().max(2000).optional(),
  verifiedAmount: z.number().int().positive().safe().optional(),
  bankPaymentReference: z.string().trim().min(1).max(120).optional(),
  overpaymentReconciled: z.boolean().optional(),
});

const lifecycleSchema = z.object({
  subscriptionId: z.number().int().positive(),
  status: z.enum([
    'trial',
    'pending_payment',
    'payment_under_review',
    'active',
    'past_due',
    'grace_period',
    'suspended',
    'cancelled',
    'expired',
  ]),
  periodEnd: z.string().nullable().optional(),
  graceEndsAt: z.string().nullable().optional(),
  note: z.string().max(2000).optional(),
});

function requireAgencyId(ctx: { user?: { agencyId?: number | null } | null }): number {
  const agencyId = ctx.user?.agencyId ?? null;
  if (!agencyId) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'User must belong to an agency' });
  }
  return Number(agencyId);
}

export const billingRouter = {
  commercialActivation: publicProcedure.query(() => getCommercialActivationStatus()),

  plans: publicProcedure
    .input(
      z.object({ segment: z.enum(['agent', 'agency', 'developer']).default('agency') }).optional(),
    )
    .query(async ({ input }) => listBillingPlans(input?.segment || 'agency')),

  /**
   * Read-only commercial catalog projection. This is the public commercial
   * authority; it deliberately does not provision subscriptions or start
   * checkout as part of a read.
   */
  commercialCatalog: publicProcedure
    .input(z.object({ audience: commercialAudienceSchema.optional() }).optional())
    .query(async ({ input }) =>
      getCommercialCatalog(input?.audience as CommercialAudience | undefined),
    ),

  bankDetails: protectedProcedure.query(() => getManualEftBankDetails()),

  workspace: agencyAdminProcedure.query(async ({ ctx }) => {
    return getAgencyBillingWorkspace(requireUser(ctx));
  }),

  developerWorkspace: protectedProcedure.query(async ({ ctx }) => {
    return getDeveloperBillingWorkspace(requireUser(ctx));
  }),

  agentWorkspace: protectedProcedure.query(async ({ ctx }) => {
    return getAgentBillingWorkspace(requireUser(ctx));
  }),

  requestLaunchAccessInvoice: protectedProcedure
    .input(
      z
        .object({
          planId: z.number().int().positive().optional(),
          legalAcceptance: paidLegalAcceptanceSchema.optional(),
        })
        .optional(),
    )
    .mutation(async ({ ctx, input }) =>
      requestPaidLaunchAccessInvoice({
        user: requireUser(ctx),
        planId: input?.planId,
        legalAcceptance: input?.legalAcceptance,
      }),
    ),

  requestDeveloperLaunchAccessInvoice: protectedProcedure
    .input(z.object({ legalAcceptance: paidLegalAcceptanceSchema.optional() }).optional())
    .mutation(async ({ ctx, input }) => {
      return requestDeveloperLaunchAccessInvoice({
        user: requireUser(ctx),
        legalAcceptance: input?.legalAcceptance,
      });
    }),

  submitDeveloperPaymentProof: protectedProcedure
    .input(submitPaymentProofSchema)
    .mutation(async ({ ctx, input }) =>
      submitDeveloperPaymentProof({
        user: requireUser(ctx),
        invoiceId: input.invoiceId,
        amount: Math.round(input.amount),
        bankReference: input.bankReference,
        payerName: input.payerName,
        paymentDate: input.paymentDate,
        notes: input.notes,
        file: input.file,
      }),
    ),

  submitLaunchAccessPaymentNotice: protectedProcedure
    .input(submitPaymentNoticeSchema)
    .mutation(async ({ ctx, input }) =>
      submitPaidLaunchAccessPaymentNotice({ ...input, user: requireUser(ctx) }),
    ),

  submitLaunchAccessPaymentProof: protectedProcedure
    .input(submitPaymentProofSchema)
    .mutation(async ({ ctx, input }) =>
      submitPaidLaunchAccessPaymentProof({
        user: requireUser(ctx),
        invoiceId: input.invoiceId,
        amount: Math.round(input.amount),
        bankReference: input.bankReference,
        payerName: input.payerName,
        paymentDate: input.paymentDate,
        notes: input.notes,
        file: input.file,
      }),
    ),

  startManualEftCheckout: agencyAdminProcedure
    .input(startManualCheckoutSchema)
    .mutation(async ({ ctx, input }) => {
      return startAgencyManualCheckout({
        user: requireUser(ctx),
        planId: input.planId,
        billingCycle: input.billingCycle as BillingCycle,
        couponCode: input.couponCode,
        legalAcceptance: input.legalAcceptance,
      });
    }),

  // Backwards-compatible name used by older agency onboarding/billing components.
  createCheckoutSession: agencyAdminProcedure
    .input(createCheckoutSessionSchema)
    .mutation(async ({ ctx, input }) => {
      const result = await startAgencyManualCheckout({
        user: requireUser(ctx),
        planId: input.planId,
        billingCycle: input.billingCycle as BillingCycle,
        couponCode: input.couponCode,
        legalAcceptance: input.legalAcceptance,
      });

      const url = input.successUrl
        ? `${input.successUrl}${input.successUrl.includes('?') ? '&' : '?'}invoiceId=${result.invoice.id}`
        : `/agency/billing?invoiceId=${result.invoice.id}`;

      return {
        sessionId: `manual_eft:${result.invoice.id}`,
        url,
        invoice: result.invoice,
        bankDetails: result.bankDetails,
      };
    }),

  submitPaymentProof: agencyAdminProcedure
    .input(submitPaymentProofSchema)
    .mutation(async ({ ctx, input }) =>
      submitAgencyPaymentProof({
        user: requireUser(ctx),
        invoiceId: input.invoiceId,
        amount: Math.round(input.amount),
        bankReference: input.bankReference,
        payerName: input.payerName,
        paymentDate: input.paymentDate,
        notes: input.notes,
        file: input.file,
      }),
    ),

  getProofDocument: protectedProcedure
    .input(z.object({ documentId: z.number().int().positive() }))
    .query(async ({ ctx, input }) =>
      getBillingDocumentForUser({ user: requireUser(ctx), documentId: input.documentId }),
    ),

  subscription: agencyAdminProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db)
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
    const agencyId = requireAgencyId(ctx);
    const billableAccountId = await getAgencyBillableAccountId(db, agencyId);
    if (!billableAccountId) return null;
    const [row] = await db
      .select({ subscription: subscriptions, plan: plans })
      .from(subscriptions)
      .leftJoin(plans, eq(subscriptions.planId, plans.id))
      .where(eq(subscriptions.billableAccountId, billableAccountId))
      .limit(1);
    return row
      ? {
          ...row.subscription,
          plan: row.plan,
        }
      : null;
  }),

  invoices: agencyAdminProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db)
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
    const agencyId = requireAgencyId(ctx);
    const billableAccountId = await getAgencyBillableAccountId(db, agencyId);
    if (!billableAccountId) return [];
    const rows = await db
      .select()
      .from(billingInvoices)
      .where(eq(billingInvoices.billableAccountId, billableAccountId))
      .orderBy(desc(billingInvoices.createdAt));
    return withInvoiceDescriptions<any>(db, rows);
  }),

  payments: agencyAdminProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db)
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
    const agencyId = requireAgencyId(ctx);
    const billableAccountId = await getAgencyBillableAccountId(db, agencyId);
    if (!billableAccountId) return [];
    return db
      .select()
      .from(billingPayments)
      .where(eq(billingPayments.billableAccountId, billableAccountId))
      .orderBy(desc(billingPayments.createdAt));
  }),

  paymentMethods: agencyAdminProcedure.query(async () => {
    return [
      {
        id: 'manual_eft',
        type: 'manual_eft',
        isDefault: true,
        label: 'Manual EFT',
        cardLast4: null,
        cardBrand: 'eft',
      },
    ];
  }),

  cancelSubscription: agencyAdminProcedure.mutation(async ({ ctx }) =>
    requestAgencyCancellationAtPeriodEnd(requireUser(ctx)),
  ),

  reactivateSubscription: agencyAdminProcedure.mutation(async ({ ctx }) =>
    restoreAgencySubscription(requireUser(ctx)),
  ),

  admin: {
    subscriptions: superAdminProcedure
      .input(z.object({
        status: z.enum(['trial', 'pending_payment', 'payment_under_review', 'active', 'grace_period', 'past_due', 'suspended', 'cancelled', 'expired']).optional(),
        limit: z.number().int().positive().max(100).default(50),
        offset: z.number().int().min(0).default(0),
      }))
      .query(({ input }) => getAdminSubscriptions(input)),

    plans: superAdminProcedure.query(async () => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      return db.select().from(plans).orderBy(plans.sortOrder);
    }),

    financeQueue: superAdminProcedure
      .input(
        z
          .object({
            status: z
              .enum([
                'submitted',
                'under_review',
                'verified',
                'rejected',
                'reversed',
                'refunded',
                'all',
              ])
              .default('under_review'),
            limit: z.number().int().positive().max(100).default(50),
            offset: z.number().int().min(0).default(0),
          })
          .optional(),
      )
      .query(async ({ input }) =>
        getAdminFinanceQueue({
          status: (input?.status || 'under_review') as PaymentState | 'all',
          limit: input?.limit,
          offset: input?.offset,
        }),
      ),

    reviewManualPayment: superAdminProcedure
      .input(reviewPaymentSchema)
      .mutation(async ({ ctx, input }) =>
        reviewManualPayment({
          actorUser: requireUser(ctx),
          paymentId: input.paymentId,
          decision: input.decision,
          note: input.note,
          verifiedAmount: input.verifiedAmount,
          bankPaymentReference: input.bankPaymentReference,
          overpaymentReconciled: input.overpaymentReconciled,
        }),
      ),

    lookupLaunchInvoiceByReference: superAdminProcedure
      .input(z.object({ paymentReference: z.string().trim().min(1).max(120) }))
      .query(async ({ ctx, input }) =>
        lookupLaunchInvoiceByReference({
          actorUser: requireUser(ctx),
          paymentReference: input.paymentReference,
        }),
      ),

    recordLaunchPaymentByReference: superAdminProcedure
      .input(
        z.object({
          paymentReference: z.string().trim().min(1).max(120),
          amountReceivedMinor: z.number().int().positive().safe(),
          paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          bankReference: z.string().trim().min(1).max(120).optional(),
        }),
      )
      .mutation(async ({ ctx, input }) =>
        recordLaunchPaymentByReference({
          actorUser: requireUser(ctx),
          paymentReference: input.paymentReference,
          amountReceivedMinor: input.amountReceivedMinor,
          paidOn: input.paidOn,
          bankReference: input.bankReference,
        }),
      ),

    updateSubscriptionLifecycle: superAdminProcedure
      .input(lifecycleSchema)
      .mutation(async ({ ctx, input }) =>
        updateSubscriptionLifecycle({
          actorUser: requireUser(ctx),
          subscriptionId: input.subscriptionId,
          status: input.status as CanonicalSubscriptionStatus,
          periodEnd: input.periodEnd,
          graceEndsAt: input.graceEndsAt,
          note: input.note,
        }),
      ),

    revokeLaunchAccess: superAdminProcedure
      .input(
        z.object({
          subscriptionId: z.number().int().positive(),
          reason: z.string().trim().min(1).max(2000),
        }),
      )
      .mutation(async ({ ctx, input }) =>
        revokeLaunchAccess({
          actorUser: requireUser(ctx),
          subscriptionId: input.subscriptionId,
          reason: input.reason,
        }),
      ),

    recordEftRefund: superAdminProcedure
      .input(
        z.object({
          paymentId: z.number().int().positive(),
          amountMinor: z.number().int().positive().safe(),
          refundedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          note: z.string().trim().min(1).max(2000),
        }),
      )
      .mutation(async ({ ctx, input }) =>
        recordEftRefund({
          actorUser: requireUser(ctx),
          paymentId: input.paymentId,
          amountMinor: input.amountMinor,
          refundedOn: input.refundedOn,
          note: input.note,
        }),
      ),

    proofDocument: superAdminProcedure
      .input(z.object({ documentId: z.number().int().positive() }))
      .query(async ({ ctx, input }) =>
        getBillingDocumentForUser({ user: requireUser(ctx), documentId: input.documentId }),
      ),

    billingOverview: superAdminProcedure.query(async () => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

      const [revenue] = await db
        .select({ total: sql<number>`COALESCE(SUM(${billingInvoices.amountPaid}), 0)` })
        .from(billingInvoices)
        .where(eq(billingInvoices.status, 'paid'));
      const [pendingPayments] = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(billingPayments)
        .where(
          and(
            eq(billingPayments.paymentMethod, 'manual_eft'),
            eq(billingPayments.state, 'under_review'),
          ),
        );
      const [activeSubscriptions] = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(subscriptions)
        .where(eq(subscriptions.status, 'active'));

      return {
        revenue: {
          total: Number(revenue?.total || 0) / 100,
          monthly: 0,
          mrr: 0,
        },
        subscriptions: {
          active: Number(activeSubscriptions?.count || 0),
          pendingManualEft: Number(pendingPayments?.count || 0),
        },
      };
    }),
  },
};
