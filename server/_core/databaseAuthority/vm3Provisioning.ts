import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { expectedDatabaseAcknowledgement } from './authorization';
import { buildIsolatedCiGrantPlan } from './isolatedCiCredentials';
import { assertIsolatedCiGrants } from './isolatedCiGrantVerification';
import {
  COMMERCIAL_REFERENCE_MIGRATION_GRANTS, READ_ONLY_MIGRATION_TABLES, quotedGrantSchemaIdentifier,
  quotedIdentifier, reviewedAccountSources,
} from './localWorktreeAccountPlan';
import { isPortableProductionTarget, VM3_USERS } from './portableTarget';
import type { ResolvedDatabaseContext } from './types';

type Role = keyof typeof VM3_USERS;
const database = 'listify_property_sa';
const exactSchema = quotedGrantSchemaIdentifier(database);
export const vm3Account = (role: Role) => `'${VM3_USERS[role]}'@'${role === 'backup' ? 'localhost' : '%'}'`;

export function vm3GrantPlan(context: ResolvedDatabaseContext) {
  if (!context.vm3 || !isPortableProductionTarget(context) || context.credentialClass !== 'bootstrap-admin' ||
      !['vm3-bootstrap', 'vm3-serving-grants', 'vm3-reference-grants'].includes(context.operation)) {
    throw new Error('VM3 provisioning target refused.');
  }
  const root = context.repository.root;
  const { manifest: source, runtimeTablePrivileges } = reviewedAccountSources(root);
  if (source.schemaPrivileges.length) throw new Error('VM3 refuses schema-wide migration privileges.');
  const grant = (role: Role, privileges: readonly string[], table?: string) => {
    const scope = table ? quotedIdentifier(database) + '.' + quotedIdentifier(table) : exactSchema + '.*';
    return `GRANT ${privileges.join(', ')} ON ${scope} TO ${vm3Account(role)}`;
  };
  const statements: Record<Role, readonly string[]> = {
    'read-only': [grant('read-only', ['SELECT'])],
    backup: [grant('backup', ['SELECT', 'SHOW VIEW'])],
    migration: source.tablePrivileges.map(item => grant('migration', item.privileges, item.table)),
    runtime: [
      ...Array.from(runtimeTablePrivileges, ([table, privileges]) => grant('runtime', privileges, table)),
      ...READ_ONLY_MIGRATION_TABLES.map(table => grant('runtime', ['SELECT'], table)),
    ],
    worker: buildIsolatedCiGrantPlan({ root, databaseName: database, roleUsers: VM3_USERS }).statementsByCredential.worker,
  };
  const bootstrap = context.operation === 'vm3-bootstrap';
  const referenceGrants = context.operation === 'vm3-reference-grants';
  const roles: Role[] = bootstrap
    ? ['read-only', 'migration', 'backup']
    : referenceGrants ? ['migration'] : ['runtime', 'worker'];
  const baseMigration = source.tablePrivileges.map(item =>
    grant('migration', item.privileges, item.table));
  const basePrivileges = new Map(source.tablePrivileges.map(item => [item.table, new Set(item.privileges)]));
  const expectedPrivileges = new Map([...basePrivileges].map(([table, privileges]) => [table, new Set(privileges)]));
  for (const item of COMMERCIAL_REFERENCE_MIGRATION_GRANTS) {
    const privileges = expectedPrivileges.get(item.table) ?? new Set<string>();
    for (const privilege of item.privileges) privileges.add(privilege);
    expectedPrivileges.set(item.table, privileges);
  }
  const expectedMigration = [...expectedPrivileges].map(([table, privileges]) =>
    grant('migration', [...privileges].sort(), table));
  const commercialDelta = COMMERCIAL_REFERENCE_MIGRATION_GRANTS.flatMap(item => {
    const existing = basePrivileges.get(item.table) ?? new Set<string>();
    const missing = item.privileges.filter(privilege => !existing.has(privilege));
    return missing.length ? [grant('migration', missing, item.table)] : [];
  });
  const plan = {
    operation: context.operation, binding: context.vm3.digest, fingerprint: context.targetFingerprintHash,
    revision: context.repository.head, manifest: source.manifest.manifestDigest,
    head: source.manifest.document.expectedHead, count: source.migrations.length,
    createDatabase: bootstrap ? 'CREATE DATABASE `listify_property_sa` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci' : null,
    accounts: roles.map(role => ({
      role,
      create: referenceGrants ? null : `CREATE USER ${vm3Account(role)} IDENTIFIED BY ?${role === 'backup' ? '' : ' REQUIRE SSL'}`,
      grants: referenceGrants ? commercialDelta : statements[role],
      ...(referenceGrants ? { existingGrants: baseMigration, expectedGrants: expectedMigration } : {}),
    })),
    acknowledgement: expectedDatabaseAcknowledgement(context),
  };
  return { ...plan, digest: createHash('sha256').update(JSON.stringify(plan)).digest('hex') };
}

export function verifyVm3Grants(role: Role, observed: string[], expected: readonly string[]) {
  // Adapt only literal schema grants and the local socket account. Keep the
  // existing direct-grant parser's rejection of roles, proxies and GRANT OPTION.
  const normalize = (sql: string) => {
    if (sql.includes(' ON `listify_property_sa`.* ')) throw new Error('VM3 wildcard schema refused.');
    if (role === 'backup') {
      if (!/@([`'])localhost\1$/.test(sql)) throw new Error('VM3 backup host refused.');
      sql = sql.replace(/@([`'])localhost\1$/, "@'%'");
    }
    return sql.replace(' ON ' + exactSchema + '.* ', ' ON `listify_property_sa`.* ');
  };
  return assertIsolatedCiGrants(observed.map(normalize), expected.map(normalize), VM3_USERS[role]);
}

export function vm3Secret(name: Role | 'mysql-root') {
  const path = '/run/vm3/' + (name === 'backup' ? 'backup-client.cnf' : name);
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077)) {
    throw new Error('VM3 private secret file required.');
  }
  const raw = readFileSync(path, 'utf8').replace(/\n$/, '');
  const secret = name === 'backup'
    ? raw.match(/^\[client\]\nuser=propertylistify_vm3_backup\nprotocol=socket\npassword=([a-f0-9]{64})$/)?.[1]
    : raw;
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) throw new Error('VM3 secret format refused.');
  return secret;
}
