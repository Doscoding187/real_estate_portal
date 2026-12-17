import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as schema from '../../../drizzle/schema';
import { loadAndValidateMigrationManifest } from '../../migrations/migrationManifest';
import { normalizedDesiredSchema } from './schemaCongruency';

/**
 * Runtime grants for the four tables created by migrations 0201-0204.
 * Migration 0205 only adds a destination column to
 * location_billboard_campaigns, which is covered by this delta.
 */
export const RUNTIME_GRANT_0205_TABLES = [
  {
    table: 'location_billboard_advertisers',
    privileges: ['SELECT', 'INSERT', 'UPDATE'],
    callSites: [
      'server/services/locationBillboardService.ts:290,332,374,397,455 (select), 297,353 (insert), 340,407 (update)',
    ],
  },
  {
    table: 'location_billboard_slots',
    privileges: ['SELECT', 'INSERT', 'UPDATE'],
    callSites: [
      'server/services/locationBillboardService.ts:492,554 (select), 502 (insert), 510 (update)',
    ],
  },
  {
    table: 'location_billboard_campaigns',
    privileges: ['SELECT', 'INSERT', 'UPDATE'],
    callSites: [
      'server/services/locationBillboardService.ts (campaign select/insert/update paths); server/services/locationBillboardPromotion.ts',
    ],
  },
  {
    table: 'location_billboard_click_events',
    privileges: ['SELECT', 'INSERT'],
    callSites: [
      'server/services/locationBillboardService.ts:1538 (INSERT IGNORE), 1547-1553 (select/group)',
    ],
  },
] as const;

const DATABASE = 'propertylistify_database';
const RUNTIME_USER = 'propertylistify_app_runtime';
const EXPECTED_TABLE_COUNT = 231;
const EXPECTED_MIGRATION_COUNT = 206;
const EXPECTED_HEAD = '0205_location_billboard_campaign_destination.sql';
const EXPECTED_MANIFEST_DIGEST =
  '5e60f8b438974002754ddff2892435aeabbc2714af200b70713ff9a739342217';
const EXPECTED_MODEL_DIGEST =
  '3187b245999ec9b49e4e316c5c60329ead4be64bd37dfa7ed4fc5d94cff55e68';

// Tables added by migrations after 0205 (0206-0218 Shared Living tables).
// Set aside when checking that the 0205 table inventory is intact in a
// later-head tree, mirroring the 0197 successor-window pattern.
const LATER_ADDITIVE_TABLES = [
  'sl_listing_authorities',
  'sl_listing_authority_events',
  'sl_listing_authority_evidence',
  'sl_place_media',
  'sl_place_specifications',
  'sl_responsible_parties',
  'sl_space_media',
  'agency_service_areas',
  'agency_services',
  'agency_specialisations',
] as const;
// sha256(JSON of [filename, checksum] for the first 206 migrations, 0000-0205).
const EXPECTED_PREFIX_DIGEST =
  '2f931cee2febf71178b4ee838c0b179dd33fa8b12eff9f5383f6d0d1eb649e20';
// sha256(JSON of the sorted 231-table inventory at 0205).
const EXPECTED_TABLE_LIST_DIGEST =
  '27483571bf4bb362c71d3d2d5f10bca8228beb7b5983cb770ee9d79915b689d8';
// sha256(JSON of the normalized definitions of the 4 granted tables, sorted
// by name). Unchanged since 0205: later windows add only unrelated tables.
const EXPECTED_GRANTED_TABLES_DIGEST =
  '7c1ca0e57aefc19b859f00039d8422612a48176b1a26e66ab324463f96558c99';

const sha256 = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Creates a source-bound, offline-only delta for the 4 runtime tables added
 * after 0200. It never opens a connection and exposes no apply operation.
 */
export function runtimeGrant0205Plan(
  root = process.cwd(),
  options: { desiredTables?: ReadonlyArray<{ name: string }> } = {},
) {
  const inventory = JSON.parse(
    readFileSync(resolve(root, 'drizzle/schema/canonical-model-inventory.json'), 'utf8'),
  ) as { tableCount: number; structuralDigest: string; tables: string[] };
  const manifest = loadAndValidateMigrationManifest({
    migrationsDirectory: resolve(root, 'server/migrations'),
  });
  const names = RUNTIME_GRANT_0205_TABLES.map(item => item.table);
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
    sha256(originalTables) === EXPECTED_TABLE_LIST_DIGEST &&
    sha256(
      (options.desiredTables ?? normalizedDesiredSchema(schema).tables)
        .filter(table => (names as string[]).includes(table.name))
        .sort((left, right) => left.name.localeCompare(right.name)),
    ) === EXPECTED_GRANTED_TABLES_DIGEST;
  if (
    !(exactAtHead || successorOfHead) ||
    names.length !== 4 ||
    new Set(names).size !== names.length ||
    names.some(name => !inventory.tables.includes(name))
  ) {
    throw new Error('0205 runtime grant plan refused: migration lineage or table inventory changed.');
  }

  const account = `'${RUNTIME_USER}'@'%'`;
  const grants = RUNTIME_GRANT_0205_TABLES.map(
    ({ table, privileges }) =>
      `GRANT ${privileges.join(', ')} ON \`${DATABASE}\`.\`${table}\` TO ${account}`,
  );
  const revokes = RUNTIME_GRANT_0205_TABLES.map(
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
    tables: RUNTIME_GRANT_0205_TABLES,
    revokes,
    grants,
    applyAuthority: 'none' as const,
    broadGrantNote:
      'Re-derive this plan if the live probe shows database-wide, global, role-derived, or other broad grants.',
  };
  return { ...binding, planDigest: sha256(binding) };
}
