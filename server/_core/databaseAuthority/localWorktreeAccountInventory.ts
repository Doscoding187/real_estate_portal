import type { AuthoritySqlConnection } from './connectionAuthority';
import {
  canonicalGrantStatement,
  type LocalWorktreeAccountInventory,
  type LocalWorktreeAccountPlan,
} from './localWorktreeAccountPlan';
import {
  inspectLocalCredentialAccountReferences,
  type LocalWorktreeCredentialBinding,
  type LocalWorktreeCredentialRole,
} from './localWorktreeCredentialStore';
import { readWorktreeDatabaseProfile } from './worktreeProfile';
import type { GitWorktreeIdentity } from './types';

type AccountRow = { accountName: string; host: string };

function rowsFromResult(result: unknown): Array<Record<string, unknown>> {
  const value: any = result;
  if (Array.isArray(value?.[0])) return value[0];
  if (Array.isArray(value?.rows)) return value.rows;
  if (Array.isArray(value)) return value;
  return [];
}

function sqlLiteral(value: string): string {
  if (!/^[a-zA-Z0-9_.$:%-]{1,128}$/.test(value)) {
    throw new Error('Local account inventory refused: MySQL account name contains unsupported characters.');
  }
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
}

function grantScope(grant: string): { kind: 'target' | 'global' | 'none' | 'role' | 'unknown'; privilege: string } {
  const match = grant.match(/^GRANT\s+(.+?)\s+ON\s+(`?[^`\s]+`?)\s*\.\s*(`?[^`\s]+`?|\*)\s+TO\b/i);
  if (match) {
    const privilege = match[1].trim().toUpperCase();
    const database = match[2].replace(/`/g, '').toLowerCase();
    if (database === '*') return { kind: privilege === 'USAGE' ? 'none' : 'global', privilege };
    return { kind: 'target', privilege };
  }
  if (/^GRANT\s+USAGE\s+ON\s+\*\.\*/i.test(grant)) return { kind: 'none', privilege: 'USAGE' };
  if (/^GRANT\s+['`].+\s+TO\s+/i.test(grant)) return { kind: 'role', privilege: 'ROLE' };
  return { kind: 'unknown', privilege: 'UNKNOWN' };
}

function grantAppliesToDatabase(grant: string, databaseName: string): boolean {
  const scope = grantScope(grant);
  if (scope.kind === 'global') return true;
  if (scope.kind !== 'target') return false;
  const match = grant.match(/\bON\s+(`?[^`\s]+`?)\s*\.\s*(`?[^`\s]+`?|\*)/i);
  if (!match) return false;
  const grantedDatabase = match[1].replace(/`/g, '');
  const objectName = match[2].replace(/`/g, '');
  // Database-level scopes use MySQL's Db-column pattern rules. Table and
  // routine qualifiers are literal database identifiers.
  return objectName === '*'
    ? mysqlDatabasePatternMayMatch(grantedDatabase, databaseName)
    : grantedDatabase.toLowerCase() === databaseName.toLowerCase();
}

function mysqlDatabasePatternMayMatch(pattern: string, databaseName: string): boolean {
  let expression = '^';
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === '\\' && index + 1 < pattern.length) {
      index += 1;
      expression += pattern[index].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    } else if (character === '%') {
      expression += '.*';
    } else if (character === '_') {
      expression += '.';
    } else {
      expression += character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  try {
    return new RegExp(`${expression}$`, 'i').test(databaseName);
  } catch {
    return true;
  }
}

function expectedRole(plan: LocalWorktreeAccountPlan, accountName: string): LocalWorktreeCredentialRole | undefined {
  return (['runtime', 'migration', 'read-only'] as const).find(role => plan.accounts[role] === accountName);
}

function roleGrantMetadata(
  plan: LocalWorktreeAccountPlan,
  role: LocalWorktreeCredentialRole,
): readonly string[] {
  if (role === 'runtime') return plan.runtime.statements;
  if (role === 'migration') return plan.migration.statements;
  return plan.readOnly.statements;
}

/** Read-only inventory used by identity provisioning preflight and disposal planning. */
export async function inspectLocalWorktreeAccountInventory(input: {
  connection: AuthoritySqlConnection;
  binding: LocalWorktreeCredentialBinding;
  plan: LocalWorktreeAccountPlan;
  identity: GitWorktreeIdentity;
  profileRoot?: string;
  credentialRoot?: string;
}): Promise<LocalWorktreeAccountInventory> {
  const { connection, binding, plan, identity } = input;
  const profile = readWorktreeDatabaseProfile(identity, input.profileRoot);
  const profileVerified = Boolean(
    profile && profile.databaseName === binding.databaseName &&
    profile.ownershipKey === binding.ownershipKey && profile.worktreePath === binding.worktreePath &&
    profile.gitCommonDirectoryFingerprint === binding.gitCommonDirectoryFingerprint,
  );
  const incomplete: LocalWorktreeAccountInventory = {
    target: binding,
    profileVerified,
    schemaExists: false,
    accountInventoryComplete: false,
    grantInventoryComplete: false,
    orphanGrantCount: 0,
    processInventoryComplete: false,
    unknownConsumerPresent: false,
    credentialInventoryComplete: false,
    roleMembershipPresent: false,
    proxyRelationshipPresent: undefined,
    accounts: [],
    legacySharedGrantPresent: false,
    unknownGrantPresent: false,
  };

  let schemaExists = false;
  let accountRows: AccountRow[] = [];
  let processRows: Array<Record<string, unknown>> = [];
  let proxyRows: Array<Record<string, unknown>> = [];
  let roleMembershipPresent = false;
  let orphanGrantCount = 0;
  try {
    schemaExists = rowsFromResult(await connection.execute(
      'SELECT SCHEMA_NAME AS schema_name FROM information_schema.schemata WHERE SCHEMA_NAME = ?',
      [binding.databaseName],
    )).some(row => String(row.schema_name ?? row.SCHEMA_NAME ?? '') === binding.databaseName);
    accountRows = rowsFromResult(await connection.execute(
      'SELECT User AS account_name, Host AS account_host FROM mysql.user ORDER BY User, Host',
    )).map(row => ({ accountName: String(row.account_name ?? row.User ?? ''), host: String(row.account_host ?? row.Host ?? '') }));
    const privilegeRows = rowsFromResult(await connection.execute(
      "SELECT User AS account_name, Host AS account_host, Db AS database_name FROM mysql.db " +
      "UNION ALL SELECT User AS account_name, Host AS account_host, Db AS database_name FROM mysql.tables_priv " +
      "UNION ALL SELECT User AS account_name, Host AS account_host, Db AS database_name FROM mysql.columns_priv " +
      "UNION ALL SELECT User AS account_name, Host AS account_host, Db AS database_name FROM mysql.procs_priv",
    ));
    const knownAccounts = new Set(accountRows.map(account => `${account.accountName}\0${account.host}`));
    orphanGrantCount = privilegeRows.filter(row => {
      const accountName = String(row.account_name ?? row.User ?? '');
      const host = String(row.account_host ?? row.Host ?? '');
      const databaseName = String(row.database_name ?? row.Db ?? '');
      return !knownAccounts.has(`${accountName}\0${host}`) &&
        mysqlDatabasePatternMayMatch(databaseName, binding.databaseName);
    }).length;
    const orphanGlobalGrants = rowsFromResult(await connection.execute(
      'SELECT USER AS account_name, HOST AS account_host FROM mysql.global_grants',
    ));
    orphanGrantCount += orphanGlobalGrants.filter(row =>
      !knownAccounts.has(`${String(row.account_name ?? row.USER ?? '')}\0${String(row.account_host ?? row.HOST ?? '')}`),
    ).length;
    proxyRows = rowsFromResult(await connection.execute(
      'SELECT User AS account_name, Host AS account_host FROM mysql.proxies_priv',
    ));
    orphanGrantCount += proxyRows.filter(row =>
      !knownAccounts.has(`${String(row.account_name ?? row.User ?? '')}\0${String(row.account_host ?? row.Host ?? '')}`),
    ).length;
    processRows = rowsFromResult(await connection.execute(
      'SELECT USER AS account_name, HOST AS client_host, DB AS database_name FROM information_schema.PROCESSLIST',
    ));
    roleMembershipPresent = rowsFromResult(await connection.execute(
      'SELECT FROM_USER AS role_name, FROM_HOST AS role_host, TO_USER AS member_name, TO_HOST AS member_host FROM mysql.role_edges',
    )).length > 0;
    roleMembershipPresent ||= rowsFromResult(await connection.execute(
      'SELECT HOST AS account_host, USER AS account_name, DEFAULT_ROLE_HOST AS role_host, DEFAULT_ROLE_USER AS role_name FROM mysql.default_roles',
    )).length > 0;
  } catch {
    return incomplete;
  }

  let grantInventoryComplete = true;
  let credentialInventoryComplete = true;
  // PROXY grants delegate authentication identity at server scope. Inventory
  // reports any such relationship and blocks disposal pending separate review.
  let unknownGrantPresent = roleMembershipPresent || orphanGrantCount > 0 || proxyRows.length > 0;
  let legacySharedGrantPresent = false;
  const accounts: LocalWorktreeAccountInventory['accounts'][number][] = [];
  const credentialRoot = input.credentialRoot;
  for (const account of accountRows) {
    if (!account.accountName || !account.host) {
      grantInventoryComplete = false;
      continue;
    }
    let grants: string[];
    try {
      grants = rowsFromResult(await connection.query(
        `SHOW GRANTS FOR ${sqlLiteral(account.accountName)}@${sqlLiteral(account.host)}`,
      )).flatMap(row => Object.values(row).map(String));
    } catch {
      grantInventoryComplete = false;
      continue;
    }
    const localRootAdmin = account.accountName === 'root' && ['localhost', '127.0.0.1'].includes(account.host);
    const mysqlSystemAccount = account.accountName.startsWith('mysql.');
    if (localRootAdmin || mysqlSystemAccount) continue;
    const targetGrants = grants.filter(grant => grantAppliesToDatabase(grant, binding.databaseName));
    const hasGlobalGrant = grants.some(grant => grantScope(grant).kind === 'global');
    if (hasGlobalGrant) unknownGrantPresent = true;
    if (grants.some(grant => grantScope(grant).kind === 'unknown' || grantScope(grant).kind === 'role')) {
      unknownGrantPresent = true;
    }
    if (account.accountName === 'listify_app' && targetGrants.length > 0) legacySharedGrantPresent = true;

    const role = expectedRole(plan, account.accountName);
    const isExpectedHost = account.host === '127.0.0.1';
    const include = role !== undefined || targetGrants.length > 0 || hasGlobalGrant;
    if (!include) continue;
    if (
      (role === undefined && targetGrants.length > 0 && account.accountName !== 'listify_app') ||
      (role !== undefined && (!isExpectedHost || hasGlobalGrant))
    ) {
      unknownGrantPresent = true;
    }
    const references = inspectLocalCredentialAccountReferences(account.accountName, credentialRoot);
    if (!references.complete) credentialInventoryComplete = false;
    const ownershipKeys = references.references.map(reference => reference.ownershipKey);
    if (role && !references.references.some(reference =>
      reference.ownershipKey === binding.ownershipKey && reference.targetFingerprintHash === binding.targetFingerprintHash && reference.role === role,
    )) credentialInventoryComplete = false;
    const matchingReference = references.references.find(reference =>
      reference.ownershipKey === binding.ownershipKey && reference.targetFingerprintHash === binding.targetFingerprintHash,
    );
    if (
      matchingReference?.rolePlanDigest !== undefined &&
      matchingReference.rolePlanDigest !== plan.planDigest
    ) credentialInventoryComplete = false;
    if (
      role && matchingReference?.grantPlanDigest !== undefined &&
      matchingReference.grantPlanDigest !== (role === 'runtime'
        ? plan.runtime.grantDigest
        : role === 'migration'
          ? plan.migration.grantDigest
          : plan.readOnly.grantDigest)
    ) credentialInventoryComplete = false;
    const liveConnectionCount = processRows.filter(row =>
      String(row.account_name ?? row.USER ?? '') === account.accountName,
    ).length;
    accounts.push({
      accountName: account.accountName,
      host: account.host,
      grants,
      liveConnectionCount,
      referencedOwnershipKeys: [...new Set(ownershipKeys)],
      credentialVersion: matchingReference?.version,
      activeCredential: matchingReference?.active,
      rolePlanDigest: matchingReference?.rolePlanDigest,
      grantPlanDigest: matchingReference?.grantPlanDigest,
    });
    if (targetGrants.some(grant => grantScope(grant).kind === 'unknown')) unknownGrantPresent = true;
  }

  for (const role of ['runtime', 'migration', 'read-only'] as const) {
    const accountName = plan.accounts[role];
    const exists = accountRows.some(account => account.accountName === accountName && account.host === '127.0.0.1');
    if (!exists) continue;
    const entry = accounts.find(account => account.accountName === accountName && account.host === '127.0.0.1');
    if (!entry) {
      grantInventoryComplete = false;
      continue;
    }
    const actual = entry.grants.map(canonicalGrantStatement).sort();
    const expected = ['GRANT USAGE ON *.*', ...roleGrantMetadata(plan, role)]
      .map(canonicalGrantStatement).sort();
    if (JSON.stringify(actual) !== JSON.stringify(expected)) unknownGrantPresent = true;
  }

  const inventoriedAccountNames = new Set(accounts.map(account => account.accountName));
  const unknownConsumerPresent = processRows.some(row =>
    String(row.database_name ?? row.DB ?? '') === binding.databaseName &&
    !inventoriedAccountNames.has(String(row.account_name ?? row.USER ?? '')),
  );

  return {
    target: binding,
    profileVerified,
    schemaExists,
    accountInventoryComplete: accountRows.length > 0,
    grantInventoryComplete,
    orphanGrantCount,
    processInventoryComplete: true,
    unknownConsumerPresent,
    credentialInventoryComplete,
    roleMembershipPresent,
    proxyRelationshipPresent: proxyRows.length > 0,
    accounts,
    legacySharedGrantPresent,
    unknownGrantPresent,
  };
}
