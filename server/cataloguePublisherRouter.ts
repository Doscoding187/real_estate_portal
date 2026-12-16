/**
 * Catalogue Publisher Router
 *
 * Public and platform-curator endpoints for governed Catalogue Publishers.
 */

import { z } from 'zod';
import { router, protectedProcedure, publicProcedure } from './_core/trpc';
import { TRPCError } from '@trpc/server';
import { cataloguePublisherService } from './services/cataloguePublisherService';
import { publisherLeadService } from './services/publisherLeadService';
import { capturePublicLead } from './services/publicLeadCaptureService';
import { PUBLIC_LEAD_INPUT_LIMITS } from './services/publicLeadInputContract';
import {
  checkPublicLeadRateLimit,
  getPublicLeadClientIp,
} from './services/publicLeadRateLimitService';
import { developmentService } from './services/developmentService';
import { requireUser } from './_core/requireUser';
import { agentProfilePhoneError } from '../shared/agentProfilePhone';
import { isPlaceId } from '../drizzle/schema/placeAuthority';
import { safeErrorSummary } from './_core/safeError';

// ============================================================================
// Input Schemas
// ============================================================================

const createPlatformReferencePublisherSchema = z.object({
  brandName: z.string().min(2, 'Brand name must be at least 2 characters'),
  slug: z.string().optional(),
  logoUrl: z.string().nullable().optional(),
  about: z.string().nullable().optional(),
  foundedYear: z.number().int().min(1800).max(2030).nullable().optional(),
  headOfficeLocation: z.string().nullable().optional(),
  operatingProvinces: z.array(z.string()).optional(),
  propertyFocus: z.array(z.string()).optional(),
  websiteUrl: z.string().url().nullable().optional(),
  publicContactEmail: z.string().email().nullable().optional(),
  brandTier: z.enum(['national', 'regional', 'boutique']).optional(),
  sourceAttribution: z.string().trim().min(1).max(255),
  isVisible: z.boolean().optional(),
  isContactVerified: z.boolean().optional(),
});

const updatePublisherSchema = z.object({
  id: z.number().int(),
  data: z.object({
    brandName: z.string().min(2).optional(),
    slug: z.string().optional(),
    logoUrl: z.string().nullable().optional(),
    about: z.string().nullable().optional(),
    foundedYear: z.number().int().nullable().optional(),
    headOfficeLocation: z.string().nullable().optional(),
    operatingProvinces: z.array(z.string()).optional(),
    propertyFocus: z.array(z.string()).optional(),
    websiteUrl: z.string().nullable().optional(),
    publicContactEmail: z.string().nullable().optional(),
    brandTier: z.enum(['national', 'regional', 'boutique']).optional(),
    sourceAttribution: z.string().trim().min(1).max(255).optional(),
    isVisible: z.boolean().optional(),
    isContactVerified: z.boolean().optional(),
  }).strict(),
}).strict();

const listPublishersSchema = z
  .object({
    brandTier: z.enum(['national', 'regional', 'boutique']).optional(),
    authorityKind: z.enum(['platform_reference', 'developer_first_party']).optional(),
    isVisible: z.boolean().optional(),
    search: z.string().optional(),
    sector: z.enum(['residential', 'commercial', 'industrial', 'mixed_use', 'land']).optional(),
    specialization: z.string().trim().min(1).max(80).optional(),
    sort: z.enum(['relevant', 'name', 'recent']).optional(),
    canonicalPlaceId: z
      .string()
      .trim()
      .refine(isPlaceId, 'Choose an approved canonical Place')
      .optional(),
    provincePlaceId: z
      .string()
      .trim()
      .refine(isPlaceId, 'Choose an approved canonical Place')
      .optional(),
    limit: z.number().int().positive().max(100).optional(),
    offset: z.number().int().min(0).optional(),
  })
  .strict()
  .refine(
    input => input.canonicalPlaceId === undefined || input.provincePlaceId === undefined,
    'Choose either a Place or a province, not both.',
  )
  .optional();

const listPublishersByPlaceSchema = z.object({
  canonicalPlaceId: z.string().trim().refine(isPlaceId, 'Choose an approved canonical Place'),
  limit: z.number().int().positive().max(20).default(10),
}).strict();

const capturePublisherLeadSchema = z.object({
  cataloguePublisherId: z.number().int().positive(),
  developmentId: z.number().int().positive().optional(),
  propertyId: z.number().int().positive().optional(),
  unitId: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.unitId).trim().optional(),
  unitName: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.unitName).trim().optional(),
  unitPriceFrom: z.number().nonnegative().optional(),
  unitBedrooms: z.number().int().nonnegative().optional(),
  unitBathrooms: z.number().nonnegative().optional(),
  name: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.name).trim().min(1, 'Name is required'),
  email: z
    .string()
    .max(PUBLIC_LEAD_INPUT_LIMITS.email)
    .trim()
    .email('Valid email is required'),
  phone: z
    .string()
    .max(PUBLIC_LEAD_INPUT_LIMITS.phone)
    .trim()
    .min(1, 'Please enter your phone number.'),
  message: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.message).trim().optional(),
  sourceSurface: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.source).trim().optional(),
  leadSource: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.source).trim().optional(),
  referrerUrl: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.referrerUrl).trim().optional(),
  utmSource: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.utm).trim().optional(),
  utmMedium: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.utm).trim().optional(),
  utmCampaign: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.utm).trim().optional(),
  website: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.honeypot).optional(),
  affordabilityData: z
    .object({
      monthlyIncome: z.number().optional(),
      monthlyExpenses: z.number().optional(),
      monthlyDebts: z.number().optional(),
      availableDeposit: z.number().optional(),
      maxAffordable: z.number().optional(),
      calculatedAt: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.calculatedAt).optional(),
    })
    .optional(),
  captureRequestId: z
    .string()
    .max(PUBLIC_LEAD_INPUT_LIMITS.captureRequestId)
    .trim()
    .min(PUBLIC_LEAD_INPUT_LIMITS.captureRequestIdMin),
  consent: z.object({
    accepted: z.literal(true),
    version: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.consentVersion).trim().min(1),
    source: z.string().max(PUBLIC_LEAD_INPUT_LIMITS.consentSource).trim().optional(),
  }),
}).superRefine((input, refinementContext) => {
  const phoneError = agentProfilePhoneError(input.phone);
  if (phoneError) {
    refinementContext.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['phone'],
      message: phoneError,
    });
  }
});

// ============================================================================
// Router
// ============================================================================

export const cataloguePublisherRouter = router({
  // ============================================================================
  // PUBLIC ENDPOINTS
  // ============================================================================

  /**
   * Get a publisher by slug (public)
   */
  getPublisher: publicProcedure
    .input(z.object({ slug: z.string() }))
    .query(async ({ input }) => {
      const profile = await cataloguePublisherService.getPublicPublisherBySlug(input.slug);

      if (!profile) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Catalogue Publisher not found',
        });
      }

      return profile;
    }),

  /**
   * List public publishers with filters.
   */
  listPublishers: publicProcedure.input(listPublishersSchema).query(async ({ input }) => {
    return await cataloguePublisherService.listPublicPublishers(input || {});
  }),

  listPublishersByPlace: publicProcedure
    .input(listPublishersByPlaceSchema)
    .query(async ({ input }) => {
      return cataloguePublisherService.listPublicPublishersByPlace(
        input.canonicalPlaceId,
        input.limit,
      );
    }),

  /**
   * Get developments for a publisher (public).
   */
  getPublisherDevelopments: publicProcedure
    .input(z.object({ cataloguePublisherId: z.number().int().positive() }))
    .query(async ({ input }) => {
      const profile = await cataloguePublisherService.getPublicPublisherById(
        input.cataloguePublisherId,
      );
      if (!profile || Number(profile.isVisible) !== 1) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Catalogue Publisher not found' });
      }

      return developmentService.listPublicDevelopments({
        cataloguePublisherId: input.cataloguePublisherId,
      });
    }),

  /**
   * Capture an enquiry attributed to a Catalogue Publisher.
   */
  captureLead: publicProcedure.input(capturePublisherLeadSchema).mutation(async ({ input, ctx }) => {
    try {
      if (input.website && input.website.trim().length > 0) {
        return {
          success: true as const,
          ignored: true as const,
          leadId: 0,
          route: 'brand' as const,
          message: 'Request received',
        };
      }

      if (!(await checkPublicLeadRateLimit(getPublicLeadClientIp(ctx), ctx.res))) {
        throw new TRPCError({
          code: 'TOO_MANY_REQUESTS',
          message: 'Too many lead submissions. Please try again in a minute.',
        });
      }

      return await capturePublicLead({
        ...input,
        leadType: 'inquiry',
        source: input.sourceSurface || input.leadSource || 'catalogue_publisher',
        sourceSurface: input.sourceSurface || 'catalogue_publisher',
        leadSource: input.leadSource || 'catalogue_publisher',
      });
    } catch (error) {
      if (error instanceof TRPCError) throw error;
      console.error('Lead capture failed:', safeErrorSummary(error));
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Failed to submit enquiry. Please try again.',
      });
    }
  }),

  // ============================================================================
  // ADMIN ENDPOINTS (Super Admin Only)
  // ============================================================================

  /**
   * Create a platform-reference publisher (admin).
   */
  adminCreatePublisher: protectedProcedure
    .input(createPlatformReferencePublisherSchema)
    .mutation(async ({ input, ctx }) => {
      const user = requireUser(ctx);
      if (user.role !== 'super_admin') {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'Only super admins can create Catalogue Publishers',
        });
      }

      const result = await cataloguePublisherService.createPlatformReferencePublisher({
        ...input,
        createdBy: user.id,
      });

      return result;
    }),

  /**
   * Update editable publisher content (admin).
   */
  adminUpdatePublisher: protectedProcedure
    .input(updatePublisherSchema)
    .mutation(async ({ input, ctx }) => {
      const user = requireUser(ctx);
      if (user.role !== 'super_admin') {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'Only super admins can update Catalogue Publishers',
        });
      }

      return await cataloguePublisherService.updatePublisher(input.id, input.data);
    }),

  /**
   * Toggle profile visibility (admin)
   */
  adminToggleVisibility: protectedProcedure
    .input(
      z.object({
        id: z.number().int(),
        visible: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const user = requireUser(ctx);
      if (user.role !== 'super_admin') {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'Only super admins can toggle visibility',
        });
      }

      return await cataloguePublisherService.toggleVisibility(input.id, input.visible);
    }),

  /**
   * Get brand lead stats (admin)
   */
  adminGetPublisherLeadStats: protectedProcedure
    .input(z.object({ cataloguePublisherId: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      const user = requireUser(ctx);
      if (user.role !== 'super_admin') {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'Only super admins can view lead stats',
        });
      }

      return await cataloguePublisherService.getPublisherLeadStats(input.cataloguePublisherId);
    }),

  /**
   * Get all publishers (admin only, includes hidden).
   */
  adminListAllPublishers: protectedProcedure
    .input(listPublishersSchema)
    .query(async ({ input, ctx }) => {
      const user = requireUser(ctx);
      if (user.role !== 'super_admin') {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'Only super admins can list all Catalogue Publishers',
        });
      }

      // Admin can see hidden profiles
      return await cataloguePublisherService.listPublishers({
        ...input,
        isVisible: undefined, // Show all, including hidden
      });
    }),

  /**
   * Get sales pitch stats for outreach (admin)
   */
  adminGetSalesPitchStats: protectedProcedure
    .input(z.object({ cataloguePublisherId: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      const user = requireUser(ctx);
      if (user.role !== 'super_admin') {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'Only super admins can view sales stats',
        });
      }

      return await publisherLeadService.getSalesPitchStats(input.cataloguePublisherId);
    }),
});
