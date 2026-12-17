import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadAndValidateMigrationManifest } from '../../migrations/migrationManifest';

/**
 * Runtime grants for the seven tables created by migrations 0206-0218
 * (Shared Living, renumbered from its unpublished 0198-0210 draft range to
 * follow the billboard 0201-0205 window). Migrations 0210-0213 and 0217-0218
 * only alter earlier Shared Living tables covered elsewhere, so they need
 * no new grant.
 */
export const RUNTIME_GRANT_0218_TABLES = [
  {
    table: 'sl_responsible_parties',
    privileges: ['SELECT', 'INSERT', 'UPDATE'],
    callSites: [
      'server/services/sharedLivingWorkflowService.ts, server/services/sharedLivingEnquiryService.ts (select/insert/update)',
    ],
  },
  {
    table: 'sl_listing_authorities',
    privileges: ['SELECT', 'INSERT', 'UPDATE'],
    callSites: [
      'server/services/sharedLivingWorkflowService.ts, server/services/sharedLivingEnquiryService.ts (select/insert/update)',
    ],
  },
  {
    table: 'sl_listing_authority_evidence',
    privileges: ['SELECT', 'INSERT'],
    callSites: [
      'server/services/sharedLivingWorkflowService.ts (insert evidence, select)',
    ],
  },
  {
    table: 'sl_listing_authority_events',
    privileges: ['SELECT', 'INSERT'],
    callSites: [
      'server/services/sharedLivingWorkflowService.ts (insert events, select)',
    ],
  },
  {
    table: 'sl_place_media',
    privileges: ['SELECT', 'INSERT', 'UPDATE'],
    callSites: [
      'server/services/sharedLivingWorkflowService.ts (select/insert/update)',
    ],
  },
  {
    table: 'sl_space_media',
    privileges: ['SELECT', 'INSERT', 'UPDATE'],
    callSites: [
      'server/services/sharedLivingWorkflowService.ts (select/insert/update)',
    ],
  },
  {
    table: 'sl_place_specifications',
    privileges: ['SELECT', 'INSERT', 'UPDATE'],
    callSites: [
      'server/services/sharedLivingWorkflowService.ts (select/insert/update)',
    ],
  },
] as const;

const DATABASE = 'propertylistify_database';
const RUNTIME_USER = 'propertylistify_app_runtime';
const EXPECTED_TABLE_COUNT = 238;
const EXPECTED_MIGRATION_COUNT = 219;
const EXPECTED_HEAD = '0218_sl_place_publication_lifecycle.sql';
const EXPECTED_MANIFEST_DIGEST =
  '6a08b783f489a683b2274ac68c83e81c220d4cd8ac9803130e4f76edcde02ac8';
const EXPECTED_MODEL_DIGEST =
  '981d468cae334e4a1635c414a9e407c0fd03fcb0ad75de799412a035d82859fc';
// Tables added by migrations after 0218 (0220-0222 agency discovery tables).
const LATER_ADDITIVE_TABLES = [
  'agency_service_areas',
  'agency_services',
  'agency_specialisations',
] as const;
// sha256(JSON of [filename, checksum] for the first 219 migrations, 0000-0218).
const EXPECTED_PREFIX_DIGEST =
  '443da67c46010d7e50c76afca16a09d335df70e7dd030a5e61d5cd758c3275f7';
// sha256(JSON of the sorted 238-table inventory at 0218).
const EXPECTED_TABLE_LIST_DIGEST =
  '79bd721cfe2ce0118b02a93cd92d08cf4c76c0bd666dff7867d06d71ca0fdd65';

const sha256 = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Creates a source-bound, offline-only delta for the 7 runtime tables added
 * after 0205. It never opens a connection and exposes no apply operation.
 */
export function runtimeGrant0218Plan(root = process.cwd()) {
  const inventory = JSON.parse(
    readFileSync(resolve(root, 'drizzle/schema/canonical-model-inventory.json'), 'utf8'),
  ) as { tableCount: number; structuralDigest: string; tables: string[] };
  const manifest = loadAndValidateMigrationManifest({
    migrationsDirectory: resolve(root, 'server/migrations'),
  });
  const names = RUNTIME_GRANT_0218_TABLES.map(item => item.table);
  const exactAtHead =
    inventory.tableCount === EXPECTED_TABLE_COUNT &&
    inventory.tables.length === EXPECTED_TABLE_COUNT &&
    new Set(inventory.tables).size === EXPECTED_TABLE_COUNT &&
    inventory.structuralDigest === EXPECTED_MODEL_DIGEST &&
    manifest.document.expectedHead === EXPECTED_HEAD &&
    manifest.orderedMigrations.length === EXPECTED_MIGRATION_COUNT &&
    manifest.manifestDigest === EXPECTED_MANIFEST_DIGEST;
  const ordered = manifest.orderedMigrations;
  const laterTables = new Set<string>(LATER_ADDITIVE_TABLES);
  const originalTables = inventory.tables.filter(table => !laterTables.has(table)).sort();
  const successorOfHead =
    !exactAtHead &&
    ordered.length > EXPECTED_MIGRATION_COUNT &&
    ordered[EXPECTED_MIGRATION_COUNT - 1].filename === EXPECTED_HEAD &&
    sha256(
      ordered.slice(0, EXPECTED_MIGRATION_COUNT).map(entry => [entry.filename, entry.checksum]),
    ) === EXPECTED_PREFIX_DIGEST &&
    ordered[EXPECTED_MIGRATION_COUNT].parent === EXPECTED_HEAD &&
    ordered[EXPECTED_MIGRATION_COUNT].parentChecksum ===
      ordered[EXPECTED_MIGRATION_COUNT - 1].checksum &&
    inventory.tableCount === inventory.tables.length &&
    new Set(inventory.tables).size === inventory.tables.length &&
    originalTables.length === EXPECTED_TABLE_COUNT &&
    sha256(originalTables) === EXPECTED_TABLE_LIST_DIGEST;
  if (
    !(exactAtHead || successorOfHead) ||
    names.length !== 7 ||
    new Set(names).size !== names.length ||
    names.some(name => !inventory.tables.includes(name))
  ) {
    throw new Error('0218 runtime grant plan refused: migration lineage or table inventory changed.');
  }

  const account = `'${RUNTIME_USER}'@'%'`;
  const grants = RUNTIME_GRANT_0218_TABLES.map(
    ({ table, privileges }) =>
      `GRANT ${privileges.join(', ')} ON \`${DATABASE}\`.\`${table}\` TO ${account}`,
  );
  const revokes = RUNTIME_GRANT_0218_TABLES.map(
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
    tables: RUNTIME_GRANT_0218_TABLES,
    revokes,
    grants,
    applyAuthority: 'none' as const,
    broadGrantNote:
      'Re-derive this plan if the live probe shows database-wide, global, role-derived, or other broad grants.',
  };
  return { ...binding, planDigest: sha256(binding) };
}
