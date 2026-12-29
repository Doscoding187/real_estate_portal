import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const CANONICAL_RUNNER = 'server/migrations/runSqlMigrations.ts';
const APPROVED_OPERATIONAL_ENTRYPOINTS = new Set([
  'db:authority:check',
  'db:migrate',
  'db:migrate:plan',
  'db:migrate:apply',
  'db:migrate:test',
  'db:migrate:local',
  'db:release:plan',
  'db:release:apply',
  'release:predeploy:production',
]);
const APPROVED_TEST_ENTRYPOINTS = new Set([
  'db:authority:consumer-contract',
  'db:authority:lifecycle',
]);

type PackageManifest = { scripts: Record<string, string> };

function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

function readPackageManifest(): PackageManifest {
  return JSON.parse(read('package.json')) as PackageManifest;
}

function normalizeRepoPath(path: string): string {
  return path.replaceAll('\\', '/').replace(/^\.\//, '');
}

function scriptReferences(command: string): string[] {
  return Array.from(command.matchAll(/(?:pnpm|npm)\s+(?:run\s+)?([\w:.-]+)/g), match => match[1]);
}

function executableFiles(command: string): string[] {
  return Array.from(command.matchAll(/(?:tsx|ts-node|node)\s+([^\s'"\\]+\.[cm]?[jt]sx?)/g), match =>
    normalizeRepoPath(match[1]),
  );
}

function sourcePackageReferences(source: string): string[] {
  return Array.from(source.matchAll(/['"]((?:db|release):[\w:-]+)['"]/g), match => match[1]);
}

function migrationSignals(source: string): string[] {
  const patterns = [
    /runSqlMigrations/g,
    /drizzle-kit\s+(?:push|migrate)/g,
    /(?:apply-schema|push-schema)/g,
    /run-[\w-]*migration/g,
    /(?:server\/migrations|drizzle(?:_old)?\/migrations|migrations)\/[^\s'"`]+\.(?:sql|[cm]?[jt]s)/g,
  ];

  return patterns.flatMap(pattern => Array.from(source.matchAll(pattern), match => match[0]));
}

function resolvePackageScript(
  name: string,
  manifest: PackageManifest,
  visited = new Set<string>(),
): { runners: Set<string>; signals: string[] } {
  if (visited.has(name)) return { runners: new Set(), signals: [] };
  visited.add(name);

  const command = manifest.scripts[name];
  expect(command, `Package script ${name} must exist while resolving its graph.`).toBeTypeOf(
    'string',
  );

  const runners = new Set<string>();
  const signals = migrationSignals(command);
  if (command.includes(CANONICAL_RUNNER)) runners.add(CANONICAL_RUNNER);

  for (const reference of scriptReferences(command)) {
    if (!manifest.scripts[reference]) continue;
    const resolved = resolvePackageScript(reference, manifest, visited);
    resolved.runners.forEach(runner => runners.add(runner));
    signals.push(...resolved.signals);
  }

  for (const executable of executableFiles(command)) {
    const absolute = resolve(ROOT, executable);
    if (!existsSync(absolute)) continue;
    const source = readFileSync(absolute, 'utf8');
    const authorityCliCommand =
      executable === 'scripts/databaseAuthorityCli.ts'
        ? command.match(/databaseAuthorityCli\.ts\s+([\w:.-]+)/)?.[1]
        : null;
    const authorityCliUsesMigrationRunner =
      authorityCliCommand !== null &&
      ['migration:plan', 'migration:apply', 'release:plan', 'release:apply'].includes(
        authorityCliCommand,
      );
    if (executable !== 'scripts/databaseAuthorityCli.ts' || authorityCliUsesMigrationRunner) {
      signals.push(...migrationSignals(source));
      if (source.includes(CANONICAL_RUNNER) || source.includes('migrations/runSqlMigrations')) {
        runners.add(CANONICAL_RUNNER);
      }
    }

    const isReadOnlyLocalWorkflowAction =
      executable === 'scripts/localDbWorkflow.ts' && /\s(?:target|verify)$/.test(command);
    const isReadOnlyAuthorityStatus = executable === 'scripts/databaseAuthorityStatus.ts';

    for (const reference of isReadOnlyLocalWorkflowAction || isReadOnlyAuthorityStatus
      ? []
      : sourcePackageReferences(source)) {
      if (!manifest.scripts[reference]) continue;
      const resolved = resolvePackageScript(reference, manifest, visited);
      resolved.runners.forEach(runner => runners.add(runner));
      signals.push(...resolved.signals);
    }
  }

  return { runners, signals };
}

function isMigrationCapable(name: string, manifest: PackageManifest): boolean {
  const resolved = resolvePackageScript(name, manifest);
  return resolved.runners.size > 0 || resolved.signals.length > 0;
}

function trackedWorkflowFiles(): string[] {
  const directory = join(ROOT, '.github', 'workflows');
  return readdirSync(directory)
    .filter(file => /\.ya?ml$/.test(file))
    .map(file => `.github/workflows/${file}`)
    .sort();
}

function deploymentFiles(): string[] {
  const rootFiles = readdirSync(ROOT)
    .filter(file =>
      /^(Dockerfile.*|Procfile.*|docker-compose.*\.ya?ml|railway\.json|render\.ya?ml|fly\.toml|vercel\.json)$/.test(
        file,
      ),
    )
    .sort();
  const serviceSettings = readdirSync(join(ROOT, 'deployment'))
    .filter(file => file.endsWith('.json'))
    .map(file => `deployment/${file}`);
  return [...rootFiles, ...serviceSettings].sort();
}

describe('migration execution authority', () => {
  it('allows only the exhaustive approved package migration graph', () => {
    const manifest = readPackageManifest();
    const migrationCapableScripts = Object.keys(manifest.scripts)
      .filter(name => isMigrationCapable(name, manifest))
      .sort();
    const approvedScripts = new Set([
      ...APPROVED_OPERATIONAL_ENTRYPOINTS,
      ...APPROVED_TEST_ENTRYPOINTS,
    ]);

    expect(migrationCapableScripts).toEqual([...approvedScripts].sort());
    expect(resolvePackageScript('db:migrate', manifest).runners).toEqual(
      new Set([CANONICAL_RUNNER]),
    );
    expect(resolvePackageScript('db:migrate:test', manifest).runners).toEqual(
      new Set([CANONICAL_RUNNER]),
    );
    expect(resolvePackageScript('db:migrate:local', manifest).runners).toEqual(
      new Set([CANONICAL_RUNNER]),
    );
    expect(manifest.scripts['db:release:plan']).toContain('databaseAuthorityCli.ts release:plan');
    expect(manifest.scripts['db:release:apply']).toContain('databaseAuthorityCli.ts release:apply');
    expect(manifest.scripts['release:predeploy:production']).toContain('db:release:plan');
    expect(manifest.scripts['release:predeploy:production']).not.toContain('db:migrate');
    expect(manifest.scripts['db:push']).toBeUndefined();
    expect(manifest.scripts['db:generate']).toBeUndefined();
    expect(manifest.scripts['db:reset']).toBeUndefined();

    const operationalRunners = new Set<string>();
    for (const name of APPROVED_OPERATIONAL_ENTRYPOINTS) {
      const resolved = resolvePackageScript(name, manifest);
      expect(resolved.signals).not.toContain('drizzle-kit push');
      expect(resolved.signals).not.toContain('drizzle-kit migrate');
      resolved.runners.forEach(runner => operationalRunners.add(runner));
    }

    expect([...operationalRunners]).toEqual([CANONICAL_RUNNER]);
    expect(operationalRunners.size, 'OPERATIONAL_PACKAGE_MIGRATION_RUNNER_COUNT').toBe(1);
  });

  it('allows only the approved CI migration command in every workflow', () => {
    const manifest = readPackageManifest();
    const workflowFiles = trackedWorkflowFiles();

    expect(workflowFiles).toEqual([
      '.github/workflows/agent-b04-acceptance.yml',
      '.github/workflows/ci.yml',
      '.github/workflows/frontend-build.yml',
    ]);

    for (const workflow of workflowFiles) {
      const source = read(workflow);
      expect(migrationSignals(source)).not.toContain('drizzle-kit push');
      expect(migrationSignals(source)).not.toContain('drizzle-kit migrate');
      expect(migrationSignals(source)).not.toContain('apply-schema');
      expect(migrationSignals(source)).not.toContain('push-schema');
      expect(migrationSignals(source).filter(signal => /run-.*migration/.test(signal))).toEqual([]);

      const references = scriptReferences(source);
      for (const reference of references) {
        if (!manifest.scripts[reference]) continue;
        if (!isMigrationCapable(reference, manifest)) continue;
        expect(
          [
            'db:migrate:test',
            'db:authority:check',
            'db:authority:consumer-contract',
            'db:authority:lifecycle',
            'db:verify:ci',
          ],
          `${workflow} may only invoke an approved canonical CI migration or verification wrapper.`,
        ).toContain(reference);
      }
    }

    const ci = read('.github/workflows/ci.yml');
    const isolatedB04 = read('.github/workflows/agent-b04-acceptance.yml');
    expect(isolatedB04).toContain('workflow_dispatch:');
    expect(isolatedB04).toContain(
      "if: github.actor == 'Doscoding187' && github.ref == 'refs/heads/main'",
    );
    expect(isolatedB04).toContain('APPROVED_SOURCE_SHA: f4f6af0100fb80297c7eb47cfe790702a1b22391');
    expect(isolatedB04).not.toContain('actions/checkout@');
    expect(isolatedB04).toContain(
      'git fetch --no-tags --depth=1 --no-recurse-submodules origin "$APPROVED_SOURCE_SHA"',
    );
    expect(isolatedB04).toContain('test "$(git rev-parse HEAD)" = "$APPROVED_SOURCE_SHA"');
    // The isolated CI contract provisions migration privileges before the fresh
    // chain, then every job that needs a database independently applies its own
    // fresh chain. The jobs that do so are named, so a new job that reaches the
    // database has to be added here deliberately rather than slip in.
    const CHAIN_JOBS = [
      'db-contract-verification',
      'test',
      'browser-journey',
      'vm-three-verification',
    ];
    for (const job of CHAIN_JOBS) {
      const block = ci.match(new RegExp(`\\n  ${job}:[\\s\\S]*?(?=\\n  [a-z-]+:)`))?.[0] ?? '';
      expect(block, `${job} must apply its own fresh canonical chain`).toContain(
        'pnpm db:migrate:test',
      );
    }
    expect(ci.match(/pnpm db:migrate:test/g)).toHaveLength(CHAIN_JOBS.length);
    expect(ci.match(/pnpm db:authority:consumer-contract/g)).toHaveLength(1);
    expect(ci.match(/pnpm db:verify:ci/g)).toHaveLength(1);
  });

  it('keeps every operational startup and deployment path migration-free', () => {
    const manifest = readPackageManifest();
    const startupScripts = [
      'start',
      'start:prod',
      'start:prod:core',
      'start:server',
      'start:server:prodlike',
      'start:hosted:api',
      'email:supervisor',
      'lead-delivery:worker',
      'launch:worker-admission',
    ];

    for (const name of startupScripts) {
      const resolved = resolvePackageScript(name, manifest);
      expect(resolved.signals, `${name} must not resolve to a migration authority.`).toEqual([]);
      expect(resolved.runners, `${name} must not resolve to a migration runner.`).toEqual(
        new Set(),
      );
    }

    const operationalSources = [
      'server/_core/start.ts',
      'server/_core/index.ts',
      'scripts/start-production.ts',
      ...deploymentFiles(),
    ];

    for (const file of operationalSources) {
      const source = read(file);
      expect(
        migrationSignals(source),
        `${file} must not contain a migration execution path.`,
      ).toEqual([]);
      expect(source).not.toContain('db:migrate');
      expect(source).not.toContain('db:migrate:test');
    }

    expect(read('deployment/railway-api-service-settings.json')).toContain(
      '"startCommand": "node --import tsx server/_core/start.ts"',
    );
    expect(read('railway.email-worker.json')).toContain('"startCommand": "pnpm email:supervisor"');
    expect(read('railway.lead-job.json')).toContain('"startCommand": "pnpm lead-delivery:worker"');
  });

  it('proves top-level canonical discovery excludes archived SQL', () => {
    const runner = read(CANONICAL_RUNNER);
    const migrationsDirectory = join(ROOT, 'server', 'migrations');
    const archiveDirectory = join(migrationsDirectory, '_archived');
    const activeSqlFiles = readdirSync(migrationsDirectory)
      .filter(file => file.endsWith('.sql'))
      .sort();
    const executionManifest = JSON.parse(read('server/migrations/manifest.json')) as {
      historyTable: string;
      attemptTable: string;
      expectedHead: string;
      migrations: Array<{
        sequence: number;
        filename: string;
        checksum: string;
        parent: string | null;
        parentChecksum: string | null;
      }>;
    };
    const manifestFiles = executionManifest.migrations.map(entry => entry.filename);
    const archivedSqlFiles = readdirSync(archiveDirectory, { recursive: true })
      .filter(file => String(file).endsWith('.sql'))
      .map(String);

    expect(runner).toContain('loadAndValidateMigrationManifest');
    expect(runner).not.toContain('readdirSync');
    expect(activeSqlFiles).toEqual([...manifestFiles].sort());
    expect(executionManifest.expectedHead).toBe(manifestFiles.at(-1));
    const baseline = executionManifest.migrations.find(entry => entry.sequence === 0);
    const incremental = executionManifest.migrations.find(entry => entry.sequence === 1);
    const taxonomy = executionManifest.migrations.find(entry => entry.sequence === 2);
    const measurements = executionManifest.migrations.find(entry => entry.sequence === 3);
    const location = executionManifest.migrations.find(entry => entry.sequence === 4);
    const manualLocation = executionManifest.migrations.find(entry => entry.sequence === 5);
    const developmentSupersessions = executionManifest.migrations.find(
      entry => entry.sequence === 6,
    );
    const launchAccess = executionManifest.migrations.find(entry => entry.sequence === 7);
    expect(incremental).toMatchObject({
      filename: '0001_public_search_to_lead_reliability_sequenced.sql',
      parent: baseline?.filename,
      parentChecksum: baseline?.checksum,
    });
    expect(taxonomy).toMatchObject({
      sequence: 2,
      filename: '0002_canonical_property_taxonomy.sql',
      parent: incremental?.filename,
      parentChecksum: incremental?.checksum,
      checksum: 'a0ac7ae582fa0b1910211bc20d99ba13064e74ac00d3413681b77a1476808801',
    });
    expect(measurements).toMatchObject({
      sequence: 3,
      filename: '0003_canonical_property_measurements.sql',
      parent: taxonomy?.filename,
      parentChecksum: taxonomy?.checksum,
      checksum: 'e0b199683c211064257cc8b1b518ab2323120c48140e55d4e1df2dee43761aa7',
    });
    expect(location).toMatchObject({
      sequence: 4,
      filename: '0004_canonical_listing_location.sql',
      parent: measurements?.filename,
      parentChecksum: measurements?.checksum,
      checksum: '10a1ab6089c2b066e3565b8c5d061d4f7a70bf577974db8d2ce9388139cf8a6e',
    });
    expect(manualLocation).toMatchObject({
      sequence: 5,
      filename: '0005_manual_location_without_coordinates.sql',
      parent: location?.filename,
      parentChecksum: location?.checksum,
      checksum: '8f1e3c8481dc606a89d3fc8e01ffc72fecd02e7aa15cfb4b889a7a78d4abf51b',
    });
    expect(developmentSupersessions).toMatchObject({
      sequence: 6,
      filename: '0006_development_supersessions.sql',
      parent: manualLocation?.filename,
      parentChecksum: manualLocation?.checksum,
      checksum: '9171fe61ba526321847ef9615fe0121cd1e89812f4e8ef71c26350db37ae5655',
    });
    expect(launchAccess).toMatchObject({
      sequence: 7,
      filename: '0007_paid_launch_access_invoice_term.sql',
      parent: developmentSupersessions?.filename,
      parentChecksum: developmentSupersessions?.checksum,
      checksum: '84565313674a13833cf033e16a91ee8785bc722d412ae02aecb6a2a19200ab46',
    });
    expect(manifestFiles).toEqual([
      '0000_canonical_launch_baseline.sql',
      '0001_public_search_to_lead_reliability_sequenced.sql',
      '0002_canonical_property_taxonomy.sql',
      '0003_canonical_property_measurements.sql',
      '0004_canonical_listing_location.sql',
      '0005_manual_location_without_coordinates.sql',
      '0006_development_supersessions.sql',
      '0007_paid_launch_access_invoice_term.sql',
      '0008_developer_organisations.sql',
      '0009_developer_organisation_memberships.sql',
      '0010_catalogue_publishers.sql',
      '0011_catalogue_publisher_developments.sql',
      '0012_catalogue_publisher_properties.sql',
      '0013_catalogue_publisher_leads.sql',
      '0014_catalogue_publisher_drafts.sql',
      '0015_catalogue_publisher_distribution_partnerships.sql',
      '0016_catalogue_publisher_distribution_access.sql',
      '0017_distribution_publisher_authority.sql',
      '0018_distribution_access_publisher_authority.sql',
      '0019_development_launch_date.sql',
      '0020_land_parcels.sql',
      '0021_land_assets.sql',
      '0022_land_asset_parcels.sql',
      '0023_land_listing_links.sql',
      '0024_land_claims.sql',
      '0025_land_evidence_documents.sql',
      '0026_land_marketing_authorities.sql',
      '0027_land_verification_assertions.sql',
      '0028_land_assertion_evidence.sql',
      '0029_land_verification_events.sql',
      '0030_land_conflict_cases.sql',
      '0031_land_review_cases.sql',
      '0032_land_review_events.sql',
      '0033_land_evidence_access_audit.sql',
      '0034_listing_lead_association.sql',
      '0035_commercial_assets.sql',
      '0036_commercial_spaces.sql',
      '0037_commercial_space_specifications.sql',
      '0038_commercial_availabilities.sql',
      '0039_commercial_availability_economics.sql',
      '0040_commercial_availability_listing_links.sql',
      '0041_commercial_availability_freshness_semantics.sql',
      '0042_commercial_economics_value_state_semantics.sql',
      '0043_commercial_specification_value_state_integrity.sql',
      '0044_commercial_positive_availability_provenance.sql',
      '0045_commercial_space_positive_area_integrity.sql',
      '0046_commercial_office_quote_terms_sequenced.sql',
      '0047_commercial_gross_rental_component.sql',
      '0048_commercial_lease_terms.sql',
      '0049_commercial_lead_contexts.sql',
      '0050_commercial_asset_physical_location.sql',
      '0051_sl_places.sql',
      '0052_sl_spaces.sql',
      '0053_sl_space_availability.sql',
      '0054_sl_space_specifications.sql',
      '0055_sl_place_household.sql',
      '0056_sl_verifications.sql',
      '0057_sl_lead_contexts.sql',
      '0058_sl_messages.sql',
      '0059_sl_moderation_queue.sql',
      '0060_sl_space_availability_bills.sql',
      '0061_sl_messages_authorship.sql',
      '0062_agent_launch_access_full_capabilities.sql',
      '0063_agent_launch_access_earnings_feature.sql',
      '0064_auth_session_security.sql',
      '0065_auth_verification_token_cleanup.sql',
      '0066_favorites_user_property_deduplicate.sql',
      '0067_favorites_user_property_unique.sql',
      '0068_recently_viewed_activity_cleanup.sql',
      '0069_recently_viewed_listing_required.sql',
      '0070_recently_viewed_user_listing_unique.sql',
      '0071_recently_viewed_user_recency_index.sql',
      '0072_retire_legacy_prospect_favorites.sql',
      '0073_retire_legacy_scheduled_viewings.sql',
      '0074_retire_legacy_prospects.sql',
      '0075_recently_viewed_microsecond_recency.sql',
      '0076_lead_delivery_relational_authority.sql',
      '0077_bundle_attribution_relational_authority.sql',
      '0078_retire_unreachable_partner_leads.sql',
      '0079_explore_engagement_event_identity.sql',
      '0080_service_lead_request_idempotency.sql',
      '0081_explore_analytics_query_index.sql',
      '0082_explore_engagement_retention_indexes.sql',
      '0083_billing_provider_event_identity.sql',
      '0084_billing_provider_event_retry_budget.sql',
      '0085_billing_billable_accounts.sql',
      '0086_billing_billable_accounts_not_null.sql',
      '0087_billing_provider_event_leases.sql',
      '0088_retire_obsolete_billing_families.sql',
      '0089_retire_disconnected_analytics_aggregations.sql',
      '0090_retire_disconnected_boost_campaigns.sql',
      '0091_transactional_email_deliveries.sql',
      '0092_transactional_email_attempts.sql',
      '0093_user_onboarding_state_primary_key.sql',
      '0094_content_topics_primary_key.sql',
      '0095_user_founder_authority.sql',
      '0096_user_founder_authority_unique.sql',
      '0097_place_authority_place.sql',
      '0098_place_authority_place_name.sql',
      '0099_place_authority_place_relationship.sql',
      '0100_place_authority_place_evidence.sql',
      '0101_place_authority_place_external_mapping.sql',
      '0102_place_authority_search_area.sql',
      '0103_place_authority_search_area_member.sql',
      '0104_saved_searches_canonical_place_reference.sql',
      '0105_saved_searches_canonical_place_reference_fk.sql',
      '0106_listings_canonical_place_reference.sql',
      '0107_listings_canonical_place_reference_index.sql',
      '0108_listings_canonical_place_reference_fk.sql',
      '0109_properties_canonical_place_reference.sql',
      '0110_properties_canonical_place_reference_index.sql',
      '0111_properties_canonical_place_reference_fk.sql',
      '0112_legal_releases.sql',
      '0113_legal_active_release.sql',
      '0114_user_legal_acceptances.sql',
      '0115_non_geographic_place_search_eligibility.sql',
      '0116_development_inventory_mode.sql',
      '0117_development_inventory_items.sql',
      '0118_unit_type_inventory_mode_projections.sql',
      '0119_unit_type_transaction_mode_projections.sql',
      '0120_unit_type_sold_inventory_projections.sql',
      '0121_unit_type_available_inventory_prices.sql',
      '0122_development_inventory_allocation_notes.sql',
      '0123_development_team_contacts.sql',
      '0124_development_phase_archival.sql',
      '0125_distribution_selected_practitioners.sql',
      '0126_distribution_listing_lead_queue.sql',
      '0127_distribution_listing_lead_queue_events.sql',
      '0128_distribution_referral_intake_policy_releases.sql',
      '0129_distribution_referral_intake_sessions.sql',
      '0130_distribution_referral_intake_evidence.sql',
      '0131_distribution_referral_intake_events.sql',
      '0132_distribution_referral_projection_terms.sql',
      '0133_distribution_application_requirement_document_fk_drop.sql',
      '0134_distribution_application_requirement_document_link_drop.sql',
      '0135_distribution_deal_requirement_document_fk_drop.sql',
      '0136_distribution_deal_requirement_document_link_drop.sql',
      '0137_distribution_deal_referral_received_stage.sql',
      '0138_distribution_deal_event_from_referral_received_stage.sql',
      '0139_distribution_deal_event_to_referral_received_stage.sql',
      '0140_distribution_deal_referral_received_backfill.sql',
      '0141_distribution_deal_required_document_fk_restrict.sql',
      '0142_distribution_deal_document_deliveries_sequenced.sql',
      '0143_distribution_deal_document_delivery_file_reference.sql',
      '0144_distribution_prospect_check_fits.sql',
      '0145_distribution_prospect_check_fit_matches.sql',
      '0146_distribution_deal_prospect_check_fit_reference.sql',
      '0147_distribution_deal_prospect_check_fit_foreign_key.sql',
      '0148_distribution_prospect_check_fit_prospect_names.sql',
      '0149_service_provider_reviews_moderation.sql',
      '0150_service_provider_reviews_moderation_index.sql',
      '0151_service_provider_review_reports_sequenced.sql',
      '0152_service_provider_review_reports_reporter_created_index.sql',
      '0153_distribution_referrer_search_assessments.sql',
      '0154_development_phases_development_id_id_unique.sql',
      '0155_development_place_assignments.sql',
      '0156_distribution_check_fit_location_label.sql',
      '0157_developments_canonical_place_only.sql',
      '0158_explore_content_canonical_place_column.sql',
      '0159_explore_content_canonical_place_index.sql',
      '0160_explore_content_canonical_place_fk.sql',
      '0161_listings_retire_numeric_geography.sql',
      '0162_properties_retire_numeric_geography.sql',
      '0163_land_parcels_canonical_place_column.sql',
      '0164_land_parcels_canonical_place_index.sql',
      '0165_land_parcels_canonical_place_fk.sql',
      '0166_commercial_assets_canonical_place_column.sql',
      '0167_commercial_assets_canonical_place_index.sql',
      '0168_commercial_assets_canonical_place_fk.sql',
      '0169_shared_living_places_canonical_place_column.sql',
      '0170_shared_living_places_canonical_place_index.sql',
      '0171_shared_living_places_canonical_place_fk.sql',
      '0172_drop_location_analytics_tables.sql',
      '0173_drop_location_provider_mappings.sql',
      '0174_drop_legacy_location_support_tables.sql',
      '0175_drop_suburbs_table.sql',
      '0176_drop_cities_table.sql',
      '0177_drop_provinces_table.sql',
      '0178_drop_locations_table.sql',
      '0179_services_canonical_place_columns.sql',
      '0180_service_provider_locations_canonical_place_index.sql',
      '0181_service_provider_locations_canonical_place_fk.sql',
      '0182_service_leads_canonical_place_column.sql',
      '0183_service_leads_canonical_place_index.sql',
      '0184_service_leads_canonical_place_fk.sql',
      '0185_demand_campaign_canonical_place_column.sql',
      '0186_demand_campaign_canonical_place_index.sql',
      '0187_demand_campaign_canonical_place_fk.sql',
      '0188_drop_demand_campaign_city.sql',
      '0189_drop_demand_campaign_suburb.sql',
      '0190_drop_demand_campaign_province.sql',
      '0191_seller_prospects_canonical_place_column.sql',
      '0192_seller_prospects_canonical_place_index.sql',
      '0193_seller_prospects_canonical_place_fk.sql',
      '0194_drop_seller_prospects_legacy_area_index.sql',
      '0195_drop_seller_prospects_suburb.sql',
      '0196_drop_seller_prospects_city.sql',
      '0197_drop_seller_prospects_province.sql',
      '0198_services_provider_website_onboarding.sql',
      '0199_services_provider_projects.sql',
      '0200_services_provider_credentials.sql',
      '0201_create_location_billboard_advertisers.sql',
      '0202_create_location_billboard_slots.sql',
      '0203_create_location_billboard_campaigns.sql',
      '0204_create_location_billboard_click_events.sql',
      '0205_location_billboard_campaign_destination.sql',
      '0206_sl_responsible_parties.sql',
      '0207_sl_listing_authorities.sql',
      '0208_sl_listing_authority_evidence.sql',
      '0209_sl_listing_authority_events.sql',
      '0210_sl_space_publication_lifecycle.sql',
      '0211_sl_space_rent_basis.sql',
      '0212_sl_space_lifecycle_backfill.sql',
      '0213_sl_moderation_space_target.sql',
      '0214_sl_place_media.sql',
      '0215_sl_space_media.sql',
      '0216_sl_place_specifications.sql',
      '0217_sl_place_display_name.sql',
      '0218_sl_place_publication_lifecycle.sql',
      '0219_add_agency_discovery_coverage_state.sql',
      '0220_create_agency_service_areas.sql',
      '0221_create_agency_services.sql',
      '0222_create_agency_specialisations.sql',
      '0223_agent_profile_submission.sql',
    ]);
    expect(executionManifest.expectedHead).toBe('0223_agent_profile_submission.sql');
    expect(archivedSqlFiles.length).toBeGreaterThan(0);
    expect(activeSqlFiles.some(file => file.includes('_archived'))).toBe(false);
    expect(executionManifest.historyTable).toBe('sql_migration_history');
    expect(executionManifest.attemptTable).toBe('sql_migration_attempts');
    expect(runner).toContain('checksum drift');
    expect(runner).toContain('await acquireMigrationLock(connection, manifest.document.lockName)');
    expect(runner.indexOf('await recordMigrationSuccess(')).toBeGreaterThan(
      runner.indexOf('await executeMigrationStatement(input.connection, statement)'),
    );
    expect(runner).toContain('accepted old head');
    expect(runner).toContain('incomplete or failed attempt');
    expect(runner).toContain('process.exit(1)');
    expect(basename(migrationsDirectory)).toBe('migrations');
  });
});
