import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadAndValidateMigrationManifest } from '../../migrations/migrationManifest';

/**
 * Runtime grants for the three tables created by migrations 0220-0222
 * (agency-declared discovery service areas, services and property
 * specialisations). Migration 0219 adds a column to the existing `agencies`
 * table covered by existing table-scoped runtime grants. Migration 0223
 * adds a column to agents and requires no change to this grant set.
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
const EXPECTED_MIGRATION_COUNT = 224;
const EXPECTED_HEAD = '0223_agent_profile_submission.sql';
const EXPECTED_MANIFEST_DIGEST =
  'e4d9bc9db3852b7fd2532b7a5d5f8e11f975dba456529f3db830cf18f3754a1d';
const EXPECTED_MODEL_DIGEST =
  'abb566374f93511408db67c1f203fc55a7b2d9601790aba67840b4f8361b7831';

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
