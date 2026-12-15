import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

describe('database governance authority', () => {
  const agentInstructions = read('AGENTS.md');
  const policy = read('docs/architecture/database-authority-policy.md');
  const exceptions = read('docs/architecture/database-compatibility-exceptions.md');
  const playbook = read('docs/database-authority/01-database-operating-playbook.md');

  it('requires every repository agent to use canonical database authority', () => {
    expect(agentInstructions).toContain('docs/architecture/database-authority-policy.md');
    expect(agentInstructions).toContain('docs/architecture/database-compatibility-exceptions.md');
    expect(agentInstructions).toContain('Property Listify is pre-launch');
    expect(agentInstructions).toContain('runtime schema guessing');
    expect(agentInstructions).toContain('catch-and-retry SQL');
    expect(agentInstructions).toContain('Edward has not explicitly approved');
    expect(agentInstructions).toContain(
      'docs/database-authority/01-database-operating-playbook.md',
    );
    expect(agentInstructions).toContain('classify the task');
    expect(agentInstructions).toContain('Do not treat a merged PR');
  });

  it('keeps delivery, release, and readiness as separate database claims', () => {
    expect(playbook).toContain('Merge the approved PR to `main`');
    expect(playbook).toContain('Railway and Vercel deploy the exact merged commit');
    expect(playbook).toContain('For a protected database, run a separate named release operation');
    expect(playbook).toContain('`/api/health` proves process liveness');
    expect(playbook).toContain('A read-only plan does not');
    expect(playbook).toContain('Do not hand-author provider DDL');
  });

  it('defines canonical-first database engineering rules', () => {
    const requiredPolicyStatements = [
      '## Canonical authority chain',
      '## Canonical-first rule',
      '## Prohibited database patterns',
      '## Compatibility exceptions',
      '## Migration rules',
      '## Runtime and fixture rules',
      '## Stop condition',
      'Unregistered compatibility code has no architectural authority',
      'Do not make a failing test green by recreating a retired schema',
    ];

    for (const statement of requiredPolicyStatements) {
      expect(policy).toContain(statement);
    }
  });

  it('keeps active exceptions distinct from historical TiDB approvals', () => {
    expect(exceptions).toContain('## Compatibility exception records');
    expect(exceptions).toContain(
      '### Exception ID: DBX-PLE-2B-property-taxonomy-enum-expansion',
    );
    expect(exceptions).toContain('Status: Approved for the PLE-2B implementation slice');
    expect(exceptions.replace(/\s+/g, ' ')).toContain(
      'All `DBX-TIDB-*` entries below are historical approval evidence',
    );
    expect(exceptions.match(/Status: Historical approval;[^\n]*/g)?.length).toBeGreaterThan(0);
    expect(exceptions.replace(/\s+/g, ' ')).toContain(
      'does not gain approval from historical presence',
    );
    expect(exceptions).toContain('Approved by Edward on:');
    expect(exceptions).toContain('Expiry or objective removal condition:');
    expect(exceptions).toContain(
      'An incomplete or unregistered exception has no architectural authority.',
    );
  });
  it('keeps write-orphaned offer counting out of agent dashboard stats', () => {
    const agentRouter = read('server/agentRouter.ts');

    expect(agentRouter).not.toContain('countAgentPendingOffers');
    expect(agentRouter).not.toContain('offersInProgress');
    expect(agentRouter).not.toContain('FROM offers');
  });
  it('fails closed on canonical platform settings, auth, and plan schemas', () => {
    const dbSource = read('server/db.ts');
    const planAccessSource = read('server/services/planAccessService.ts');
    const agencyRouterSource = read('server/agencyRouter.ts');

    expect(dbSource).not.toContain('PlatformSettingsColumnMode');
    expect(dbSource).not.toContain('cachedPlatformSettingsColumnMode');
    expect(dbSource).not.toContain('getPlatformSettingsColumnMode');
    expect(dbSource).not.toContain('${keyColumn}');
    expect(dbSource).not.toContain('${valueColumn}');
    expect(dbSource).toContain('\\`setting_key\\` AS settingKey');
    expect(dbSource).toContain('\\`setting_value\\` AS settingValue');
    expect(dbSource).toContain('WHERE \\`setting_key\\` = ${db.$client.escape(key)}');

    const userByIdStart = dbSource.indexOf('export async function getUserById');
    const userByIdEnd = dbSource.indexOf('/**\n * Get user by email', userByIdStart);

    expect(userByIdStart).toBeGreaterThanOrEqual(0);
    expect(userByIdEnd).toBeGreaterThan(userByIdStart);

    const userById = dbSource.slice(userByIdStart, userByIdEnd);

    expect(userById).toContain('.select(AUTH_SESSION_USER_COLUMNS)');
    expect(userById).not.toContain('AUTH_LOGIN_USER_COLUMNS');
    expect(userById).not.toContain('catch (error)');
    expect(userById).not.toContain('falling back');

    expect(planAccessSource).not.toContain('isPricingGovernanceSchemaError');
    expect(planAccessSource).not.toContain('buildBlockedProjectionForUser');
    expect(planAccessSource).not.toContain('pricing-governance mismatches');
    expect(planAccessSource).not.toContain('legacy fallback');

    const projectionStart = planAccessSource.indexOf(
      'export async function getPlanAccessProjectionForUserId',
    );
    const projectionEnd = planAccessSource.indexOf(
      'export async function setSubscriptionPlanForOwner',
      projectionStart,
    );

    expect(projectionStart).toBeGreaterThanOrEqual(0);
    expect(projectionEnd).toBeGreaterThan(projectionStart);

    const projection = planAccessSource.slice(projectionStart, projectionEnd);

    expect(projection).toContain('await ensureDefaultSubscriptionForUser(user)');
    expect(projection).toContain('await getStarterPlan(db, ownerType)');
    expect(projection).not.toContain('catch (error)');
    expect(projection).not.toContain('return buildBlockedProjectionForUser');

    expect(agencyRouterSource).not.toContain('function isProductionRuntime()');
    expect(agencyRouterSource).not.toContain('isPricingGovernanceSchemaError');
    expect(agencyRouterSource).not.toContain(
      'Pricing governance unavailable; returning blocked dev fallback',
    );

    const agencyAccessStart = agencyRouterSource.indexOf(
      'async function getAgencyAccessStateForUser',
    );
    const agencyRouterStart = agencyRouterSource.indexOf(
      'export const agencyRouter = router({',
      agencyAccessStart,
    );

    expect(agencyAccessStart).toBeGreaterThanOrEqual(0);
    expect(agencyRouterStart).toBeGreaterThan(agencyAccessStart);

    const agencyAccessRegion = agencyRouterSource.slice(
      agencyAccessStart,
      agencyRouterStart,
    );
    const agencyAccessReturn = agencyAccessRegion.lastIndexOf(
      '\n  return base;\n}',
    );

    expect(agencyAccessReturn).toBeGreaterThan(0);

    const agencyAccessEnd =
      agencyAccessStart +
      agencyAccessReturn +
      '\n  return base;\n}'.length;

    const agencyAccess = agencyRouterSource.slice(
      agencyAccessStart,
      agencyAccessEnd,
    );

    expect(agencyAccess).toContain('.from(subscriptions)');
    expect(agencyAccess).toContain(
      "base.planAccessSource = 'subscriptions'",
    );
    expect(agencyAccess).not.toContain('.from(agencySubscriptions)');
    expect(agencyAccess).not.toContain(
      "base.planAccessSource = 'agency_subscriptions'",
    );
    expect(agencyAccess).not.toContain(
      "base.planAccessSource = 'schema_unavailable'",
    );
    expect(agencyAccess).not.toContain('catch (error)');
  });
  it('requires agent showings request paths to use canonical database authority', () => {
    const source = read('server/agentRouter.ts');

    expect(source).not.toContain(
      "from './services/showingsSchemaCompatibility'",
    );
    expect(source).not.toContain(
      'getRuntimeSchemaCapabilities',
    );
    expect(source).not.toContain(
      'warnSchemaCapabilityOnce',
    );
    expect(source).not.toContain(
      'getShowingsSchemaVariant',
    );
    expect(source).not.toContain(
      'ShowingsSchemaDetails',
    );
    expect(source).not.toContain(
      'ShowingsSchemaVariant',
    );
    expect(source).not.toContain(
      'mapAgentShowingStatusToStorage',
    );
    expect(source).not.toContain(
      'mapStorageShowingStatusToAgent',
    );
    expect(source).not.toContain(
      'scheduledTime',
    );
    expect(source).not.toContain(
      'capabilities.showingsReady',
    );
    expect(source).not.toContain(
      'capabilities.showingsDetails',
    );
    expect(source).not.toContain(
      'Showings schema not ready',
    );
    expect(source).not.toContain(
      'Returning empty showings due to error',
    );
    expect(source).not.toContain(
      'Returning safe defaults due to error',
    );

    // Require the canonical typed insert, including its nullable feedback
    // column, inside the same transaction as the CRM change.
    const booking = source.slice(source.indexOf('bookShowing: agentLeadProcedure'), source.indexOf('updateShowingStatus: agentLeadProcedure'));
    expect(booking).toContain('db.transaction(async tx =>');
    expect(booking).toContain('tx.insert(showings).values({');
    expect(booking).toContain('scheduledAt,');
    expect(booking).toContain('listingId: listingRecord.id');
    expect(booking).toContain('propertyId: canonicalPropertyId');
    expect(booking).toContain('notes: input.notes || null');
    expect(booking).toContain('feedback: null');
    expect(booking).toContain("status: 'confirmed'");
    expect(booking).toContain('tx.insert(leadActivities)');
    expect(booking).not.toContain('INSERT INTO showings');
    expect(source).toContain(
      "return status === 'scheduled' ? 'confirmed' : status",
    );

    expect(() =>
      read('server/services/showingsSchemaCompatibility.ts'),
    ).toThrow();
    expect(() =>
      read('server/services/__tests__/showingsSchemaCompatibility.test.ts'),
    ).toThrow();

    const runtimeCapabilities = read(
      'server/services/runtimeSchemaCapabilities.ts',
    );

    expect(runtimeCapabilities).not.toContain(
      'showingsSchemaCompatibility',
    );
    expect(runtimeCapabilities).not.toContain(
      'showingsReady',
    );
    expect(runtimeCapabilities).not.toContain(
      'showingsDetails',
    );
    expect(runtimeCapabilities).not.toContain(
      "tableExists('showings')",
    );
    expect(runtimeCapabilities).not.toContain(
      "columnExists('showings'",
    );
    expect(runtimeCapabilities).not.toContain(
      "target === 'showings'",
    );

    const dashboardOverview = read('client/src/components/agent/AgentDashboardOverview.tsx');
    const showingsCalendar = read('client/src/components/agent/ShowingsCalendar.tsx');
    const agentProductivity = read('client/src/pages/agent/AgentProductivity.tsx');

    expect(dashboardOverview).not.toContain('scheduledTime');
    expect(source).not.toContain('agent_os_allow_legacy_scheduling_inventory');
    expect(source).not.toContain('allowLegacyFallback');
    expect(source).not.toContain('getInventoryBridgeSchemaCapabilities');
    expect(source).toContain('const canonicalPropertyId = resolvedInventory.propertyId');
    expect(source).toContain('not linked to canonical property inventory');

    const inventoryResolver = read('server/services/inventoryLinkResolver.ts');

    expect(inventoryResolver).not.toContain('information_schema');
    expect(inventoryResolver).not.toContain('getInventoryBridgeSchemaCapabilities');
    expect(inventoryResolver).not.toContain('InventoryBridgeSchemaCapabilities');
    expect(inventoryResolver).not.toContain('allowLegacyFallback');
    expect(inventoryResolver).not.toContain('legacy_listing');
    expect(inventoryResolver).not.toContain('owner_title_address');
    expect(inventoryResolver).toContain('.where(eq(properties.sourceListingId, listing.id))');
    expect(inventoryResolver).toContain("inArray(listings.status, ['approved', 'published'])");
    expect(inventoryResolver).toContain('duplicate_source_listing_id');

    const databaseSource = read('server/db.ts');

    expect(databaseSource).not.toContain('getInventoryBridgeSchemaCapabilities');
    expect(databaseSource).not.toContain('bridgeHasSourceListingId');
    expect(databaseSource).not.toContain('legacyPropertyMatch');
    expect(databaseSource).toContain('sourceListingId: listingId');

    const platformSettings = read('client/src/pages/admin/PlatformSettings.tsx');
    const inventoryBoundaryPage = read('client/src/pages/admin/AgentInventoryBoundaryPage.tsx');
    const leadPipeline = read('client/src/components/agent/LeadPipeline.tsx');

    expect(platformSettings).not.toContain('agent_os_allow_legacy_scheduling_inventory');
    expect(inventoryBoundaryPage).not.toContain('agent_os_allow_legacy_scheduling_inventory');
    expect(inventoryBoundaryPage).not.toContain('updatePlatformSetting');
    expect(inventoryBoundaryPage).toContain('Canonical Scheduling Authority');
    expect(leadPipeline).not.toContain('legacyListings');
    expect(leadPipeline).not.toContain('Legacy fallback');

    expect(() => read('scripts/preflight-agent-os-inventory-cutover.ts')).toThrow();
    expect(() => read('scripts/backfill-agent-os-inventory-bridge.ts')).toThrow();

    const packageJson = read('package.json');
    expect(packageJson).not.toContain('agent-os:inventory:preflight');

    expect(showingsCalendar).not.toContain('scheduledTime');
    expect(showingsCalendar).not.toContain('legacy_listing');
    expect(showingsCalendar).not.toContain('legacyListings');
    expect(showingsCalendar).not.toContain('Legacy fallback');
    expect(agentProductivity).not.toContain('scheduledAt || showing.scheduledAt');
    expect(agentProductivity).not.toContain('left.scheduledAt || left.scheduledAt');
    expect(agentProductivity).not.toContain('right.scheduledAt || right.scheduledAt');
  });

});
