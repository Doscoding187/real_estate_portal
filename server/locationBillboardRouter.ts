import { z } from 'zod';
import { protectedProcedure, publicProcedure, router, superAdminProcedure } from './_core/trpc';
import { requireUser } from './_core/requireUser';
import { PLACE_ID_REGEX } from '../shared/placeAuthority';
import { isLocationBillboardEnabled } from './services/commercialActivationPolicy';
import {
  LOCATION_BILLBOARD_ADVERTISER_CATEGORIES,
  activateCampaign,
  approveAdvertiser,
  approveCreative,
  cancelCampaign,
  createAdvertiser,
  createDraft,
  endCampaign,
  getCampaignReport,
  getDeliverableCampaign,
  getMyCampaign,
  getMyCampaignReport,
  issueInvoice,
  listAdvertisers,
  listCampaignsForOperator,
  listMyCampaigns,
  listSlots,
  pauseCampaign,
  quoteCampaign,
  rejectAdvertiser,
  rejectCreative,
  resumeCampaign,
  scheduleCampaign,
  setCreative,
  setSlotEnabled,
  suspendAdvertiser,
  toPublicBillboard,
} from './services/locationBillboardService';
import {
  BILLBOARD_IMAGE_MAX_BASE64_CHARS,
  uploadBillboardImage,
} from './services/locationBillboardMedia';
import {
  MAX_PROOF_BASE64_CHARS,
  getManualEftBankDetails,
  submitLocationBillboardPaymentProof,
} from './services/billingFoundationService';

const placeId = z.string().trim().regex(PLACE_ID_REGEX);
const id = z.number().int().positive();
const isoDate = z
  .string()
  .datetime({ offset: true })
  .transform(value => new Date(value));

const creativeSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('artwork'),
      imageKey: z.string().min(1).max(255),
      altText: z.string().max(200),
    })
    .strict(),
  z
    .object({
      type: z.literal('structured'),
      headline: z.string().trim().min(1).max(70),
      body: z.string().trim().min(1).max(160),
      ctaLabel: z.string().trim().min(1).max(30),
      imageKey: z.string().min(1).max(255).nullish(),
    })
    .strict(),
]);

const admin = router({
  /** Read-only: lets the operator checklist show whether the product key is on. */
  status: superAdminProcedure.query(() => ({ productEnabled: isLocationBillboardEnabled() })),
  listAdvertisers: superAdminProcedure.query(({ ctx }) =>
    listAdvertisers({ actor: requireUser(ctx) }),
  ),
  createAdvertiser: superAdminProcedure
    .input(
      z
        .object({
          businessName: z.string().min(1).max(255),
          category: z.enum(LOCATION_BILLBOARD_ADVERTISER_CATEGORIES),
          userId: id.optional(),
          email: z.string().email().max(320).optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) => createAdvertiser({ actor: requireUser(ctx), ...input })),
  approveAdvertiser: superAdminProcedure
    .input(z.object({ advertiserId: id }).strict())
    .mutation(({ ctx, input }) => approveAdvertiser({ actor: requireUser(ctx), ...input })),
  suspendAdvertiser: superAdminProcedure
    .input(z.object({ advertiserId: id, reason: z.string().min(1).max(1000) }).strict())
    .mutation(({ ctx, input }) => suspendAdvertiser({ actor: requireUser(ctx), ...input })),
  rejectAdvertiser: superAdminProcedure
    .input(z.object({ advertiserId: id, reason: z.string().min(1).max(1000) }).strict())
    .mutation(({ ctx, input }) => rejectAdvertiser({ actor: requireUser(ctx), ...input })),

  listSlots: superAdminProcedure.query(({ ctx }) => listSlots({ actor: requireUser(ctx) })),
  setSlotEnabled: superAdminProcedure
    .input(z.object({ canonicalPlaceId: placeId, enabled: z.boolean() }).strict())
    .mutation(({ ctx, input }) => setSlotEnabled({ actor: requireUser(ctx), ...input })),

  listCampaigns: superAdminProcedure.query(({ ctx }) =>
    listCampaignsForOperator({ actor: requireUser(ctx) }),
  ),
  createDraft: superAdminProcedure
    .input(z.object({ advertiserId: id, canonicalPlaceId: placeId, startsAt: isoDate }).strict())
    .mutation(({ ctx, input }) =>
      createDraft({
        actor: requireUser(ctx),
        advertiserId: input.advertiserId,
        canonicalPlaceId: input.canonicalPlaceId,
        startsAt: input.startsAt,
      }),
    ),
  quote: superAdminProcedure
    .input(
      z
        .object({
          campaignId: id,
          amountCents: z.number().int().positive().safe(),
          quoteExpiresAt: isoDate,
        })
        .strict(),
    )
    .mutation(({ ctx, input }) => quoteCampaign({ actor: requireUser(ctx), ...input })),
  issueInvoice: superAdminProcedure
    .input(z.object({ campaignId: id }).strict())
    .mutation(({ ctx, input }) => issueInvoice({ actor: requireUser(ctx), ...input })),

  uploadImage: superAdminProcedure
    .input(
      z
        .object({
          mimeType: z.string().min(1).max(120),
          sizeBytes: z.number().int().positive(),
          contentBase64: z.string().min(1).max(BILLBOARD_IMAGE_MAX_BASE64_CHARS),
        })
        .strict(),
    )
    .mutation(({ input }) => uploadBillboardImage(input)),
  setCreative: superAdminProcedure
    .input(
      z.object({ campaignId: id, creative: creativeSchema, ctaUrl: z.string().max(2048) }).strict(),
    )
    .mutation(({ ctx, input }) =>
      setCreative({
        actor: requireUser(ctx),
        campaignId: input.campaignId,
        creative: input.creative as Parameters<typeof setCreative>[0]['creative'],
        ctaUrl: input.ctaUrl,
      }),
    ),
  approveCreative: superAdminProcedure
    .input(z.object({ campaignId: id }).strict())
    .mutation(({ ctx, input }) => approveCreative({ actor: requireUser(ctx), ...input })),
  rejectCreative: superAdminProcedure
    .input(z.object({ campaignId: id, reason: z.string().min(1).max(1000) }).strict())
    .mutation(({ ctx, input }) => rejectCreative({ actor: requireUser(ctx), ...input })),

  schedule: superAdminProcedure
    .input(z.object({ campaignId: id }).strict())
    .mutation(({ ctx, input }) => scheduleCampaign({ actor: requireUser(ctx), ...input })),
  activate: superAdminProcedure
    .input(z.object({ campaignId: id }).strict())
    .mutation(({ ctx, input }) => activateCampaign({ actor: requireUser(ctx), ...input })),
  pause: superAdminProcedure
    .input(z.object({ campaignId: id }).strict())
    .mutation(({ ctx, input }) => pauseCampaign({ actor: requireUser(ctx), ...input })),
  resume: superAdminProcedure
    .input(z.object({ campaignId: id }).strict())
    .mutation(({ ctx, input }) => resumeCampaign({ actor: requireUser(ctx), ...input })),
  end: superAdminProcedure
    .input(z.object({ campaignId: id }).strict())
    .mutation(({ ctx, input }) => endCampaign({ actor: requireUser(ctx), ...input })),
  cancel: superAdminProcedure
    .input(z.object({ campaignId: id, reason: z.string().min(1).max(1000) }).strict())
    .mutation(({ ctx, input }) => cancelCampaign({ actor: requireUser(ctx), ...input })),

  report: superAdminProcedure
    .input(z.object({ campaignId: id }).strict())
    .query(({ input }) => getCampaignReport(input.campaignId)),
});

const mine = router({
  listCampaigns: protectedProcedure.query(({ ctx }) =>
    listMyCampaigns({ userId: requireUser(ctx).id }),
  ),
  getCampaign: protectedProcedure
    .input(z.object({ campaignId: id }).strict())
    .query(async ({ ctx, input }) => ({
      campaign: await getMyCampaign({ userId: requireUser(ctx).id, campaignId: input.campaignId }),
      bankDetails: getManualEftBankDetails('location_billboard'),
    })),
  report: protectedProcedure
    .input(z.object({ campaignId: id }).strict())
    .query(({ ctx, input }) =>
      getMyCampaignReport({ userId: requireUser(ctx).id, campaignId: input.campaignId }),
    ),
  submitPaymentProof: protectedProcedure
    .input(
      z
        .object({
          invoiceId: id,
          amount: z.number().int().positive().safe(),
          bankReference: z.string().max(120).optional(),
          payerName: z.string().max(160).optional(),
          paymentDate: z
            .string()
            .refine(value => /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(value), {
              message: 'Payment date must be an ISO date.',
            })
            .refine(
              value => Number.isFinite(Date.parse(value)) && Date.parse(value) <= Date.now(),
              {
                message: 'Payment date must be valid and not in the future.',
              },
            )
            .optional(),
          notes: z.string().max(2000).optional(),
          file: z.object({
            filename: z.string().min(1).max(255),
            mimeType: z.string().min(1).max(120),
            sizeBytes: z.number().int().positive(),
            contentBase64: z.string().min(1).max(MAX_PROOF_BASE64_CHARS),
          }),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      submitLocationBillboardPaymentProof({ user: requireUser(ctx), ...input }),
    ),
});

const publicRouter = router({
  getForPlace: publicProcedure
    .input(z.object({ canonicalPlaceId: placeId }).strict())
    .query(async ({ input }) => {
      const deliverable = await getDeliverableCampaign(input.canonicalPlaceId);
      return deliverable ? toPublicBillboard(deliverable) : null;
    }),
});

export const locationBillboardRouter = router({
  admin,
  mine,
  public: publicRouter,
});
