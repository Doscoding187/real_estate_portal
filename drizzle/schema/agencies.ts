import {
  mysqlTable,
  mysqlSchema,
  AnyMySqlColumn,
  index,
  unique,
  foreignKey,
  int,
  varchar,
  text,
  json,
  mysqlEnum,
  timestamp,
  decimal,
  date,
  datetime,
  mysqlView,
  tinyint,
  bigint,
  primaryKey,
} from 'drizzle-orm/mysql-core';
import { sql } from 'drizzle-orm';
import { users } from './core';
import { plans } from './billing';
import { properties } from './listings';
import { leads } from './leads';
import { place } from './placeAuthority';
import {
  AGENCY_PROPERTY_SPECIALISATION_KEYS,
  AGENCY_SERVICE_KEYS,
} from '../../shared/agencyDiscoveryCatalogues';

export const agencies = mysqlTable('agencies', {
  id: int().autoincrement().primaryKey(),
  name: varchar({ length: 255 }).notNull(),
  slug: varchar({ length: 255 }).notNull(),
  description: text(),
  logo: text(),
  website: varchar({ length: 255 }),
  email: varchar({ length: 320 }),
  phone: varchar({ length: 50 }),
  address: text(),
  city: varchar({ length: 100 }),
  province: varchar({ length: 100 }),
  subscriptionPlan: varchar({ length: 50 }).default('free').notNull(),
  subscriptionStatus: varchar({ length: 30 }).default('trial').notNull(),
  subscriptionExpiry: timestamp({ mode: 'string' }),
  isVerified: int().notNull(),
  createdAt: timestamp({ mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: 'string' }).defaultNow().onUpdateNow().notNull(),
  /** unconfigured = team-derived fallback; configured = agency-declared (including explicit empty). */
  discoveryCoverageState: mysqlEnum('discovery_coverage_state', ['unconfigured', 'configured'])
    .default('unconfigured')
    .notNull(),
});

export const agencyServiceAreas = mysqlTable(
  'agency_service_areas',
  {
    agencyId: int('agency_id')
      .notNull()
      .references(() => agencies.id, { onDelete: 'cascade' }),
    canonicalPlaceId: varchar('canonical_place_id', { length: 40 })
      .notNull()
      .references(() => place.placeId, { onDelete: 'restrict', onUpdate: 'restrict' }),
    createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  },
  table => [
    primaryKey({ columns: [table.agencyId, table.canonicalPlaceId] }),
    index('idx_agency_service_areas_place').on(table.canonicalPlaceId),
  ],
);

export const agencyServices = mysqlTable(
  'agency_services',
  {
    agencyId: int('agency_id')
      .notNull()
      .references(() => agencies.id, { onDelete: 'cascade' }),
    serviceKey: mysqlEnum(
      'service_key',
      AGENCY_SERVICE_KEYS as unknown as [string, ...string[]],
    ).notNull(),
    createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  },
  table => [
    primaryKey({ columns: [table.agencyId, table.serviceKey] }),
    index('idx_agency_services_key').on(table.serviceKey),
  ],
);

export const agencySpecialisations = mysqlTable(
  'agency_specialisations',
  {
    agencyId: int('agency_id')
      .notNull()
      .references(() => agencies.id, { onDelete: 'cascade' }),
    specialisationKey: mysqlEnum(
      'specialisation_key',
      AGENCY_PROPERTY_SPECIALISATION_KEYS as unknown as [string, ...string[]],
    ).notNull(),
    createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  },
  table => [
    primaryKey({ columns: [table.agencyId, table.specialisationKey] }),
    index('idx_agency_specialisations_key').on(table.specialisationKey),
  ],
);

export const agencyBranding = mysqlTable('agency_branding', {
  id: int().autoincrement().primaryKey(),
  agencyId: int()
    .notNull()
    .references(() => agencies.id, { onDelete: 'cascade' }),
  primaryColor: varchar({ length: 7 }),
  secondaryColor: varchar({ length: 7 }),
  accentColor: varchar({ length: 7 }),
  logoUrl: text(),
  faviconUrl: text(),
  customDomain: varchar({ length: 255 }),
  subdomain: varchar({ length: 63 }),
  companyName: varchar({ length: 255 }),
  tagline: varchar({ length: 255 }),
  customCss: text(),
  metaTitle: varchar({ length: 255 }),
  metaDescription: text(),
  supportEmail: varchar({ length: 320 }),
  supportPhone: varchar({ length: 50 }),
  socialLinks: text(),
  isEnabled: int().notNull(),
  createdAt: timestamp({ mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: 'string' }).defaultNow().onUpdateNow().notNull(),
});

export const agencyJoinRequests = mysqlTable('agency_join_requests', {
  id: int().autoincrement().primaryKey(),
  agencyId: int()
    .notNull()
    .references(() => agencies.id, { onDelete: 'cascade' }),
  userId: int()
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  status: mysqlEnum(['pending', 'approved', 'rejected']).default('pending').notNull(),
  message: text(),
  createdAt: timestamp({ mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: 'string' }).defaultNow().onUpdateNow().notNull(),
  reviewedBy: int().references(() => users.id, { onDelete: 'set null' }),
  reviewedAt: timestamp({ mode: 'string' }),
});

export const agents = mysqlTable(
  'agents',
  {
    id: int().autoincrement().primaryKey(),
    userId: int().references(() => users.id, { onDelete: 'cascade' }),
    agencyId: int().references(() => agencies.id, { onDelete: 'set null' }),
    firstName: varchar({ length: 100 }).notNull(),
    lastName: varchar({ length: 100 }).notNull(),
    displayName: varchar({ length: 200 }),
    slug: varchar({ length: 200 }),
    bio: text(),
    profileImage: text(),
    phone: varchar({ length: 50 }),
    email: varchar({ length: 320 }),
    whatsapp: varchar({ length: 50 }),
    specialization: text(),
    focus: mysqlEnum(['sales', 'rentals', 'both']),
    propertyTypes: text(),
    socialLinks: text(),
    role: mysqlEnum(['agent', 'principal_agent', 'broker']).default('agent').notNull(),
    licenseNumber: varchar({ length: 100 }),
    yearsExperience: int(),
    areasServed: text(),
    languages: text(),
    profileCompletionScore: int().default(0).notNull(),
    profileCompletionFlags: text(),
    rating: int(),
    reviewCount: int(),
    totalSales: int(),
    isVerified: int().notNull(),
    isFeatured: int().notNull(),
    status: mysqlEnum(['pending', 'approved', 'rejected', 'suspended']).default('pending').notNull(),
    rejectionReason: text(),
    approvedBy: int().references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp({ mode: 'string' }),
    createdAt: timestamp({ mode: 'string' }).defaultNow().notNull(),
    updatedAt: timestamp({ mode: 'string' }).defaultNow().onUpdateNow().notNull(),
    submittedForReviewAt: timestamp({ mode: 'string' }),
  },
  table => [unique('uq_agents_slug').on(table.slug), index('idx_agents_slug').on(table.slug)],
);

export const agentCoverageAreas = mysqlTable('agent_coverage_areas', {
  id: int().autoincrement().primaryKey(),
  agentId: int()
    .notNull()
    .references(() => agents.id, { onDelete: 'cascade' }),
  areaName: varchar({ length: 255 }).notNull(),
  areaType: mysqlEnum(['province', 'city', 'suburb', 'custom_polygon']).notNull(),
  areaData: text().notNull(),
  isActive: int().default(1).notNull(),
  createdAt: timestamp({ mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: 'string' }).defaultNow().onUpdateNow().notNull(),
});

export const agentKnowledge = mysqlTable(
  'agent_knowledge',
  {
    id: int().autoincrement().primaryKey(),
    topic: varchar({ length: 200 }).notNull(),
    content: text().notNull(),
    category: varchar({ length: 100 }),
    tags: json(),
    metadata: json(),
    isActive: int('is_active').default(1).notNull(),
    createdBy: int('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().onUpdateNow().notNull(),
  },
  table => [
    index('idx_agent_knowledge_topic').on(table.topic),
    index('idx_agent_knowledge_category').on(table.category),
    index('idx_agent_knowledge_active').on(table.isActive),
    index('idx_agent_knowledge_created').on(table.createdAt),
  ],
);

export const agentMemory = mysqlTable(
  'agent_memory',
  {
    id: int().autoincrement().primaryKey(),
    sessionId: varchar('session_id', { length: 100 }).notNull(),
    conversationId: varchar('conversation_id', { length: 100 }),
    userId: int('user_id').references(() => users.id),
    userInput: text('user_input').notNull(),
    agentResponse: text('agent_response').notNull(),
    metadata: json(),
    createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  },
  table => [
    index('idx_agent_memory_session').on(table.sessionId),
    index('idx_agent_memory_conversation').on(table.conversationId),
    index('idx_agent_memory_user').on(table.userId),
    index('idx_agent_memory_created').on(table.createdAt),
  ],
);

export const agentTasks = mysqlTable(
  'agent_tasks',
  {
    id: int().autoincrement().primaryKey(),
    taskId: varchar('task_id', { length: 100 }).notNull(),
    sessionId: varchar('session_id', { length: 100 }),
    userId: int('user_id').references(() => users.id),
    taskType: varchar('task_type', { length: 50 }).notNull(),
    status: mysqlEnum(['pending', 'running', 'completed', 'failed']).default('pending').notNull(),
    ownerType: mysqlEnum('owner_type', ['agent', 'agency']).default('agent').notNull(),
    ownerId: int('owner_id'),
    assignedAgentId: int('assigned_agent_id').references(() => agents.id, { onDelete: 'set null' }),
    visibilityScope: mysqlEnum('visibility_scope', ['private', 'team', 'agency'])
      .default('private')
      .notNull(),
    priority: int().default(0).notNull(),
    inputData: json('input_data'),
    outputData: json('output_data'),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at', { mode: 'string' }),
    completedAt: timestamp('completed_at', { mode: 'string' }),
    createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().onUpdateNow().notNull(),
  },
  table => [
    index('idx_agent_tasks_status').on(table.status),
    index('idx_agent_tasks_type').on(table.taskType),
    index('idx_agent_tasks_user').on(table.userId),
    index('idx_agent_tasks_session').on(table.sessionId),
    index('idx_agent_tasks_created').on(table.createdAt),
    index('idx_agent_tasks_owner').on(table.ownerType, table.ownerId),
    index('idx_agent_tasks_assigned_agent').on(table.assignedAgentId),
    index('task_id').on(table.taskId),
  ],
);

export const invitations = mysqlTable('invitations', {
  id: int().autoincrement().primaryKey(),
  agencyId: int()
    .notNull()
    .references(() => agencies.id, { onDelete: 'cascade' }),
  invitedBy: int()
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  email: varchar({ length: 320 }).notNull(),
  role: varchar({ length: 50 }).default('agent').notNull(),
  token: varchar({ length: 255 }).notNull(),
  status: mysqlEnum(['pending', 'accepted', 'expired', 'cancelled']).default('pending').notNull(),
  expiresAt: timestamp({ mode: 'string' }).notNull(),
  acceptedAt: timestamp({ mode: 'string' }),
  acceptedBy: int().references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp({ mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: 'string' }).defaultNow().onUpdateNow().notNull(),
});

export const agencyAgentMemberships = mysqlTable(
  'agency_agent_memberships',
  {
    id: int().autoincrement().primaryKey(),
    agencyId: int('agency_id')
      .notNull()
      .references(() => agencies.id, { onDelete: 'cascade' }),
    agentId: int('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    status: mysqlEnum(['invited', 'active', 'suspended', 'left']).default('invited').notNull(),
    governanceMode: mysqlEnum('governance_mode', ['affiliated', 'managed'])
      .default('affiliated')
      .notNull(),
    role: mysqlEnum(['agent', 'team_lead', 'manager']).default('agent').notNull(),
    permissionsOverrides: json('permissions_overrides'),
    effectiveFrom: timestamp('effective_from', { mode: 'string' }),
    effectiveTo: timestamp('effective_to', { mode: 'string' }),
    createdBy: int('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: int('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().onUpdateNow().notNull(),
  },
  table => [
    unique('uq_agency_agent_memberships_pair').on(table.agencyId, table.agentId),
    index('idx_agency_agent_memberships_agency').on(table.agencyId, table.status),
    index('idx_agency_agent_memberships_agent').on(table.agentId, table.status),
  ],
);

export const invites = mysqlTable('invites', {
  id: int().autoincrement().primaryKey(),
  agencyId: int()
    .notNull()
    .references(() => agencies.id, { onDelete: 'cascade' }),
  email: varchar({ length: 255 }).notNull(),
  token: varchar({ length: 255 }).notNull(),
  role: varchar({ length: 30 }).default('agent'),
  expiresAt: timestamp({ mode: 'string' }),
  createdAt: timestamp({ mode: 'string' }).defaultNow().notNull(),
  used: int().notNull(),
  usedAt: timestamp({ mode: 'string' }),
  usedBy: int().references(() => users.id, { onDelete: 'set null' }),
});

export const commissions = mysqlTable('commissions', {
  id: int().autoincrement().primaryKey(),
  agentId: int()
    .notNull()
    .references(() => agents.id, { onDelete: 'cascade' }),
  propertyId: int().references(() => properties.id, { onDelete: 'set null' }),
  leadId: int().references(() => leads.id, { onDelete: 'set null' }),
  amount: int().notNull(),
  percentage: int(),
  status: mysqlEnum(['pending', 'approved', 'paid', 'cancelled']).default('pending').notNull(),
  transactionType: mysqlEnum(['sale', 'rent', 'referral', 'other']).default('sale').notNull(),
  description: text(),
  payoutDate: timestamp({ mode: 'string' }),
  paymentReference: varchar({ length: 100 }),
  createdAt: timestamp({ mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp({ mode: 'string' }).defaultNow().onUpdateNow().notNull(),
});
