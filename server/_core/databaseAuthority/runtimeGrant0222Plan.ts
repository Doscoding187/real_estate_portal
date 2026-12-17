import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadAndValidateMigrationManifest } from '../../migrations/migrationManifest';

/**
 * Runtime grants for the three tables created by migrations 0220-0222
 * (agency-declared discovery service areas, services and property
 * specialisations). Migration 0219 adds a column to the existing `agencies`
 * table covered by existing table-scoped runtime grants.
 */
export const RUNTIME_GRANT_0222_TABLES = [
  {
    table: 'agency_service_areas',
    privileges: ['SELECT', 'INSERT', 'DELETE'],
    callSites: [
      'server/services/agencyDiscoveryManagementService.ts (select/delete/insert); server/services/agencyPublicProfileService.ts (select)',
    ],
  },
  {
    table: 'agency_services',
    privileges: ['SELECT', 'INSERT', 'DELETE'],
    callSites: [
      'server/services/agencyDiscoveryManagementService.ts (select/delete/insert); server/services/agencyPublicProfileService.ts (select)',
    ],
  },
  {
    table: 'agency_specialisations',
    privileges: ['SELECT', 'INSERT', 'DELETE'],
    callSites: [
      'server/services/agencyDiscoveryManagementService.ts (select/delete/insert); server/services/agencyPublicProfileService.ts (select)',
    ],
  },
] as const;

const DATABASE = 'propertylistify_database';
const RUNTIME_USER = 'propertylistify_app_runtime';
const EXPECTED_TABLE_COUNT = 241;
const EXPECTED_MIGRATION_COUNT = 223;
const EXPECTED_HEAD = '0222_create_agency_specialisations.sql';
const EXPECTED_MANIFEST_DIGEST =
  '03c432f7262df96da3b3fe52d86fc12d6a676d6733ae48da9d0b14404813bf16';
const EXPECTED_MODEL_DIGEST =
  'eec89583692d414ec13ecd5c781c25b13600e5a3741f51ef3889559b48f014da';

const sha256 = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Creates a source-bound, offline-only delta for the three runtime tables
 * added by the agency discovery declarations window (0219-0222). It never
 * opens a connection and exposes no apply operation.
 */
export function runtimeGrant0222Plan(root = process.cwd()) {
  const inventory = JSON.parse(
    readFileSync(resolve(root, 'drizzle/schema/canonical-model-inventory.json'), 'utf8'),
  ) as { tableCount: number; structuralDigest: string; tables: string[] };
  const manifest = loadAndValidateMigrationManifest({
    migrationsDirectory: resolve(root, 'server/migrations'),
  });
  const names = RUNTIME_GRANT_0222_TABLES.map(item => item.table);
  if (
    inventory.tableCount !== EXPECTED_TABLE_COUNT ||
    inventory.tables.length !== EXPECTED_TABLE_COUNT ||
    new Set(inventory.tables).size !== EXPECTED_TABLE_COUNT ||
    inventory.structuralDigest !== EXPECTED_MODEL_DIGEST ||
    manifest.document.expectedHead !== EXPECTED_HEAD ||
    manifest.orderedMigrations.length !== EXPECTED_MIGRATION_COUNT ||
    manifest.manifestDigest !== EXPECTED_MANIFEST_DIGEST ||
    names.length !== 3 ||
    new Set(names).size !== names.length ||
    names.some(name => !inventory.tables.includes(name))
  ) {
    throw new Error('0222 runtime grant plan refused: migration lineage or table inventory changed.');
  }

  const account = `'${RUNTIME_USER}'@'%'`;
  const grants = RUNTIME_GRANT_0222_TABLES.map(
    ({ table, privileges }) =>
      `GRANT ${privileges.join(', ')} ON \`${DATABASE}\`.\`${table}\` TO ${account}`,
  );
  const revokes = RUNTIME_GRANT_0222_TABLES.map(
    ({ table, privileges }) =>
      `REVOKE ${privileges.join(', ')} ON \`${DATABASE}\`.\`${table}\` FROM ${account}`,
  );
  const binding = {
    planVersion: 1,
    operation: 'runtime-grant-plan-only' as const,
    database: DATABASE,
    identity: RUNTIME_USER,
    expectedHead: EXPECTED_HEAD,
    expectedMigrationCount: EXPECTED_MIGRATION_COUNT,
    manifestDigest: EXPECTED_MANIFEST_DIGEST,
    expectedTableCount: EXPECTED_TABLE_COUNT,
    expectedModelDigest: EXPECTED_MODEL_DIGEST,
    tables: RUNTIME_GRANT_0222_TABLES,
    revokes,
    grants,
    applyAuthority: 'none' as const,
    broadGrantNote:
      'Re-derive this plan if the live probe shows database-wide, global, role-derived, or other broad grants.',
  };
  return { ...binding, planDigest: sha256(binding) };
}
