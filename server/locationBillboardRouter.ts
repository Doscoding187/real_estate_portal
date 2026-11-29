import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { protectedProcedure, publicProcedure, router, superAdminProcedure } from './_core/trpc';
import { requireUser } from './_core/requireUser';
import { PLACE_ID_REGEX } from '../shared/placeAuthority';
import { isLocationBillboardEnabled } from './services/commercialActivationPolicy';
import {
  activateCampaign,
  bookAdvertising,
  cancelAdvertisingBooking,
  getAdvertisingAvailability,
  getAdvertisingCatalogue,
  getAdvertisingDestinationOptions,
  getBookablePlaces,
  searchAdvertiserOwners,
  getAdvertisingWorkspaceContext,
  submitAdvertisingCreative,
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
  getSlotPriceDefault,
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
  BILLBOARD_UPLOAD_RATE_LIMITED_MESSAGE,
  checkBillboardUploadRateLimit,
} from './services/billboardUploadRateLimit';
import {
  BILLBOARD_IMAGE_MAX_BASE64_CHARS,
  uploadBillboardImage,
} from './services/locationBillboardMedia';
import {
  MAX_PROOF_BASE64_CHARS,
  getManualEftBankDetails,
  submitLocationBillboardPaymentProof,
} from './services/billingFoundationService';

const OWNER_KINDS = ['agency', 'agent', 'developer'] as const;
const ownerContextSchema = z
  .object({ kind: z.enum(OWNER_KINDS), ownerId: z.number().int().positive() })
  .strict();
const placeId = z.string().trim().regex(PLACE_ID_REGEX);
const id = z.number().int().positive();
const isoDate = z
  .string()
  .datetime({ offset: true })
  .transform(value => new Date(value));

const artworkCreativeSchema = z
  .object({
    type: z.literal('artwork'),
    imageKey: z.string().min(1).max(255),
    mobileImageKey: z.string().min(1).max(255).nullish(),
    altText: z.string().max(200),
  })
  .strict();

/** An entity reference, never a path: the path is resolved server-side at delivery. */
const internalDestinationSchema = z
  .object({
    kind: z.literal('internal'),
    entityType: z.enum(['development', 'listing', 'agency_profile', 'agent_profile']),
    entityId: id,
  })
  .strict();

const creativeSchema = z.discriminatedUnion('type', [
  artworkCreativeSchema,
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
  searchOwners: superAdminProcedure
    .input(z.object({ kind: z.enum(OWNER_KINDS), query: z.string().max(100) }).strict())
    .query(({ ctx, input }) => searchAdvertiserOwners({ actor: requireUser(ctx), ...input })),
  createAdvertiser: superAdminProcedure
    .input(
      z
        .object({
          ownerKind: z.enum(OWNER_KINDS),
          ownerId: id,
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
  slotPriceDefault: superAdminProcedure
    .input(z.object({ canonicalPlaceId: placeId }).strict())
    .query(({ ctx, input }) => getSlotPriceDefault({ actor: requireUser(ctx), ...input })),
  setSlotEnabled: superAdminProcedure
    .input(
      z
        .object({
          canonicalPlaceId: placeId,
          enabled: z.boolean(),
          priceMinor: z.number().int().positive().safe().optional(),
        })
        .strict(),
    )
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
          holdExpiresAt: isoDate,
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
      z
        .object({
          campaignId: id,
          creative: creativeSchema,
          ctaUrl: z.string().max(2048).optional(),
          destination: internalDestinationSchema.optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      setCreative({
        actor: requireUser(ctx),
        campaignId: input.campaignId,
        creative: input.creative as Parameters<typeof setCreative>[0]['creative'],
        ctaUrl: input.ctaUrl,
        destination: input.destination,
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

const submitPaymentProofProcedure = protectedProcedure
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
          .refine(value => Number.isFinite(Date.parse(value)) && Date.parse(value) <= Date.now(), {
            message: 'Payment date must be valid and not in the future.',
          })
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
  );

const mine = router({
  listCampaigns: protectedProcedure.query(({ ctx }) => listMyCampaigns({ user: requireUser(ctx) })),
  getCampaign: protectedProcedure
    .input(z.object({ campaignId: id }).strict())
    .query(async ({ ctx, input }) => ({
      campaign: await getMyCampaign({ user: requireUser(ctx), campaignId: input.campaignId }),
      bankDetails: getManualEftBankDetails('location_billboard'),
    })),
  report: protectedProcedure
    .input(z.object({ campaignId: id }).strict())
    .query(({ ctx, input }) =>
      getMyCampaignReport({ user: requireUser(ctx), campaignId: input.campaignId }),
    ),
  submitPaymentProof: submitPaymentProofProcedure,
});

/** Self-serve advertising workspace for agencies, agents and developers. */
const workspace = router({
  context: protectedProcedure.query(({ ctx }) =>
    getAdvertisingWorkspaceContext({ user: requireUser(ctx) }),
  ),
  catalogue: protectedProcedure.query(() => getAdvertisingCatalogue()),
  bookablePlaces: protectedProcedure
    .input(
      z
        .object({ query: z.string().max(100).optional() })
        .strict()
        .optional(),
    )
    .query(({ input }) => getBookablePlaces({ query: input?.query })),
  availability: protectedProcedure
    .input(z.object({ canonicalPlaceId: placeId, from: isoDate.optional() }).strict())
    .query(({ input }) => getAdvertisingAvailability(input)),
  book: protectedProcedure
    .input(
      z
        .object({ ownerContext: ownerContextSchema, canonicalPlaceId: placeId, startsAt: isoDate })
        .strict(),
    )
    .mutation(({ ctx, input }) => bookAdvertising({ user: requireUser(ctx), ...input })),
  myAdverts: protectedProcedure
    .input(z.object({ ownerContext: ownerContextSchema }).strict())
    .query(({ ctx, input }) =>
      listMyCampaigns({ user: requireUser(ctx), ownerContext: input.ownerContext }),
    ),
  getAdvert: protectedProcedure.input(z.object({ id }).strict()).query(async ({ ctx, input }) => {
    const user = requireUser(ctx);
    const advert = await getMyCampaign({ user, campaignId: input.id });
    return {
      advert,
      // Owner-scoped: re-checks that this user may read this campaign.
      report: await getMyCampaignReport({ user, campaignId: input.id }),
      bankDetails: getManualEftBankDetails('location_billboard'),
    };
  }),
  uploadImage: protectedProcedure
    .input(
      z
        .object({
          mimeType: z.string().min(1).max(120),
          sizeBytes: z.number().int().positive(),
          contentBase64: z.string().min(1).max(BILLBOARD_IMAGE_MAX_BASE64_CHARS),
          /** desktop 16:5 (min 1200 px wide) or mobile 4:5; the size is checked server-side. */
          kind: z.enum(['desktop', 'mobile']),
        })
        .strict(),
    )
    .mutation(async ({ ctx, input }) => {
      const user = requireUser(ctx);
      // Only users who can advertise for an owner may upload artwork.
      const { contexts } = await getAdvertisingWorkspaceContext({ user });
      if (contexts.length === 0) {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'You cannot advertise yet.' });
      }
      if (!(await checkBillboardUploadRateLimit(user.id))) {
        throw new TRPCError({
          code: 'TOO_MANY_REQUESTS',
          message: BILLBOARD_UPLOAD_RATE_LIMITED_MESSAGE,
        });
      }
      return uploadBillboardImage(input);
    }),
  submitPaymentProof: submitPaymentProofProcedure,
  submitCreative: protectedProcedure
    .input(
      z
        .object({
          campaignId: id,
          // Self-serve sells the designed image billboard only.
          creative: artworkCreativeSchema,
          ctaUrl: z.string().max(2048).optional(),
          destination: internalDestinationSchema.optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      submitAdvertisingCreative({
        user: requireUser(ctx),
        campaignId: input.campaignId,
        creative: input.creative,
        ctaUrl: input.ctaUrl,
        destination: input.destination,
      }),
    ),
  destinationOptions: protectedProcedure
    .input(z.object({ ownerContext: ownerContextSchema }).strict())
    .query(({ ctx, input }) =>
      getAdvertisingDestinationOptions({
        user: requireUser(ctx),
        ownerContext: input.ownerContext,
      }),
    ),
  cancelBooking: protectedProcedure
    .input(z.object({ campaignId: id }).strict())
    .mutation(({ ctx, input }) =>
      cancelAdvertisingBooking({ user: requireUser(ctx), campaignId: input.campaignId }),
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
  workspace,
  public: publicRouter,
});
