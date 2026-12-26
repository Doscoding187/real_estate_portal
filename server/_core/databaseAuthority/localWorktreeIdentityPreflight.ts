import { createHash } from 'node:crypto';
import {
  assertAuthorizedDatabaseOperation,
  type AuthorizedDatabaseOperation,
} from './authorization';
import {
  assertLocalAccountInventoryReadStatement,
  type AuthoritySqlConnection,
} from './connectionAuthority';
import { deriveLocalWorktreeAccountName } from './localWorktreeCredentialStore';
import { readWorktreeDatabaseProfile } from './worktreeProfile';
import type { GitWorktreeIdentity, ResolvedDatabaseAuthority } from './types';

export type IdentityPreflightExpectation = {
  databaseName: string;
  ownershipKey: string;
  targetFingerprint: string;
  targetFingerprintHash: string;
};

export type PreflightStatus = 'verified' | 'unverified' | 'conflicting';

export type LocalWorktreeIdentityPreflightReport = {
  executionAuthority: 'none';
  status: PreflightStatus;
  target: {
    databaseName: string;
    host: string;
    port: string;
    ownershipKey: string;
    targetFingerprint: string;
    targetFingerprintHash: string;
    profileVerified: true;
    registeredWorktree: true;
  };
  plannedAccounts: {
    runtime: string;
    migration: string;
    readOnly: string;
    host: '127.0.0.1';
  };
  schema: {
    status: PreflightStatus;
    exists: boolean | null;
    counts: {
      tables: number;
      views: number;
      procedures: number;
      functions: number;
      triggers: number;
      events: number;
    };
    empty: boolean | null;
  };
  accountMetadata: {
    status: PreflightStatus;
    accounts: Array<{ accountName: string; accountHost: string; authenticationPlugin: string }>;
    privilegeRows: Array<{
      sourceTable: string;
      accountName: string;
      accountHost: string;
      databaseName: string;
      objectName: string;
    }>;
    globalPrivilegeRows: Array<{ accountName: string; accountHost: string; privilegeName: string }>;
    proxyRows: Array<{
      granteeUser: string;
      granteeHost: string;
      proxiedUser: string;
      proxiedHost: string;
      delegationCapability: boolean;
      grantor: string;
      grantedAt: string;
      relevance: 'planned-grantee' | 'planned-proxied-account' | 'server-admin-delegation';
    }>;
    roleRows: Array<{ roleName: string; roleHost: string; memberName: string; memberHost: string }>;
    defaultRoleRows: Array<{
      accountName: string;
      accountHost: string;
      roleName: string;
      roleHost: string;
    }>;
    liveConnections: Array<{
      accountName: string;
      clientHost: string;
      databaseName: string | null;
      command: string;
    }>;
  };
  server: {
    versionStatus: PreflightStatus;
    version: string | null;
    versionComment: string | null;
    authenticationVariablesStatus: PreflightStatus;
    authenticationVariables: Array<{ name: string; value: string }>;
    authenticationVariablesMissing: string[];
    authenticationPluginsStatus: PreflightStatus;
    authenticationPlugins: Array<{ name: string; status: string; type: string }>;
  };
  findings: Array<{ status: PreflightStatus; check: string; summary: string }>;
};

const SQL = Object.freeze({
  schema:
    'SELECT SCHEMA_NAME AS schema_name FROM information_schema.schemata WHERE SCHEMA_NAME = ?',
  tables:
    'SELECT TABLE_TYPE AS object_type, COUNT(*) AS object_count FROM information_schema.tables WHERE TABLE_SCHEMA = ? GROUP BY TABLE_TYPE',
  routines:
    'SELECT ROUTINE_TYPE AS routine_type, COUNT(*) AS object_count FROM information_schema.routines WHERE ROUTINE_SCHEMA = ? GROUP BY ROUTINE_TYPE',
  triggers:
    'SELECT COUNT(*) AS object_count FROM information_schema.triggers WHERE TRIGGER_SCHEMA = ?',
  events: 'SELECT COUNT(*) AS object_count FROM information_schema.events WHERE EVENT_SCHEMA = ?',
  accounts:
    'SELECT User AS account_name, Host AS account_host, plugin AS authentication_plugin FROM mysql.user WHERE User IN (?, ?, ?) ORDER BY User, Host',
  privileges:
    "SELECT 'mysql.db' AS source_table, User AS account_name, Host AS account_host, Db AS database_name, '*' AS object_name FROM mysql.db WHERE User IN (?, ?, ?) UNION ALL SELECT 'mysql.tables_priv' AS source_table, User AS account_name, Host AS account_host, Db AS database_name, Table_name AS object_name FROM mysql.tables_priv WHERE User IN (?, ?, ?) UNION ALL SELECT 'mysql.columns_priv' AS source_table, User AS account_name, Host AS account_host, Db AS database_name, CONCAT(Table_name, '.', Column_name) AS object_name FROM mysql.columns_priv WHERE User IN (?, ?, ?) UNION ALL SELECT 'mysql.procs_priv' AS source_table, User AS account_name, Host AS account_host, Db AS database_name, Routine_name AS object_name FROM mysql.procs_priv WHERE User IN (?, ?, ?)",
  globalPrivileges:
    'SELECT USER AS account_name, HOST AS account_host, PRIV AS privilege_name FROM mysql.global_grants WHERE USER IN (?, ?, ?) ORDER BY USER, HOST, PRIV',
  proxies:
    'SELECT User AS grantee_user, Host AS grantee_host, Proxied_user AS proxied_user, Proxied_host AS proxied_host, With_grant AS delegation_capability, Grantor AS grantor, Timestamp AS granted_at FROM mysql.proxies_priv ORDER BY User, Host, Proxied_user, Proxied_host',
  roles:
    'SELECT FROM_USER AS role_name, FROM_HOST AS role_host, TO_USER AS member_name, TO_HOST AS member_host FROM mysql.role_edges WHERE FROM_USER IN (?, ?, ?) OR TO_USER IN (?, ?, ?) ORDER BY FROM_USER, FROM_HOST, TO_USER, TO_HOST',
  defaultRoles:
    'SELECT HOST AS account_host, USER AS account_name, DEFAULT_ROLE_HOST AS role_host, DEFAULT_ROLE_USER AS role_name FROM mysql.default_roles WHERE USER IN (?, ?, ?) OR DEFAULT_ROLE_USER IN (?, ?, ?) ORDER BY USER, HOST, DEFAULT_ROLE_USER, DEFAULT_ROLE_HOST',
  processList:
    'SELECT USER AS account_name, HOST AS client_host, DB AS database_name, COMMAND AS command FROM information_schema.PROCESSLIST WHERE USER IN (?, ?, ?) ORDER BY USER, HOST, DB',
  version: 'SELECT VERSION() AS server_version, @@version_comment AS version_comment',
  authenticationVariables:
    "SHOW GLOBAL VARIABLES WHERE Variable_name IN ('check_proxy_users', 'mysql_native_password_proxy_users', 'sha256_password_proxy_users', 'default_authentication_plugin', 'authentication_policy')",
  authenticationPlugins:
    "SELECT PLUGIN_NAME AS plugin_name, PLUGIN_STATUS AS plugin_status, PLUGIN_TYPE AS plugin_type FROM information_schema.PLUGINS WHERE PLUGIN_TYPE = 'AUTHENTICATION' ORDER BY PLUGIN_NAME",
});

const AUTHENTICATION_VARIABLE_NAMES = [
  'check_proxy_users',
  'mysql_native_password_proxy_users',
  'sha256_password_proxy_users',
  'default_authentication_plugin',
  'authentication_policy',
] as const;

function identityFromPreflightContext(authority: ResolvedDatabaseAuthority): GitWorktreeIdentity {
  const { context } = authority;
  return {
    repositoryRoot: context.repository.root,
    gitCommonDirectory: '(private-not-required-by-profile)',
    gitCommonDirectoryFingerprint: context.repository.gitCommonDirectoryFingerprint,
    worktreePath: context.worktree.path,
    branch: context.worktree.branch,
    head: context.repository.head,
    upstream: context.worktree.upstream,
    originMainHead: null,
    registered: context.worktree.registered,
    clean: context.worktree.clean,
    ownershipKey: context.worktree.ownershipKey,
    expectedWorktreeDatabase: context.worktree.expectedDatabase,
  };
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * Derives the only target the CLI may select from the current registered
 * checkout. User-supplied target values are assertions against this binding,
 * never an arbitrary database selector.
 */
export function deriveLocalWorktreeIdentityPreflightTarget(input: {
  identity: GitWorktreeIdentity;
  expected: IdentityPreflightExpectation;
  profileRoot?: string;
}): string {
  const { identity, expected } = input;
  const fingerprint = `mysql://127.0.0.1:3307/${identity.expectedWorktreeDatabase}`;
  if (
    !identity.registered ||
    identity.ownershipKey !== expected.ownershipKey ||
    identity.expectedWorktreeDatabase !== expected.databaseName ||
    fingerprint !== expected.targetFingerprint ||
    sha256(fingerprint) !== expected.targetFingerprintHash
  ) {
    throw new Error(
      'Identity preflight refused: exact registered target, owner, and fingerprint binding differs.',
    );
  }

  let profile;
  try {
    profile = readWorktreeDatabaseProfile(identity, input.profileRoot);
  } catch {
    throw new Error(
      'Identity preflight refused: matching Authority ownership profile is unavailable.',
    );
  }
  if (
    !profile ||
    profile.ownershipKey !== expected.ownershipKey ||
    profile.databaseName !== expected.databaseName ||
    profile.worktreePath !== identity.worktreePath ||
    profile.gitCommonDirectoryFingerprint !== identity.gitCommonDirectoryFingerprint
  ) {
    throw new Error(
      'Identity preflight refused: matching Authority ownership profile is unavailable.',
    );
  }
  return fingerprint;
}

function rowsFromResult(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) {
    if (Array.isArray(result[0])) {
      return result[0] as Array<Record<string, unknown>>;
    }
    return result as Array<Record<string, unknown>>;
  }
  if (result && typeof result === 'object' && 'rows' in result) {
    const rows = (result as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows as Array<Record<string, unknown>>;
  }
  return [];
}

function text(value: unknown): string {
  return value == null ? '' : String(value);
}

function count(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function mysqlBoolean(value: unknown): boolean {
  return ['1', 'Y', 'YES', 'TRUE'].includes(text(value).toUpperCase());
}

function accountParameters(accounts: readonly string[]): string[] {
  return [...accounts];
}

/**
 * Refuses mismatched targets before any SQL connection is opened. The explicit
 * CLI expectation is an assertion about the resolved Authority context, never
 * an alternate target selector.
 */
export function assertLocalWorktreeIdentityPreflightBinding(input: {
  authority: ResolvedDatabaseAuthority;
  expected: IdentityPreflightExpectation;
  profileRoot?: string;
}): {
  identity: GitWorktreeIdentity;
  target: {
    ownershipKey: string;
    worktreePath: string;
    gitCommonDirectoryFingerprint: string;
    databaseName: string;
    host: string;
    port: string;
    targetFingerprint: string;
    targetFingerprintHash: string;
  };
} {
  const { authority, expected } = input;
  const context = authority.context;
  const canonicalFingerprint = `mysql://${context.host}:${context.port}/${context.databaseName}`;
  if (
    context.operation !== 'database-identity-inventory' ||
    context.targetClass !== 'disposable-worktree' ||
    context.provider !== 'mysql' ||
    context.dialect !== 'mysql' ||
    !context.local ||
    context.host !== '127.0.0.1' ||
    context.port !== '3307' ||
    context.databaseName === 'listify_local' ||
    !/^listify_wt_[a-z0-9_]+_[a-f0-9]{12}$/.test(context.databaseName) ||
    !context.worktree.registered ||
    !context.worktree.ownershipMatches ||
    context.worktree.expectedDatabase !== context.databaseName ||
    context.worktree.ownershipKey !== expected.ownershipKey ||
    context.databaseName !== expected.databaseName ||
    context.targetFingerprint !== canonicalFingerprint ||
    context.targetFingerprint !== expected.targetFingerprint ||
    context.targetFingerprintHash !== sha256(context.targetFingerprint) ||
    context.targetFingerprintHash !== expected.targetFingerprintHash
  ) {
    throw new Error(
      'Identity preflight refused: exact registered target, owner, and fingerprint binding differs.',
    );
  }

  const identity = identityFromPreflightContext(authority);
  let profile;
  try {
    profile = readWorktreeDatabaseProfile(identity, input.profileRoot);
  } catch {
    throw new Error(
      'Identity preflight refused: matching Authority ownership profile is unavailable.',
    );
  }
  if (
    !profile ||
    profile.ownershipKey !== expected.ownershipKey ||
    profile.databaseName !== expected.databaseName ||
    profile.worktreePath !== context.worktree.path ||
    profile.gitCommonDirectoryFingerprint !== context.repository.gitCommonDirectoryFingerprint
  ) {
    throw new Error(
      'Identity preflight refused: matching Authority ownership profile is unavailable.',
    );
  }

  return {
    identity,
    target: {
      ownershipKey: context.worktree.ownershipKey,
      worktreePath: context.worktree.path,
      gitCommonDirectoryFingerprint: context.repository.gitCommonDirectoryFingerprint,
      databaseName: context.databaseName,
      host: context.host,
      port: context.port,
      targetFingerprint: context.targetFingerprint,
      targetFingerprintHash: context.targetFingerprintHash,
    },
  };
}

async function readRows(
  connection: AuthoritySqlConnection,
  statement: string,
  values: readonly unknown[] = [],
): Promise<Array<Record<string, unknown>> | null> {
  try {
    assertLocalAccountInventoryReadStatement(statement);
    return rowsFromResult(await connection.query(statement, values));
  } catch {
    return null;
  }
}

function queryStatus<T>(value: T | null): PreflightStatus {
  return value === null ? 'unverified' : 'verified';
}

function overallStatus(statuses: readonly PreflightStatus[]): PreflightStatus {
  if (statuses.includes('conflicting')) return 'conflicting';
  if (statuses.includes('unverified')) return 'unverified';
  return 'verified';
}

export async function inspectLocalWorktreeIdentityPreflight(input: {
  authority: ResolvedDatabaseAuthority;
  decision: AuthorizedDatabaseOperation;
  connection: AuthoritySqlConnection;
  expected: IdentityPreflightExpectation;
  profileRoot?: string;
}): Promise<LocalWorktreeIdentityPreflightReport> {
  const { authority, decision, connection } = input;
  assertAuthorizedDatabaseOperation(authority, decision, ['database-identity-inventory']);
  const { target } = assertLocalWorktreeIdentityPreflightBinding(input);
  const binding = {
    ownershipKey: target.ownershipKey,
    worktreePath: target.worktreePath,
    gitCommonDirectoryFingerprint: target.gitCommonDirectoryFingerprint,
    databaseName: target.databaseName,
    host: target.host,
    port: target.port,
    targetFingerprint: target.targetFingerprint,
    targetFingerprintHash: target.targetFingerprintHash,
  };
  const planned = {
    runtime: deriveLocalWorktreeAccountName(binding, 'runtime'),
    migration: deriveLocalWorktreeAccountName(binding, 'migration'),
    readOnly: deriveLocalWorktreeAccountName(binding, 'read-only'),
  };
  const accountNames = [planned.runtime, planned.migration, planned.readOnly];
  const threeNames = accountParameters(accountNames);
  const twelveNames = [...threeNames, ...threeNames, ...threeNames, ...threeNames];
  const sixNames = [...threeNames, ...threeNames];

  const [schemaRows, tableRows, routineRows, triggerRows, eventRows] = await Promise.all([
    readRows(connection, SQL.schema, [target.databaseName]),
    readRows(connection, SQL.tables, [target.databaseName]),
    readRows(connection, SQL.routines, [target.databaseName]),
    readRows(connection, SQL.triggers, [target.databaseName]),
    readRows(connection, SQL.events, [target.databaseName]),
  ]);
  const [
    accountRows,
    privilegeRows,
    globalPrivilegeRows,
    allProxyRows,
    roleRows,
    defaultRoleRows,
    processRows,
  ] = await Promise.all([
    readRows(connection, SQL.accounts, threeNames),
    readRows(connection, SQL.privileges, twelveNames),
    readRows(connection, SQL.globalPrivileges, threeNames),
    readRows(connection, SQL.proxies),
    readRows(connection, SQL.roles, sixNames),
    readRows(connection, SQL.defaultRoles, sixNames),
    readRows(connection, SQL.processList, threeNames),
  ]);
  const [versionRows, variableRows, pluginRows] = await Promise.all([
    readRows(connection, SQL.version),
    readRows(connection, SQL.authenticationVariables),
    readRows(connection, SQL.authenticationPlugins),
  ]);

  const schemaExists =
    schemaRows === null
      ? null
      : schemaRows.some(row => text(row.schema_name ?? row.SCHEMA_NAME) === target.databaseName);
  const counts = {
    tables:
      tableRows === null
        ? 0
        : tableRows
            .filter(row => text(row.object_type ?? row.TABLE_TYPE).toUpperCase() === 'BASE TABLE')
            .reduce((total, row) => total + count(row.object_count ?? row.OBJECT_COUNT), 0),
    views:
      tableRows === null
        ? 0
        : tableRows
            .filter(row => text(row.object_type ?? row.TABLE_TYPE).toUpperCase() === 'VIEW')
            .reduce((total, row) => total + count(row.object_count ?? row.OBJECT_COUNT), 0),
    procedures:
      routineRows === null
        ? 0
        : routineRows
            .filter(row => text(row.routine_type ?? row.ROUTINE_TYPE).toUpperCase() === 'PROCEDURE')
            .reduce((total, row) => total + count(row.object_count ?? row.OBJECT_COUNT), 0),
    functions:
      routineRows === null
        ? 0
        : routineRows
            .filter(row => text(row.routine_type ?? row.ROUTINE_TYPE).toUpperCase() === 'FUNCTION')
            .reduce((total, row) => total + count(row.object_count ?? row.OBJECT_COUNT), 0),
    triggers:
      triggerRows === null
        ? 0
        : count(triggerRows[0]?.object_count ?? triggerRows[0]?.OBJECT_COUNT),
    events:
      eventRows === null ? 0 : count(eventRows[0]?.object_count ?? eventRows[0]?.OBJECT_COUNT),
  };
  const schemaQueriesComplete = [schemaRows, tableRows, routineRows, triggerRows, eventRows].every(
    rows => rows !== null,
  );
  const objectCount = Object.values(counts).reduce((sum, value) => sum + value, 0);
  const schemaStatus: PreflightStatus = !schemaQueriesComplete
    ? 'unverified'
    : schemaExists !== true || objectCount > 0
      ? 'conflicting'
      : 'verified';

  const plannedSet = new Set(accountNames);
  const accounts = (accountRows ?? []).map(row => ({
    accountName: text(row.account_name ?? row.User),
    accountHost: text(row.account_host ?? row.Host),
    authenticationPlugin: text(row.authentication_plugin ?? row.plugin),
  }));
  const privileges = (privilegeRows ?? []).map(row => ({
    sourceTable: text(row.source_table),
    accountName: text(row.account_name),
    accountHost: text(row.account_host),
    databaseName: text(row.database_name),
    objectName: text(row.object_name),
  }));
  const globalPrivileges = (globalPrivilegeRows ?? []).map(row => ({
    accountName: text(row.account_name),
    accountHost: text(row.account_host),
    privilegeName: text(row.privilege_name),
  }));
  const proxies = (allProxyRows ?? []).flatMap(row => {
    const granteeUser = text(row.grantee_user ?? row.User);
    const granteeHost = text(row.grantee_host ?? row.Host);
    const proxiedUser = text(row.proxied_user ?? row.Proxied_user);
    const proxiedHost = text(row.proxied_host ?? row.Proxied_host);
    const delegationCapability = mysqlBoolean(row.delegation_capability ?? row.With_grant);
    const relevance:
      | LocalWorktreeIdentityPreflightReport['accountMetadata']['proxyRows'][number]['relevance']
      | null = plannedSet.has(granteeUser)
      ? 'planned-grantee'
      : plannedSet.has(proxiedUser)
        ? 'planned-proxied-account'
        : granteeUser === 'root' &&
            granteeHost === 'localhost' &&
            proxiedUser === '' &&
            proxiedHost === '' &&
            delegationCapability
          ? 'server-admin-delegation'
          : null;
    if (!relevance) return [];
    return [
      {
        granteeUser,
        granteeHost,
        proxiedUser,
        proxiedHost,
        delegationCapability,
        grantor: text(row.grantor ?? row.Grantor),
        grantedAt: text(row.granted_at ?? row.Timestamp),
        relevance,
      },
    ];
  });
  const roles = (roleRows ?? []).map(row => ({
    roleName: text(row.role_name ?? row.FROM_USER),
    roleHost: text(row.role_host ?? row.FROM_HOST),
    memberName: text(row.member_name ?? row.TO_USER),
    memberHost: text(row.member_host ?? row.TO_HOST),
  }));
  const defaultRoles = (defaultRoleRows ?? []).map(row => ({
    accountName: text(row.account_name ?? row.USER),
    accountHost: text(row.account_host ?? row.HOST),
    roleName: text(row.role_name ?? row.DEFAULT_ROLE_USER),
    roleHost: text(row.role_host ?? row.DEFAULT_ROLE_HOST),
  }));
  const liveConnections = (processRows ?? []).map(row => ({
    accountName: text(row.account_name ?? row.USER),
    clientHost: text(row.client_host ?? row.HOST),
    databaseName:
      row.database_name == null && row.DB == null ? null : text(row.database_name ?? row.DB),
    command: text(row.command ?? row.COMMAND),
  }));

  const metadataQueries = [
    accountRows,
    privilegeRows,
    globalPrivilegeRows,
    allProxyRows,
    roleRows,
    defaultRoleRows,
    processRows,
  ];
  const metadataComplete = metadataQueries.every(rows => rows !== null);
  const hasAccountConflict =
    accounts.length +
      privileges.length +
      globalPrivileges.length +
      proxies.filter(proxy => proxy.relevance !== 'server-admin-delegation').length +
      roles.length +
      defaultRoles.length +
      liveConnections.length >
    0;
  const accountStatus: PreflightStatus = !metadataComplete
    ? 'unverified'
    : hasAccountConflict
      ? 'conflicting'
      : 'verified';

  const version = versionRows?.[0];
  const serverVersion = version ? text(version.server_version ?? version['VERSION()']) : null;
  const serverVersionComment = version
    ? text(version.version_comment ?? version['@@version_comment'])
    : null;
  const authenticationVariables = (variableRows ?? []).map(row => ({
    name: text(row.Variable_name ?? row.variable_name),
    value: text(row.Value ?? row.value),
  }));
  const observedVariableNames = new Set(authenticationVariables.map(variable => variable.name));
  // MySQL 8.4 removed default_authentication_plugin. Keep all proxy checks and
  // authentication_policy mandatory, including when a version is unavailable.
  const mysql84 =
    /^8\.4\.\d+(?:[-+.]|$)/.test(serverVersion ?? '') &&
    !/mariadb|tidb/i.test(`${serverVersion} ${serverVersionComment}`);
  const authenticationVariablesMissing = AUTHENTICATION_VARIABLE_NAMES.filter(
    name =>
      !(mysql84 && name === 'default_authentication_plugin') && !observedVariableNames.has(name),
  );
  const authenticationVariablesStatus: PreflightStatus =
    variableRows === null || authenticationVariablesMissing.length > 0 ? 'unverified' : 'verified';
  const authenticationPlugins = (pluginRows ?? []).map(row => ({
    name: text(row.plugin_name ?? row.PLUGIN_NAME),
    status: text(row.plugin_status ?? row.PLUGIN_STATUS),
    type: text(row.plugin_type ?? row.PLUGIN_TYPE),
  }));

  const findings: LocalWorktreeIdentityPreflightReport['findings'] = [
    {
      status: schemaStatus,
      check: 'target-schema-objects',
      summary:
        schemaExists === null
          ? 'Schema existence or object counts could not be verified.'
          : schemaExists === false
            ? 'The exact target schema does not exist; it is not reported as an empty existing schema.'
            : objectCount > 0
              ? 'The target schema contains one or more objects.'
              : 'The target schema exists and contains zero tables, views, routines, triggers, and events.',
    },
    {
      status: accountStatus,
      check: 'planned-account-metadata',
      summary: !metadataComplete
        ? 'One or more account, grant, proxy, role, or process metadata reads were unavailable.'
        : hasAccountConflict
          ? 'Planned account names or potentially applicable proxy metadata already exist.'
          : proxies.some(proxy => proxy.relevance === 'server-admin-delegation')
            ? 'No planned identity collisions were found; the standard root proxy-delegation capability is recorded separately.'
            : 'No account, privilege, proxy, role, or live-process metadata matched the planned identities.',
    },
    {
      status: queryStatus(versionRows),
      check: 'connected-server-version',
      summary:
        versionRows === null
          ? 'SELECT VERSION() could not be verified.'
          : 'The connected server version was read.',
    },
    {
      status: authenticationVariablesStatus,
      check: 'authentication-variables',
      summary:
        variableRows === null
          ? 'Authentication and proxy variables could not be verified.'
          : authenticationVariablesMissing.length > 0
            ? 'One or more expected authentication or proxy variables were unavailable.'
            : 'Expected authentication and proxy variables were read.',
    },
    {
      status: queryStatus(pluginRows),
      check: 'authentication-plugins',
      summary:
        pluginRows === null
          ? 'Loaded authentication plugins could not be verified.'
          : 'Loaded authentication plugin metadata was read.',
    },
  ];
  const overall = overallStatus(findings.map(finding => finding.status));

  return {
    executionAuthority: 'none',
    status: overall,
    target: {
      databaseName: target.databaseName,
      host: target.host,
      port: target.port,
      ownershipKey: target.ownershipKey,
      targetFingerprint: target.targetFingerprint,
      targetFingerprintHash: target.targetFingerprintHash,
      profileVerified: true,
      registeredWorktree: true,
    },
    plannedAccounts: { ...planned, host: '127.0.0.1' },
    schema: {
      status: schemaStatus,
      exists: schemaExists,
      counts,
      empty:
        schemaExists === null || !schemaQueriesComplete ? null : schemaExists && objectCount === 0,
    },
    accountMetadata: {
      status: accountStatus,
      accounts,
      privilegeRows: privileges,
      globalPrivilegeRows: globalPrivileges,
      proxyRows: proxies,
      roleRows: roles,
      defaultRoleRows: defaultRoles,
      liveConnections,
    },
    server: {
      versionStatus: queryStatus(versionRows),
      version: serverVersion,
      versionComment: serverVersionComment,
      authenticationVariablesStatus,
      authenticationVariables,
      authenticationVariablesMissing,
      authenticationPluginsStatus: queryStatus(pluginRows),
      authenticationPlugins,
    },
    findings,
  };
}
