import {
  bigint,
  char,
  check,
  date,
  datetime,
  foreignKey,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  timestamp,
  unique,
  varchar,
} from 'drizzle-orm/mysql-core';
import { sql } from 'drizzle-orm';
import { users } from './core';
import { agencies, agents } from './agencies';
import { developerOrganisations } from './developerIdentity';
import { place } from './placeAuthority';
import { billingInvoices } from './billing';

export const LOCATION_BILLBOARD_ADVERTISER_CATEGORY_VALUES = [
  'developer',
  'agency',
  'agent',
  'property_services',
  'finance',
  'home_improvement',
  'security',
  'lifestyle_other',
] as const;

export const LOCATION_BILLBOARD_ADVERTISER_STATUS_VALUES = [
  'pending_review',
  'approved',
  'suspended',
  'rejected',
] as const;

export const LOCATION_BILLBOARD_OWNER_KIND_VALUES = ['agency', 'agent', 'developer'] as const;

export const LOCATION_BILLBOARD_BOOKING_SOURCE_VALUES = ['operator', 'self_serve'] as const;

export const LOCATION_BILLBOARD_SLOT_STATUS_VALUES = ['enabled', 'disabled'] as const;

export const LOCATION_BILLBOARD_CAMPAIGN_STATUS_VALUES = [
  'draft',
  'quoted',
  'invoiced',
  'scheduled',
  'active',
  'paused',
  'ended',
  'cancelled',
] as const;

export const LOCATION_BILLBOARD_DESTINATION_KIND_VALUES = ['external', 'internal'] as const;

export const LOCATION_BILLBOARD_DESTINATION_ENTITY_TYPE_VALUES = [
  'development',
  'listing',
  'agency_profile',
  'agent_profile',
] as const;

export const LOCATION_BILLBOARD_CREATIVE_TYPE_VALUES =['artwork', 'structured'] as const;
export const LOCATION_BILLBOARD_CREATIVE_STATUS_VALUES = [
  'none',
  'submitted',
  'approved',
  'rejected',
] as const;

export const locationBillboardAdvertisers = mysqlTable(
  'location_billboard_advertisers',
  {
    id: int().autoincrement().primaryKey(),
    ownerKind: mysqlEnum('owner_kind', LOCATION_BILLBOARD_OWNER_KIND_VALUES).notNull(),
    agencyId: int('agency_id').references(() => agencies.id, { onDelete: 'restrict' }),
    agentId: int('agent_id').references(() => agents.id, { onDelete: 'restrict' }),
    developerOrganisationId: int('developer_organisation_id').references(
      () => developerOrganisations.id,
      { onDelete: 'restrict' },
    ),
    businessName: varchar('business_name', { length: 255 }).notNull(),
    category: mysqlEnum('category', LOCATION_BILLBOARD_ADVERTISER_CATEGORY_VALUES).notNull(),
    primaryUserId: int('primary_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: mysqlEnum('status', LOCATION_BILLBOARD_ADVERTISER_STATUS_VALUES)
      .default('pending_review')
      .notNull(),
    statusReason: varchar('status_reason', { length: 1000 }),
    reviewedByUserId: int('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: datetime('reviewed_at', { mode: 'string' }),
    createdByUserId: int('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().onUpdateNow().notNull(),
  },
  table => [
    unique('uq_lb_advertisers_agency').on(table.agencyId),
    unique('uq_lb_advertisers_agent').on(table.agentId),
    unique('uq_lb_advertisers_developer_organisation').on(table.developerOrganisationId),
    index('idx_location_billboard_advertisers_primary_user').on(table.primaryUserId),
    index('idx_location_billboard_advertisers_status').on(table.status),
    check(
      'chk_lb_advertisers_exactly_one_owner',
      sql.raw(
        "(`owner_kind` = 'agency' AND `agency_id` IS NOT NULL AND `agent_id` IS NULL AND `developer_organisation_id` IS NULL) OR (`owner_kind` = 'agent' AND `agency_id` IS NULL AND `agent_id` IS NOT NULL AND `developer_organisation_id` IS NULL) OR (`owner_kind` = 'developer' AND `agency_id` IS NULL AND `agent_id` IS NULL AND `developer_organisation_id` IS NOT NULL)",
      ),
    ),
  ],
);

export const locationBillboardSlots = mysqlTable('location_billboard_slots', {
  canonicalPlaceId: varchar('canonical_place_id', { length: 40 })
    .primaryKey()
    .references(() => place.placeId, { onDelete: 'restrict', onUpdate: 'restrict' }),
  status: mysqlEnum('status', LOCATION_BILLBOARD_SLOT_STATUS_VALUES).default('disabled').notNull(),
  priceMinor: int('price_minor', { unsigned: true }),
  currency: char('currency', { length: 3 }).default('ZAR').notNull(),
  createdByUserId: int('created_by_user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().onUpdateNow().notNull(),
},
table => [
  check(
    'chk_lb_slots_enabled_requires_price',
    sql.raw("`status` <> 'enabled' OR `price_minor` > 0"),
  ),
]);

export const locationBillboardCampaigns = mysqlTable(
  'location_billboard_campaigns',
  {
    id: int().autoincrement().primaryKey(),
    advertiserId: int('advertiser_id')
      .notNull()
      .references(() => locationBillboardAdvertisers.id, { onDelete: 'restrict' }),
    canonicalPlaceId: varchar('canonical_place_id', { length: 40 })
      .notNull()
      .references(() => locationBillboardSlots.canonicalPlaceId, {
        onDelete: 'restrict',
        onUpdate: 'restrict',
      }),
    status: mysqlEnum('status', LOCATION_BILLBOARD_CAMPAIGN_STATUS_VALUES)
      .default('draft')
      .notNull(),
    startsAt: datetime('starts_at', { mode: 'string' }),
    endsAt: datetime('ends_at', { mode: 'string' }),
    quoteAmountCents: int('quote_amount_cents'),
    quoteCurrency: char('quote_currency', { length: 3 }).default('ZAR').notNull(),
    holdExpiresAt: datetime('hold_expires_at', { mode: 'string' }),
    bookingSource: mysqlEnum('booking_source', LOCATION_BILLBOARD_BOOKING_SOURCE_VALUES)
      .default('operator')
      .notNull(),
    invoiceId: int('invoice_id').references(() => billingInvoices.id, { onDelete: 'restrict' }),
    creativeType: mysqlEnum('creative_type', LOCATION_BILLBOARD_CREATIVE_TYPE_VALUES),
    creative: json('creative'),
    creativeStatus: mysqlEnum('creative_status', LOCATION_BILLBOARD_CREATIVE_STATUS_VALUES)
      .default('none')
      .notNull(),
    creativeReviewedByUserId: int('creative_reviewed_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    creativeReviewedAt: datetime('creative_reviewed_at', { mode: 'string' }),
    creativeRejectionReason: varchar('creative_rejection_reason', { length: 1000 }),
    ctaUrl: varchar('cta_url', { length: 2048 }),
    statusChangedByUserId: int('status_changed_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    statusChangedAt: datetime('status_changed_at', { mode: 'string' }),
    createdByUserId: int('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().onUpdateNow().notNull(),
    // Added by migration 0205 (ALTER ... ADD COLUMN appends): keep these last so
    // the declared ordinals match the applied table.
    destinationKind: mysqlEnum('destination_kind', LOCATION_BILLBOARD_DESTINATION_KIND_VALUES)
      .default('external')
      .notNull(),
    destinationEntityType: mysqlEnum(
      'destination_entity_type',
      LOCATION_BILLBOARD_DESTINATION_ENTITY_TYPE_VALUES,
    ),
    destinationEntityId: int('destination_entity_id'),
  },
  table => [
    unique('uq_location_billboard_campaigns_invoice').on(table.invoiceId),
    index('idx_location_billboard_campaigns_place_status').on(
      table.canonicalPlaceId,
      table.status,
      table.startsAt,
      table.endsAt,
    ),
    index('idx_location_billboard_campaigns_advertiser').on(table.advertiserId),
    check(
      'chk_lb_campaigns_window',
      sql.raw('`starts_at` IS NULL OR `ends_at` IS NULL OR `ends_at` > `starts_at`'),
    ),
    check(
      'chk_lb_campaigns_quote_amount',
      sql.raw("`status` IN ('draft','cancelled') OR `quote_amount_cents` > 0"),
    ),
    check(
      'chk_lb_campaigns_creative_approved_reviewer',
      sql.raw("`creative_status` <> 'approved' OR `creative_reviewed_by_user_id` IS NOT NULL"),
    ),
    check(
      'chk_lb_campaigns_destination',
      sql.raw(
        "(`destination_kind` = 'external' AND `destination_entity_type` IS NULL AND `destination_entity_id` IS NULL) OR (`destination_kind` = 'internal' AND `destination_entity_type` IS NOT NULL AND `destination_entity_id` IS NOT NULL AND `cta_url` IS NULL)",
      ),
    ),
  ],
);

export const locationBillboardClickEvents = mysqlTable(
  'location_billboard_click_events',
  {
    id: bigint({ mode: 'number' }).autoincrement().primaryKey(),
    campaignId: int('campaign_id')
      .notNull()
      .references(() => locationBillboardCampaigns.id, { onDelete: 'restrict' }),
    visitorHash: char('visitor_hash', { length: 64 }).notNull(),
    dayBucket: date('day_bucket', { mode: 'string' }).notNull(),
    occurredAt: datetime('occurred_at', { mode: 'string' })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  table => [
    unique('uq_lb_click_events_campaign_visitor_day').on(
      table.campaignId,
      table.visitorHash,
      table.dayBucket,
    ),
    index('idx_lb_click_events_campaign_day').on(table.campaignId, table.dayBucket),
  ],
);
