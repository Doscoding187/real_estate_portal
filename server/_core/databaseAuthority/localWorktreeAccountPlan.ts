import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadAndValidateMigrationManifest, parseSqlStatements } from '../../migrations/migrationManifest';
import { buildIsolatedCiGrantPlan } from './isolatedCiCredentials';
import { LEGAL_RUNTIME_GRANT_TABLES } from './legalRuntimeGrantPlan';
import { runtimeGrant0197Plan, RUNTIME_GRANT_0197_TABLES } from './runtimeGrant0197Plan';
import { RUNTIME_GRANT_0200_TABLES } from './runtimeGrant0200Plan';
import { RUNTIME_GRANT_0205_TABLES } from './runtimeGrant0205Plan';
import { RUNTIME_GRANT_0218_TABLES } from './runtimeGrant0218Plan';
import { runtimeGrant0222Plan, RUNTIME_GRANT_0222_TABLES } from './runtimeGrant0222Plan';
import {
  deriveLocalWorktreeAccountName,
  LOCAL_WORKTREE_CREDENTIAL_ROLES,
  type LocalWorktreeCredentialBinding,
  type LocalWorktreeCredentialRole,
} from './localWorktreeCredentialStore';

export const EXPECTED_MANIFEST_DIGEST = 'e4d9bc9db3852b7fd2532b7a5d5f8e11f975dba456529f3db830cf18f3754a1d';
export const EXPECTED_MODEL_DIGEST = 'abb566374f93511408db67c1f203fc55a7b2d9601790aba67840b4f8361b7831';
export const EXPECTED_MIGRATION_HEAD = '0223_agent_profile_submission.sql';
export const EXPECTED_MIGRATION_COUNT = 224;
const EXPECTED_0197_MODEL_DIGEST = '869f441f3131b0f1bf4b56d416d049292bb48204918f8172d3699625c3208da7';
export const READ_ONLY_MIGRATION_TABLES = ['sql_migration_history', 'sql_migration_attempts'] as const;
// Tables written by the canonical Places reference-data adapter
// (places:prepare-national runs as the migration identity). No migration
// inserts into them, so source analysis alone would grant no DML.
const PLACE_SEED_TABLES = [
  'place',
  'place_name',
  'place_relationship',
  'place_evidence',
  'place_external_mapping',
] as const;
// The named legal-release installer applies as the migration identity: it
// reads the physical legal schema, inserts the immutable release copy, and
// switches the registration pointer. Source analysis of DDL migrations
// grants none of that DML (the tables are created once, then only written
// by the installer), so the installer-scoped privileges are declared here.
// UPDATE on legal_releases exists only for the installer's locking reads
// (SELECT ... FOR UPDATE); immutability is enforced by the installer's
// same-row collision guard, and the app runtime stays SELECT-only.
// user_legal_acceptances stays read-only for the migration identity.
const LEGAL_MIGRATION_GRANT_TABLES = [
  { table: 'legal_releases', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'legal_active_release', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'user_legal_acceptances', privileges: ['SELECT'] },
] as const;
// The canonical commercial reference adapter reads before it inserts. It does
// not update or delete catalogue rows; intake remains controlled separately.
export const COMMERCIAL_REFERENCE_MIGRATION_GRANTS = [
  { table: 'plans', privileges: ['SELECT', 'INSERT'] },
  { table: 'plan_entitlements', privileges: ['SELECT', 'INSERT'] },
] as const;
const GRANT_SOURCE_FILES = [
  'server/_core/databaseAuthority/isolatedCiCredentials.ts',
  'server/_core/databaseAuthority/runtimeGrant0197Plan.ts',
  'server/_core/databaseAuthority/runtimeGrant0200Plan.ts',
  'server/_core/databaseAuthority/runtimeGrant0205Plan.ts',
  'server/_core/databaseAuthority/runtimeGrant0218Plan.ts',
  'server/_core/databaseAuthority/runtimeGrant0222Plan.ts',
  'server/_core/databaseAuthority/canonicalPlaceRuntimeGrants.ts',
  'server/_core/databaseAuthority/legalRuntimeGrantPlan.ts',
  'server/_core/databaseAuthority/legalRuntimeGrants.ts',
  'server/_core/databaseAuthority/localWorktreeAccountPlan.ts',
  'server/_core/databaseAuthority/localWorktreeCredentialStore.ts',
  'server/_core/databaseAuthority/dataAdapters/canonicalCommercial.ts',
  'server/_core/databaseAuthority/dataAdapters/placeRelease.ts',
  'server/_core/databaseAuthority/legalReleaseInstallation.ts',
  'server/migrations/runSqlMigrations.ts',
] as const;

type CanonicalInventory = {
  tableCount: number;
  structuralDigest: string;
  tables: string[];
};

export type LocalWorktreeAccountPlan = {
  planVersion: 1;
  target: LocalWorktreeCredentialBinding;
  manifest: {
    digest: string;
    migrationCount: number;
    expectedHead: string;
    migrations: readonly { filename: string; checksum: string }[];
  };
  canonicalModel: { tableCount: number; structuralDigest: string };
  accounts: Readonly<Record<LocalWorktreeCredentialRole, string>>;
  provisioning: {
    createUserStatements: readonly string[];
    applicationOrder: readonly string[];
    executionAuthority: 'none';
  };
  runtime: {
    grantPhase: 'after-migrations';
    requiredMigrationHead: string;
    statements: readonly string[];
    grantDigest: string;
    tableCount: number;
    privilegeSummary: Readonly<Record<string, number>>;
  };
  migration: {
    grantPhase: 'before-migrations';
    statements: readonly string[];
    grantDigest: string;
    privileges: readonly string[];
    schemaPrivileges: readonly string[];
    tablePrivileges: readonly { table: string; privileges: readonly string[] }[];
    statementCounts: Readonly<Record<string, number>>;
    statementCount: number;
    migrationDmlTableCount: number;
    dataTransformations: readonly {
      filename: string;
      operation: 'INSERT' | 'UPDATE' | 'DELETE' | 'REPLACE';
      targetTables: readonly string[];
      statementDigest: string;
    }[];
    destructiveActions: readonly {
      filename: string;
      action: 'drop-table' | 'delete-rows' | 'alter-drop';
      target: string;
      statementDigest: string;
    }[];
    runnerSourceDigest: string;
    grantSourceDigests: Readonly<Record<string, string>>;
    sessionVariablePolicy: string;
  };
  readOnly: {
    grantPhase: 'before-migrations';
    statements: readonly string[];
    grantDigest: string;
  };
  planDigest: string;
  executionAuthority: 'none';
};

function sha256(value: unknown): string {
  return createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
}

export function quotedIdentifier(value: string): string {
  if (!/^[A-Za-z0-9_]+$/.test(value)) throw new Error('Local account plan refused: invalid SQL identifier.');
  return `\`${value}\``;
}

export function quotedGrantSchemaIdentifier(value: string): string {
  if (!/^[A-Za-z0-9_]+$/.test(value)) throw new Error('Local account plan refused: invalid schema grant identifier.');
  // In database-level GRANT scopes MySQL treats unescaped `_` and `%` as
  // patterns, even inside quoted identifiers. Escape them to bind the grant
  // to this exact schema. Table-level scopes use quotedIdentifier because
  // MySQL treats the database qualifier literally there.
  return `\`${value.replace(/_/g, '\\_').replace(/%/g, '\\%')}\``;
}

function quotedAccount(user: string): string {
  if (!/^[a-z0-9_]{1,32}$/.test(user)) throw new Error('Local account plan refused: invalid account name.');
  return `'${user}'@'127.0.0.1'`;
}

function renderGrant(privileges: readonly string[], scope: string, user: string): string {
  return `GRANT ${privileges.join(', ')} ON ${scope} TO ${quotedAccount(user)}`;
}

function unquoteName(value: string): string {
  // Preserve case: MySQL table names are case-sensitive on this host
  // (lower_case_table_names=0), and table-level grants must match exactly.
  return value.replace(/^`|`$/g, '');
}

function migrationTable(value: string, filename: string): string {
  const parts = value.split('.').map(unquoteName);
  if (parts.length > 1 || !/^[A-Za-z0-9_]+$/.test(parts[0] ?? '')) {
    throw new Error(`Migration privilege analysis refused: non-canonical table reference in ${filename}.`);
  }
  return parts[0];
}

function updateTables(statement: string, filename: string): { targets: string[]; referenced: string[] } {
  const setIndex = statement.search(/\bSET\b/i);
  if (setIndex < 0) throw new Error(`Migration privilege analysis refused: UPDATE without SET in ${filename}.`);
  const header = statement.slice(0, setIndex);
  const first = header.match(/^UPDATE\s+(?:LOW_PRIORITY\s+)?(?:IGNORE\s+)?(`?[a-zA-Z0-9_]+`?)(?:\s+(`?[a-zA-Z0-9_]+`?))?/i);
  if (!first) throw new Error(`Migration privilege analysis refused: UPDATE target is unknown in ${filename}.`);
  const reserved = new Set(['set', 'join', 'where', 'order', 'limit', 'partition']);
  const firstAlias = first[2] && !reserved.has(unquoteName(first[2]).toLowerCase()) ? first[2] : undefined;
  const aliasToTable = new Map<string, string>();
  const addTable = (tableToken: string, aliasToken?: string) => {
    const table = migrationTable(tableToken, filename);
    const alias = aliasToken && !reserved.has(unquoteName(aliasToken).toLowerCase()) ? aliasToken : undefined;
    aliasToTable.set(unquoteName(alias ?? tableToken), table);
    aliasToTable.set(table, table);
  };
  addTable(first[1], firstAlias);
  const joins = /\bJOIN\s+(`?[a-zA-Z0-9_]+`?)(?:\s+(`?[a-zA-Z0-9_]+`?))?/gi;
  let join: RegExpExecArray | null;
  while ((join = joins.exec(header)) !== null) addTable(join[1], join[2]);
  const setClause = statement.slice(setIndex + 3);
  const assignments = [...setClause.matchAll(/(?:^|,)\s*((?:`?[a-zA-Z0-9_]+`?\s*\.\s*)?`?[a-zA-Z0-9_]+`?)\s*=/g)];
  if (assignments.length === 0) throw new Error(`Migration privilege analysis refused: UPDATE assignments are unknown in ${filename}.`);
  const targets = new Set<string>();
  for (const assignment of assignments) {
    const lhs = assignment[1].replace(/\s+/g, '');
    const parts = lhs.split('.').map(unquoteName);
    const table = parts.length === 2 ? aliasToTable.get(parts[0]) : aliasToTable.get(unquoteName(firstAlias ?? first[1]));
    if (!table) throw new Error(`Migration privilege analysis refused: UPDATE assignment target is unknown in ${filename}.`);
    targets.add(table);
  }
  return { targets: [...targets], referenced: [...new Set(aliasToTable.values())] };
}

function addTablePrivileges(
  tablePrivileges: Map<string, Set<string>>,
  tableToken: string,
  privileges: readonly string[],
  filename: string,
): string {
  const table = migrationTable(tableToken, filename);
  const grants = tablePrivileges.get(table) ?? new Set<string>();
  // MySQL requires CREATE to grant table privileges for a table that does not
  // exist yet. The full migration plan is granted before the first migration.
  grants.add('CREATE');
  for (const privilege of privileges) grants.add(privilege);
  tablePrivileges.set(table, grants);
  return table;
}

function addReferencedTablePrivileges(
  statement: string,
  filename: string,
  tablePrivileges: Map<string, Set<string>>,
): void {
  const references = /\bREFERENCES\s+(`?[a-zA-Z0-9_]+`?)/gi;
  let match: RegExpExecArray | null;
  while ((match = references.exec(statement)) !== null) {
    addTablePrivileges(tablePrivileges, match[1], ['REFERENCES'], filename);
  }
}

function statementReadTables(statement: string, filename: string): string[] {
  const output = new Set<string>();
  const references = /\b(?:FROM|JOIN)\s+(`?[a-zA-Z0-9_]+`?)/gi;
  let match: RegExpExecArray | null;
  while ((match = references.exec(statement)) !== null) {
    output.add(migrationTable(match[1], filename));
  }
  if (/\b(?:FROM|JOIN)\s*\(/i.test(statement) && output.size === 0) {
    throw new Error(`Migration privilege analysis refused: derived-table source scope is unknown in ${filename}.`);
  }
  return [...output];
}

function addMigrationStatementPrivileges(
  statement: string,
  filename: string,
  schemaPrivileges: Set<string>,
  tablePrivileges: Map<string, Set<string>>,
): readonly string[] | undefined {
  const sql = statement.trim();
  const createTable = sql.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(`?[a-zA-Z0-9_]+`?)/i);
  if (createTable) {
    addTablePrivileges(tablePrivileges, createTable[1], [], filename);
    addReferencedTablePrivileges(sql, filename, tablePrivileges);
    return;
  }
  if (/^CREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(sql)) {
    const indexTable = sql.match(/\bON\s+(`?[a-zA-Z0-9_]+`?)\s*\(/i);
    if (!indexTable) throw new Error(`Migration privilege analysis refused: index target is unknown in ${filename}.`);
    addTablePrivileges(tablePrivileges, indexTable[1], ['INDEX'], filename);
    return;
  }
  const alterTable = sql.match(/^ALTER\s+TABLE\s+(`?[a-zA-Z0-9_]+`?)/i);
  if (alterTable) {
    const table = addTablePrivileges(tablePrivileges, alterTable[1], ['ALTER', 'INSERT'], filename);
    if (/\b(?:ADD|DROP|RENAME)\s+(?:(?:UNIQUE|FULLTEXT|SPATIAL)\s+)?(?:KEY|INDEX)\b|\b(?:ADD|DROP)\s+PRIMARY\s+KEY\b|\bADD\s+(?:CONSTRAINT\s+[`a-zA-Z0-9_]+\s+)?FOREIGN\s+KEY\b/i.test(sql)) {
      addTablePrivileges(tablePrivileges, table, ['INDEX'], filename);
    }
    if (/\bADD\s+PRIMARY\s+KEY\b/i.test(sql)) {
      // The migration runner's primary-key preconditions
      // (assertPrimaryKeyMigrationPreconditions) SELECT null/duplicate
      // identity components from the target table before applying such a
      // migration, so the migration role needs SELECT on it (0093/0094).
      addTablePrivileges(tablePrivileges, table, ['SELECT'], filename);
    }
    if (/\bDROP\s+PARTITION\b/i.test(sql)) addTablePrivileges(tablePrivileges, table, ['DROP'], filename);
    const rename = sql.match(/\bRENAME\s+TO\s+(`?[a-zA-Z0-9_]+`?)/i);
    if (rename) {
      addTablePrivileges(tablePrivileges, table, ['DROP'], filename);
      addTablePrivileges(tablePrivileges, rename[1], ['ALTER', 'INSERT'], filename);
    }
    addReferencedTablePrivileges(sql, filename, tablePrivileges);
    return;
  }
  const dropTables = sql.match(/^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(.+)$/i);
  if (dropTables) {
    const names = dropTables[1].split(',').map(item => item.trim());
    for (const name of names) {
      const table = name.match(/^(`?[a-zA-Z0-9_]+`?)(?:\s+(?:RESTRICT|CASCADE))?$/i);
      if (!table) throw new Error(`Migration privilege analysis refused: DROP TABLE target is unknown in ${filename}.`);
      addTablePrivileges(tablePrivileges, table[1], ['DROP'], filename);
    }
    return;
  }
  const insert = sql.match(/^(INSERT\s+(?:(?:LOW_PRIORITY|DELAYED|HIGH_PRIORITY)\s+)*(?:IGNORE\s+)?INTO|REPLACE\s+(?:LOW_PRIORITY\s+)?INTO)\s+(`?[a-zA-Z0-9_]+`?)/i);
  if (insert) {
    const table = addTablePrivileges(tablePrivileges, insert[2], ['INSERT'], filename);
    const isReplace = /^REPLACE\b/i.test(sql);
    if (isReplace) addTablePrivileges(tablePrivileges, table, ['DELETE'], filename);
    if (/\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/i.test(sql)) {
      addTablePrivileges(tablePrivileges, table, ['UPDATE', 'SELECT'], filename);
    }
    const reads = statementReadTables(sql, filename);
    for (const source of reads) addTablePrivileges(tablePrivileges, source, ['SELECT'], filename);
    return [table];
  }
  if (/^UPDATE\b/i.test(sql)) {
    const updated = updateTables(sql, filename);
    for (const table of updated.targets) addTablePrivileges(tablePrivileges, table, ['UPDATE', 'SELECT'], filename);
    for (const table of updated.referenced) addTablePrivileges(tablePrivileges, table, ['SELECT'], filename);
    for (const table of statementReadTables(sql, filename)) addTablePrivileges(tablePrivileges, table, ['SELECT'], filename);
    return updated.targets;
  }
  const deletion = sql.match(/^DELETE\s+(?:LOW_PRIORITY\s+)?(?:QUICK\s+)?(?:IGNORE\s+)?FROM\s+(`?[a-zA-Z0-9_]+`?)/i);
  if (deletion) {
    const table = addTablePrivileges(tablePrivileges, deletion[1], ['DELETE', 'SELECT'], filename);
    for (const source of statementReadTables(sql, filename)) addTablePrivileges(tablePrivileges, source, ['SELECT'], filename);
    return [table];
  }
  throw new Error(`Migration privilege analysis refused: unsupported statement in ${filename}.`);
}

function analyzeMigrations(root: string) {
  const manifest = loadAndValidateMigrationManifest({
    migrationsDirectory: resolve(root, 'server/migrations'),
  });
  if (
    manifest.manifestDigest !== EXPECTED_MANIFEST_DIGEST ||
    manifest.document.expectedHead !== EXPECTED_MIGRATION_HEAD ||
    manifest.orderedMigrations.length !== EXPECTED_MIGRATION_COUNT
  ) {
    throw new Error('Local account plan refused: migration manifest differs from the reviewed 0223 lineage.');
  }
  const schemaPrivileges = new Set<string>();
  const tablePrivileges = new Map<string, Set<string>>();
  const statementCounts: Record<string, number> = {};
  const boundMigrations: { filename: string; checksum: string }[] = [];
  const dataTransformations: {
    filename: string;
    operation: 'INSERT' | 'UPDATE' | 'DELETE' | 'REPLACE';
    targetTables: readonly string[];
    statementDigest: string;
  }[] = [];
  const destructiveActions: {
    filename: string;
    action: 'drop-table' | 'delete-rows' | 'alter-drop';
    target: string;
    statementDigest: string;
  }[] = [];
  let statementCount = 0;
  for (const migration of manifest.orderedMigrations) {
    const sql = readFileSync(migration.absolutePath, 'utf8');
    const statements = parseSqlStatements(sql);
    if (!statements.length) throw new Error(`Local account plan refused: ${migration.filename} is empty.`);
    boundMigrations.push({ filename: migration.filename, checksum: migration.checksum });
    statementCount += statements.length;
    for (const statement of statements) {
      const word = statement.trim().match(/^([A-Za-z]+)(?:\s+([A-Za-z]+))?/);
      const verb = word?.[1]?.toUpperCase() ?? 'UNKNOWN';
      const family = /^CREATE\s+UNIQUE\s+INDEX\b/i.test(statement)
        ? 'CREATE UNIQUE INDEX'
        : /^(CREATE|ALTER|DROP)\b/i.test(statement)
          ? `${verb} ${word?.[2]?.toUpperCase() ?? ''}`.trim()
          : verb;
      statementCounts[family] = (statementCounts[family] ?? 0) + 1;
      const targets = addMigrationStatementPrivileges(statement, migration.filename, schemaPrivileges, tablePrivileges);
      if (targets) {
        const operation = statement.trim().match(/^(INSERT|UPDATE|DELETE|REPLACE)\b/i)?.[1].toUpperCase() as
          | 'INSERT' | 'UPDATE' | 'DELETE' | 'REPLACE' | undefined;
        if (!operation) throw new Error(`Migration privilege analysis refused: data transformation verb is unknown in ${migration.filename}.`);
        dataTransformations.push({
          filename: migration.filename,
          operation,
          targetTables: Object.freeze(targets),
          statementDigest: sha256(statement),
        });
        if (operation === 'DELETE') destructiveActions.push({
          filename: migration.filename,
          action: 'delete-rows',
          target: targets.join(','),
          statementDigest: sha256(statement),
        });
      }
      const dropTable = statement.trim().match(/^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(`?[A-Za-z0-9_]+`?)/i);
      if (dropTable) destructiveActions.push({
        filename: migration.filename,
        action: 'drop-table',
        target: migrationTable(dropTable[1], migration.filename),
        statementDigest: sha256(statement),
      });
      else if (/^ALTER\s+TABLE\b/i.test(statement) && /\bDROP\s+(?:COLUMN|KEY|INDEX|FOREIGN\s+KEY|CHECK|CONSTRAINT|PRIMARY\s+KEY|PARTITION)\b/i.test(statement)) {
        const table = statement.trim().match(/^ALTER\s+TABLE\s+(`?[A-Za-z0-9_]+`?)/i)?.[1];
        if (!table) throw new Error(`Migration privilege analysis refused: ALTER DROP target is unknown in ${migration.filename}.`);
        destructiveActions.push({
          filename: migration.filename,
          action: 'alter-drop',
          target: migrationTable(table, migration.filename),
          statementDigest: sha256(statement),
        });
      }
    }
  }
  const migrationRunner = readFileSync(resolve(root, 'server/migrations/runSqlMigrations.ts'), 'utf8');
  if (
    !migrationRunner.includes('CREATE TABLE IF NOT EXISTS') ||
    !migrationRunner.includes('sql_migration_history') ||
    !migrationRunner.includes('sql_migration_attempts') ||
    !migrationRunner.includes('if (generatedBefore === 1)') ||
    !migrationRunner.includes('SET SESSION sql_generate_invisible_primary_key = OFF')
  ) throw new Error('Local account plan refused: migration runner behavior differs from the reviewed authority.');
  for (const table of READ_ONLY_MIGRATION_TABLES) {
    const privileges = tablePrivileges.get(table) ?? new Set<string>();
    // The runner's control tables are created on first apply. Include CREATE
    // with the table grant so MySQL accepts the grant before those tables
    // exist; the migration role already has schema-scoped CREATE.
    privileges.add('CREATE');
    privileges.add('SELECT');
    privileges.add('INSERT');
    privileges.add('UPDATE');
    tablePrivileges.set(table, privileges);
  }
  for (const table of PLACE_SEED_TABLES) {
    const privileges = tablePrivileges.get(table) ?? new Set<string>();
    // The Places reference-data adapter upserts these tables as the
    // migration identity (INSERT ... ON DUPLICATE KEY UPDATE); no
    // migration performs that DML, so source analysis grants none.
    privileges.add('INSERT');
    privileges.add('UPDATE');
    privileges.add('SELECT');
    tablePrivileges.set(table, privileges);
  }
  for (const { table, privileges: legalPrivileges } of LEGAL_MIGRATION_GRANT_TABLES) {
    const privileges = tablePrivileges.get(table) ?? new Set<string>();
    for (const privilege of legalPrivileges) privileges.add(privilege);
    tablePrivileges.set(table, privileges);
  }
  // Keep the bootstrap baseline unchanged. Commercial catalogue access is a
  // separately governed, narrow post-bootstrap delta.
  const grantSourceDigests = Object.freeze(Object.fromEntries(GRANT_SOURCE_FILES.map(path => [
    path,
    sha256(readFileSync(resolve(root, path), 'utf8')),
  ])));
  return {
    manifest,
    migrations: Object.freeze(boundMigrations),
    privileges: Object.freeze([...new Set([
      ...schemaPrivileges,
      ...[...tablePrivileges.values()].flatMap(privileges => [...privileges]),
    ])].sort()),
    schemaPrivileges: Object.freeze([...schemaPrivileges].sort()),
    tablePrivileges: Object.freeze([...tablePrivileges.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([table, privileges]) => ({ table, privileges: Object.freeze([...privileges].sort()) }))),
    statementCounts: Object.freeze(statementCounts),
    statementCount,
    dataTransformations: Object.freeze(dataTransformations),
    destructiveActions: Object.freeze(destructiveActions),
    runnerSourceDigest: sha256(migrationRunner),
    grantSourceDigests,
  };
}

function runtimePrivilegesByTable(root: string, inventory: CanonicalInventory): Map<string, string[]> {
  // These source-bound delta plans pin the 0197, Place, legal, 0200, 0205, 0218 and 0222 grants.
  // Tables outside those reviewed deltas retain the B08/CI table-scoped DML
  // baseline; schema-wide ALL PRIVILEGES is never used for an app identity.
  const basePlan = runtimeGrant0197Plan(root);
  const finalPlan = runtimeGrant0222Plan(root);
  if (
    basePlan.expectedModelDigest !== EXPECTED_0197_MODEL_DIGEST ||
    basePlan.expectedHead !== '0197_drop_seller_prospects_province.sql' ||
    basePlan.expectedMigrationCount !== 198 ||
    finalPlan.expectedModelDigest !== EXPECTED_MODEL_DIGEST ||
    finalPlan.expectedHead !== EXPECTED_MIGRATION_HEAD ||
    finalPlan.expectedMigrationCount !== EXPECTED_MIGRATION_COUNT
  ) {
    throw new Error('Local runtime grant plan refused: source-bound delta plans differ from the 0223 model.');
  }
  const extensions = new Map<string, string[]>();
  for (const item of RUNTIME_GRANT_0197_TABLES) extensions.set(item.table, [...item.privileges]);
  for (const table of ['place', 'place_evidence', 'place_external_mapping', 'place_name', 'place_relationship', 'search_area', 'search_area_member']) {
    extensions.set(table, table === 'place_evidence' ? ['SELECT', 'INSERT', 'UPDATE'] : ['SELECT']);
  }
  for (const item of LEGAL_RUNTIME_GRANT_TABLES) extensions.set(item.table, [...item.privileges]);
  for (const item of RUNTIME_GRANT_0200_TABLES) extensions.set(item.table, [...item.privileges]);
  for (const item of RUNTIME_GRANT_0205_TABLES) extensions.set(item.table, [...item.privileges]);
  for (const item of RUNTIME_GRANT_0218_TABLES) extensions.set(item.table, [...item.privileges]);
  for (const item of RUNTIME_GRANT_0222_TABLES) extensions.set(item.table, [...item.privileges]);

  const extensionNames = new Set(extensions.keys());
  if ([...extensionNames].some(table => !inventory.tables.includes(table)) || extensionNames.size !== 41) {
    throw new Error('Local runtime grant plan refused: reviewed table extensions differ from the canonical inventory.');
  }
  const baseTables = inventory.tables.filter(table => !extensionNames.has(table));
  if (baseTables.length !== 200) {
    throw new Error('Local runtime grant plan refused: base table inventory differs from the reviewed 0223 model.');
  }
  const broadTableBaseline = buildIsolatedCiGrantPlan({
    tables: baseTables,
    databaseName: 'listify_runtime_plan',
    roleUsers: {
      runtime: 'listify_plan_runtime',
      worker: 'listify_plan_worker',
      'read-only': 'listify_plan_readonly',
      migration: 'listify_plan_migration',
    },
  });
  const output = new Map<string, string[]>();
  for (const statement of broadTableBaseline.statementsByCredential.runtime) {
    const match = statement.match(/^GRANT ([A-Z, ]+) ON `listify_runtime_plan`\.`([A-Za-z0-9_]+)` TO /);
    if (!match) throw new Error('Local runtime grant plan refused: base grant statement is not canonical.');
    output.set(match[2], match[1].split(/,\s*/));
  }
  for (const [table, privileges] of extensions) output.set(table, privileges);
  if (
    output.size !== inventory.tableCount ||
    inventory.tables.some(table => !output.has(table)) ||
    output.has('sql_migration_history') ||
    output.has('sql_migration_attempts')
  ) {
    throw new Error('Local runtime grant plan refused: table coverage or runner-control exclusion differs.');
  }
  return output;
}

export function reviewedAccountSources(root: string) {
  const manifest = analyzeMigrations(root);
  const inventory = JSON.parse(
    readFileSync(resolve(root, 'drizzle/schema/canonical-model-inventory.json'), 'utf8'),
  ) as CanonicalInventory;
  if (
    inventory.tableCount !== 241 ||
    inventory.tables.length !== 241 ||
    new Set(inventory.tables).size !== 241 ||
    inventory.structuralDigest !== EXPECTED_MODEL_DIGEST
  ) {
    throw new Error('Local account plan refused: canonical model differs from the reviewed 0223 inventory.');
  }

  return { manifest, inventory, runtimeTablePrivileges: runtimePrivilegesByTable(root, inventory) };
}

export function buildLocalWorktreeAccountPlan(input: {
  root?: string;
  target: LocalWorktreeCredentialBinding;
  accountVersions?: Partial<Record<LocalWorktreeCredentialRole, number>>;
}): LocalWorktreeAccountPlan {
  const root = input.root ?? process.cwd();
  const target = input.target;
  const { manifest, inventory, runtimeTablePrivileges } = reviewedAccountSources(root);
  const versions = Object.fromEntries(
    LOCAL_WORKTREE_CREDENTIAL_ROLES.map(role => [role, input.accountVersions?.[role] ?? 1]),
  ) as Record<LocalWorktreeCredentialRole, number>;
  const accounts = Object.fromEntries(
    LOCAL_WORKTREE_CREDENTIAL_ROLES.map(role => [role, deriveLocalWorktreeAccountName(target, role, versions[role])]),
  ) as Record<LocalWorktreeCredentialRole, string>;
  const runtimeStatements = [...runtimeTablePrivileges.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([table, privileges]) => renderGrant(privileges, `${quotedIdentifier(target.databaseName)}.${quotedIdentifier(table)}`, accounts.runtime));
  // Seed/verify adapters run on the runtime connection and must confirm the
  // accepted migration head from the runner ledgers. information_schema
  // hides tables the user has no privilege on, so SELECT-only ledger grants
  // are required for that check; no write access is granted to runtime.
  for (const table of [...READ_ONLY_MIGRATION_TABLES].sort()) {
    runtimeStatements.push(
      renderGrant(['SELECT'], `${quotedIdentifier(target.databaseName)}.${quotedIdentifier(table)}`, accounts.runtime),
    );
  }
  const runtimeGrantDigest = grantStatementsDigest(runtimeStatements);

  const migrationStatements = [
    ...(manifest.schemaPrivileges.length > 0
      ? [renderGrant(manifest.schemaPrivileges, `${quotedGrantSchemaIdentifier(target.databaseName)}.*`, accounts.migration)]
      : []),
    ...manifest.tablePrivileges.map(item => renderGrant(
      item.privileges,
      `${quotedIdentifier(target.databaseName)}.${quotedIdentifier(item.table)}`,
      accounts.migration,
    )),
  ];
  const migrationGrantDigest = grantStatementsDigest(migrationStatements);
  // The plan and verification role is needed before the first migration, when
  // neither the application tables nor the runner ledgers exist. A database-
  // scoped SELECT grant is valid at that point and remains read-only.
  const readOnlyStatements = [
    renderGrant(['SELECT'], `${quotedGrantSchemaIdentifier(target.databaseName)}.*`, accounts['read-only']),
  ];
  const readOnlyGrantDigest = grantStatementsDigest(readOnlyStatements);
  const sessionVariablePolicy =
    'SESSION_VARIABLES_ADMIN is excluded from runtime and migration plans. The runner reads @@session.sql_generate_invisible_primary_key and issues SET SESSION ... = OFF only when it is ON. MySQL 8.0 documentation says restricted session variables are identified in their system-variable entry; sql_generate_invisible_primary_key has no such restriction. Documentation therefore indicates that this SET does not require SESSION_VARIABLES_ADMIN, but this is not empirically verified for the managed server. The Authority server currently reports OFF, so the branch is skipped in this environment and no live least-privilege SET test was run.';
  const createUserStatements = LOCAL_WORKTREE_CREDENTIAL_ROLES.map(role =>
    `CREATE USER ${quotedAccount(accounts[role])} IDENTIFIED BY RANDOM PASSWORD`,
  );
  const planBinding = {
    planVersion: 1 as const,
    target,
    manifest: {
      digest: manifest.manifest.manifestDigest,
      migrationCount: manifest.manifest.orderedMigrations.length,
      expectedHead: manifest.manifest.document.expectedHead,
      migrations: manifest.migrations,
    },
    canonicalModel: { tableCount: inventory.tableCount, structuralDigest: inventory.structuralDigest },
    accounts,
    provisioning: {
      createUserStatements,
      applicationOrder: Object.freeze([
        'create-target-specific-migration-and-read-only-accounts',
        'apply-migration-and-read-only-grants',
        'generate-read-only-migration-plan',
        `apply-migrations-through-${manifest.manifest.document.expectedHead}`,
        'create-target-specific-runtime-account',
        'apply-runtime-table-grants',
      ]),
      executionAuthority: 'none' as const,
    },
    runtime: {
      grantPhase: 'after-migrations' as const,
      requiredMigrationHead: manifest.manifest.document.expectedHead,
      statements: runtimeStatements,
      grantDigest: runtimeGrantDigest,
      tableCount: runtimeTablePrivileges.size,
      privilegeSummary: Object.freeze(Object.fromEntries(
        [...new Set([...runtimeTablePrivileges.values()].flat())].sort().map(privilege => [
          privilege,
          [...runtimeTablePrivileges.values()].filter(privileges => privileges.includes(privilege)).length,
        ]),
      )),
    },
    migration: {
      grantPhase: 'before-migrations' as const,
      statements: migrationStatements,
      grantDigest: migrationGrantDigest,
      privileges: manifest.privileges,
      schemaPrivileges: manifest.schemaPrivileges,
      tablePrivileges: manifest.tablePrivileges,
      statementCounts: manifest.statementCounts,
      statementCount: manifest.statementCount,
      migrationDmlTableCount: new Set([
        ...manifest.dataTransformations.flatMap(item => item.targetTables),
        ...READ_ONLY_MIGRATION_TABLES,
      ]).size,
      dataTransformations: manifest.dataTransformations,
      destructiveActions: manifest.destructiveActions,
      runnerSourceDigest: manifest.runnerSourceDigest,
      grantSourceDigests: manifest.grantSourceDigests,
      sessionVariablePolicy,
    },
    readOnly: {
      grantPhase: 'before-migrations' as const,
      statements: readOnlyStatements,
      grantDigest: readOnlyGrantDigest,
    },
    executionAuthority: 'none' as const,
  };
  return Object.freeze({ ...planBinding, planDigest: sha256(planBinding) });
}

export type LocalWorktreeAccountInventory = {
  target: LocalWorktreeCredentialBinding;
  profileVerified: boolean;
  schemaExists: boolean;
  accountInventoryComplete: boolean;
  grantInventoryComplete: boolean;
  orphanGrantCount: number;
  processInventoryComplete: boolean;
  unknownConsumerPresent: boolean;
  credentialInventoryComplete: boolean;
  roleMembershipPresent: boolean;
  proxyRelationshipPresent: boolean | undefined;
  accounts: readonly {
    accountName: string;
    host: string;
    grants: readonly string[];
    liveConnectionCount: number;
    referencedOwnershipKeys: readonly string[];
    credentialVersion?: number;
    activeCredential?: boolean;
    rolePlanDigest?: string;
    grantPlanDigest?: string;
  }[];
  legacySharedGrantPresent: boolean;
  unknownGrantPresent: boolean;
};

export type LocalWorktreeAccountDisposalPlan = {
  targetFingerprintHash: string;
  ownershipKey: string;
  blocked: boolean;
  blockers: readonly string[];
  statements: readonly string[];
  secretReferenceAction: 'preserve-until-accounts-are-removed-and-reverified';
  executionAuthority: 'none';
  planDigest: string;
};

export function buildLocalWorktreeAccountDisposalPlan(input: {
  plan: LocalWorktreeAccountPlan;
  inventory: LocalWorktreeAccountInventory;
}): LocalWorktreeAccountDisposalPlan {
  const { plan, inventory } = input;
  const blockers: string[] = [];
  if (
    inventory.target.targetFingerprint !== plan.target.targetFingerprint ||
    inventory.target.ownershipKey !== plan.target.ownershipKey ||
    inventory.target.worktreePath !== plan.target.worktreePath
  ) blockers.push('inventory target and ownership do not match the reviewed account plan');
  if (!inventory.profileVerified) blockers.push('matching Authority ownership profile was not verified');
  if (!inventory.schemaExists) blockers.push('target schema is absent or its physical state is uncertain');
  if (!inventory.accountInventoryComplete) blockers.push('MySQL account inventory is incomplete');
  if (!inventory.grantInventoryComplete) blockers.push('grant inventory is incomplete');
  if (inventory.orphanGrantCount > 0) blockers.push('orphan privilege-table rows refer to accounts absent from mysql.user');
  if (!inventory.processInventoryComplete) blockers.push('live connection inventory is incomplete');
  if (inventory.unknownConsumerPresent) blockers.push('an unaccounted consumer has a live connection to the target');
  if (!inventory.credentialInventoryComplete) blockers.push('local credential references are incomplete');
  if (inventory.proxyRelationshipPresent) blockers.push('MySQL proxy identity relationships require separate review');
  if (inventory.legacySharedGrantPresent) blockers.push('legacy shared identity still has a grant on this target');
  if (inventory.unknownGrantPresent) blockers.push('unrecognized account or grant exists for this target');

  const plannedAccounts = new Set(Object.values(plan.accounts));
  const observedAccounts = new Set(inventory.accounts.map(item => item.accountName));
  if (plannedAccounts.size !== observedAccounts.size || [...plannedAccounts].some(account => !observedAccounts.has(account))) {
    blockers.push('target-specific account inventory differs from the reviewed role plan');
  }
  for (const account of inventory.accounts) {
    if (account.host !== '127.0.0.1') blockers.push(`account ${account.accountName} has an unexpected host binding`);
    if (account.liveConnectionCount !== 0) blockers.push(`account ${account.accountName} still has live connections`);
    if (account.referencedOwnershipKeys.some(key => key !== plan.target.ownershipKey)) {
      blockers.push(`account ${account.accountName} is referenced by another ownership identity`);
    }
    const role = LOCAL_WORKTREE_CREDENTIAL_ROLES.find(candidate => plan.accounts[candidate] === account.accountName);
    if (!role) {
      blockers.push(`account ${account.accountName} has no matching reviewed role plan`);
      continue;
    }
    if (
      (account.rolePlanDigest !== undefined && account.rolePlanDigest !== plan.planDigest) ||
      (account.grantPlanDigest !== undefined && account.grantPlanDigest !== grantDigestForRole(plan, role))
    ) blockers.push(`account ${account.accountName} credential plan digest differs from the reviewed role plan`);
    const expectedStatements = [
      'GRANT USAGE ON *.*',
      ...(role === 'runtime' ? plan.runtime.statements : role === 'migration' ? plan.migration.statements : plan.readOnly.statements),
    ].map(canonicalGrantStatement).sort();
    const actualStatements = account.grants.map(canonicalGrantStatement).sort();
    if (JSON.stringify(actualStatements) !== JSON.stringify(expectedStatements)) {
      blockers.push(`account ${account.accountName} grants differ from the exact ${role} plan`);
    }
  }
  if (inventory.roleMembershipPresent) blockers.push('role membership is present and its inherited grant closure needs separate review');
  const statements = blockers.length ? [] : inventory.accounts.flatMap(account => [
    `REVOKE ALL PRIVILEGES, GRANT OPTION FROM '${account.accountName}'@'127.0.0.1'`,
    `DROP USER '${account.accountName}'@'127.0.0.1'`,
  ]);
  const binding = {
    targetFingerprintHash: plan.target.targetFingerprintHash,
    ownershipKey: plan.target.ownershipKey,
    blocked: blockers.length > 0,
    blockers,
    statements,
    secretReferenceAction: 'preserve-until-accounts-are-removed-and-reverified' as const,
    executionAuthority: 'none' as const,
  };
  return Object.freeze({ ...binding, planDigest: sha256(binding) });
}

function grantDigestForRole(plan: LocalWorktreeAccountPlan, role: LocalWorktreeCredentialRole): string {
  return role === 'runtime' ? plan.runtime.grantDigest : role === 'migration' ? plan.migration.grantDigest : plan.readOnly.grantDigest;
}

export function canonicalGrantStatement(statement: string): string {
  const normalized = statement.trim().replace(/;$/, '').replace(/`/g, '');
  const match = normalized.match(/^GRANT\s+(.+?)\s+ON\s+(.+?)\s+TO\s+.+$/i);
  if (!match) return normalized.replace(/\s+/g, ' ').toUpperCase();
  const grantOption = /\bWITH\s+GRANT\s+OPTION\b/i.test(normalized) ? ' WITH GRANT OPTION' : '';
  return `GRANT ${match[1].split(/,\s*/).map(value => value.trim().toUpperCase()).sort().join(',')} ON ${match[2].replace(/\s+/g, '').toLowerCase()}${grantOption}`;
}

export function grantStatementsDigest(statements: readonly string[]): string {
  return sha256(statements.map(canonicalGrantStatement).sort());
}
