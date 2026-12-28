import { readFileSync } from 'node:fs';
import { isPortableProductionTarget, VM3_HOST_KEY, VM3_USERS } from './portableTarget';
import type { ResolvedDatabaseContext } from './types';
import { createHash, randomUUID } from 'node:crypto';
import * as canonicalSchema from '../../../drizzle/schema';
import { loadAndValidateMigrationManifest } from '../../migrations/migrationManifest';
import {
  normalizedDesiredSchema,
  summarizeCheckConstraintEnforcement,
  normalizedPhysicalSchema,
  compareNormalizedSchemas,
} from './schemaCongruency';
import {
  REHEARSAL,
  assertRehearsalAuthorization,
  verifyRehearsalResource,
} from './rehearsalAuthority';
import { compileRehearsalProbe, rehearsalCleanup, type RehearsalProbe } from './rehearsalProbes';
import mysql from 'mysql2/promise';
import { buildMysqlConnectionSecurityConfig } from '../databaseTls';
import {
  assertAuthorizedDatabaseOperation,
  type AuthorizedDatabaseOperation,
} from './authorization';
import { readDatabaseCredentialUrl } from './credentialVault';
import { localServiceSocketPath } from './localServicePaths';
import type { DatabaseOperation, ResolvedDatabaseAuthority } from './types';

export type AuthoritySqlConnection = {
  execute: (statement: string, values?: readonly unknown[]) => Promise<unknown>;
  query: (statement: string, values?: readonly unknown[]) => Promise<unknown>;
  end: () => Promise<void>;
};

export type AuthorityRuntimePool = {
  pool: mysql.Pool;
  end: () => Promise<void>;
};

/**
 * Every durable timestamp is represented as UTC. MySQL's TIMESTAMP type
 * converts values through the session timezone, so leaving a local server on
 * SYSTEM time silently changes a UTC timestamp string at write time.
 */
const UTC_SESSION_TIME_ZONE = '+00:00';

async function configureUtcSession(connection: {
  execute: (statement: string, values?: readonly unknown[]) => Promise<unknown>;
}): Promise<void> {
  await connection.execute(`SET time_zone = '${UTC_SESSION_TIME_ZONE}'`);
}

export class DatabaseTargetMismatchError extends Error {
  readonly code = 'DATABASE_TARGET_MISMATCH';

  constructor(targetFingerprintHash: string) {
    super(
      `Database connection refused: selected database does not match authorized fingerprint ${targetFingerprintHash.slice(0, 16)}.`,
    );
    this.name = 'DatabaseTargetMismatchError';
  }
}

const SQL_CONNECTION_OPERATIONS: readonly DatabaseOperation[] = [
  'ci-identity-bootstrap',
  'inspection-identity-provision',
  'migration-identity-provision',
  'runtime-identities-provision',
  'runtime-ledger-read-grant',
  'runtime-place-grant',
  'runtime-0197-grant',
  'runtime-0200-grant',
  'runtime-legal-grant',
  'b08-behavior-verify',
  'read-only-connect',
  'migration-plan',
  'migration-apply',
  'reference-seed',
  'foundation-seed',
  'demo-seed',
  'scenario-seed',
  'test-fixture',
  'verification',
  'browser-verification',
  'readiness',
  'diagnostics',
  'release-plan',
  'release-apply',
  'release-reference-plan',
  'release-reference-apply',
  'release-reference-verify',
  'legal-release-plan',
  'legal-release-apply',
  'legal-release-verify',
];

async function selectedDatabase(connection: {
  execute: (statement: string) => Promise<unknown>;
}): Promise<string> {
  const result: any = await connection.execute('SELECT DATABASE() AS database_name');
  const rows = Array.isArray(result?.[0])
    ? result[0]
    : Array.isArray(result?.rows)
      ? result.rows
      : Array.isArray(result)
        ? result
        : [];
  const row = rows[0] ?? {};
  return String(row.database_name ?? row.DATABASE_NAME ?? '');
}

async function verifySelectedTarget(
  connection: { execute: (statement: string) => Promise<unknown> },
  authority: ResolvedDatabaseAuthority,
  binding = authority.context.vm3,
): Promise<void> {
  if (binding) await verifyVm3Session(connection, binding);
  const selected = await selectedDatabase(connection);
  if (selected !== authority.context.databaseName) {
    throw new DatabaseTargetMismatchError(authority.context.targetFingerprintHash);
  }
}

export async function createAuthoritySqlConnection(
  authority: ResolvedDatabaseAuthority,
  decision: AuthorizedDatabaseOperation,
): Promise<AuthoritySqlConnection> {
  assertAuthorizedDatabaseOperation(authority, decision, SQL_CONNECTION_OPERATIONS);
  return openVerifiedConnection(authority, authority.credential);
}

// VM3 already binds the inspector URL and separate writer to the same target.
// Expose only canonical metadata here, never an alternate SQL connection.
export async function inspectVm3PlaceSchema(
  authority: ResolvedDatabaseAuthority,
  decision: AuthorizedDatabaseOperation,
) {
  assertAuthorizedDatabaseOperation(authority, decision, ['release-reference-apply']);
  const { context } = authority;
  if (
    !isPortableProductionTarget(context) ||
    context.vm3?.account !== VM3_USERS.migration + '@%' ||
    decision.credentialClass !== 'migration' ||
    context.credentialSource !== 'protected-migration-url'
  ) throw new Error('VM3 Place inspector requires the authorized release writer.');
  const url = new URL(readDatabaseCredentialUrl(authority.targetCredential));
  if (
    url.username !== VM3_USERS['read-only'] || !url.password || url.hash ||
    (url.search && url.search !== '?sslaccept=strict') ||
    url.protocol + '//' + url.host + url.pathname !== context.targetFingerprint
  ) throw new Error('VM3 Place inspector target mismatch.');
  const inspector = await openVerifiedConnection(authority, authority.targetCredential, {
    ...context.vm3,
    account: VM3_USERS['read-only'] + '@%',
  });
  try {
    return await normalizedPhysicalSchema(inspector, 'mysql', normalizedDesiredSchema(canonicalSchema));
  } finally {
    await inspector.end();
  }
}

async function openVerifiedConnection(
  authority: ResolvedDatabaseAuthority,
  credential: ResolvedDatabaseAuthority['credential'],
  binding = authority.context.vm3,
): Promise<AuthoritySqlConnection> {
  if (authority.context.provider !== 'mysql' || authority.context.dialect !== 'mysql') {
    throw new Error('Database connection refused: only the canonical MySQL provider is supported.');
  }
  const databaseUrl = readDatabaseCredentialUrl(credential);
  try {
    const config = connectionConfig(databaseUrl, authority.context);
    const connection = await mysql.createConnection({
      ...config,
      timezone: 'Z',
    });
    const wrapped: AuthoritySqlConnection = {
      // Each readiness sweep owns a fresh connection. Preparing its static reads
      // again adds network round trips; use the existing text protocol only when
      // there are no bound values. Parameterized reads retain driver preparation.
      execute: (statement, values) =>
        authority.context.operation === 'readiness' && !values?.length
          ? connection.query(statement)
          : connection.execute(statement, values as any),
      query: (statement, values) => connection.query(statement, values as any),
      end: () => connection.end(),
    };
    try {
      await configureUtcSession(wrapped);
      await verifySelectedTarget(wrapped, authority, binding);
    } catch (error) {
      await wrapped.end();
      throw error;
    }
    return wrapped;
  } catch (error) {
    if (error instanceof DatabaseTargetMismatchError) {
      throw error;
    }
    throw new Error(
      `Database connection failed for authorized fingerprint ${authority.context.targetFingerprintHash.slice(0, 16)}.`,
    );
  }
}

export async function createAuthorityRuntimePool(
  authority: ResolvedDatabaseAuthority,
  decision: AuthorizedDatabaseOperation,
): Promise<AuthorityRuntimePool> {
  assertAuthorizedDatabaseOperation(authority, decision, ['runtime-connect', 'worker-connect']);
  if (authority.context.provider !== 'mysql' || authority.context.dialect !== 'mysql') {
    throw new Error('Runtime connection refused: only the canonical MySQL provider is supported.');
  }
  const databaseUrl = readDatabaseCredentialUrl(authority.credential);
  let pool: mysql.Pool | undefined;
  try {
    const config = connectionConfig(databaseUrl, authority.context);
    const createdPool = mysql.createPool({
      ...config,
      timezone: 'Z',
      connectionLimit: 10,
      maxIdle: 10,
      idleTimeout: 60000,
      enableKeepAlive: true,
      keepAliveInitialDelay: 0,
    });
    pool = createdPool;
    if (authority.context.vm3) guardVm3Pool(createdPool, authority.context.vm3);
    // mysql2 emits `connection` before a newly created socket is leased from
    // the pool. Queueing this command here establishes UTC for every physical
    // connection, not only the verifier connection below.
    createdPool.on('connection', connection => {
      connection.query(`SET time_zone = '${UTC_SESSION_TIME_ZONE}'`, error => {
        if (error) connection.destroy();
      });
    });
    const verifier: AuthoritySqlConnection = {
      execute: statement => createdPool.execute(statement),
      query: statement => createdPool.query(statement),
      end: () => createdPool.end(),
    };
    await configureUtcSession(verifier);
    await verifySelectedTarget(verifier, authority);
    return { pool: createdPool, end: () => createdPool.end() };
  } catch (error) {
    if (pool) await pool.end().catch(() => undefined);
    if (error instanceof DatabaseTargetMismatchError) throw error;
    throw new Error(
      `Runtime database connection failed for authorized fingerprint ${authority.context.targetFingerprintHash.slice(0, 16)}.`,
    );
  }
}

export async function createLocalLifecycleAdminConnection(
  authority: ResolvedDatabaseAuthority,
  decision: AuthorizedDatabaseOperation,
  input: {
    socketPath?: string;
    password?: string;
  } = {},
): Promise<AuthoritySqlConnection> {
  assertAuthorizedDatabaseOperation(authority, decision, [
    'database-create',
    'database-dispose',
    'database-identity-provision',
    'reset',
    'rebuild',
    'lifecycle-admin',
  ]);
  return openLocalLifecycleAdminConnection(authority, input);
}

/** Authenticate a newly provisioned local role and read its own grants without logging its secret. */
export async function verifyLocalProvisionedRoleConnection(input: {
  authority: ResolvedDatabaseAuthority;
  decision: AuthorizedDatabaseOperation;
  binding: {
    host: string;
    port: string;
    databaseName: string;
    targetFingerprint: string;
    targetFingerprintHash: string;
  };
  accountName: string;
  password: string;
}): Promise<{ currentUser: string; selectedDatabase: string; grants: readonly string[] }> {
  const { authority, decision, binding, accountName, password } = input;
  assertAuthorizedDatabaseOperation(authority, decision, ['database-identity-provision']);
  if (
    authority.context.targetClass !== 'disposable-worktree' ||
    !authority.context.local ||
    authority.context.host !== '127.0.0.1' ||
    authority.context.port !== '3307' ||
    authority.context.credentialClass !== 'lifecycle-admin' ||
    binding.host !== authority.context.host ||
    binding.port !== authority.context.port ||
    binding.databaseName !== authority.context.databaseName ||
    binding.targetFingerprint !== authority.context.targetFingerprint ||
    binding.targetFingerprintHash !== authority.context.targetFingerprintHash ||
    !/^[a-z0-9_]{1,32}$/.test(accountName) ||
    password.length < 16
  ) {
    throw new Error('Local role verification refused: identity or exact target binding differs.');
  }
  let connection: mysql.Connection | undefined;
  try {
    connection = await mysql.createConnection({
      host: binding.host,
      port: Number(binding.port),
      database: binding.databaseName,
      user: accountName,
      password,
      timezone: 'Z',
      multipleStatements: false,
      connectTimeout: 10000,
    });
    const [identityRows] = await connection.query(
      // CURRENT_USER is reserved in MySQL 8.0.46; the alias must be quoted
      // or the query fails with ER_PARSE_ERROR (1064) at 'current_user'.
      'SELECT CURRENT_USER() AS `current_user`, DATABASE() AS `selected_database`',
    );
    const identityRow = (identityRows as Array<Record<string, unknown>>)[0] ?? {};
    const currentUser = String(identityRow.current_user ?? '');
    const selectedDatabase = String(identityRow.selected_database ?? '');
    if (currentUser !== `${accountName}@127.0.0.1` || selectedDatabase !== binding.databaseName) {
      throw new Error('Local role verification refused: authenticated account or selected database differs.');
    }
    const [grantRows] = await connection.query('SHOW GRANTS');
    const grants = (grantRows as Array<Record<string, unknown>>).flatMap(row =>
      Object.values(row).map(String),
    );
    if (grants.length === 0) throw new Error('Local role verification refused: grant set is empty.');
    return { currentUser, selectedDatabase, grants: Object.freeze(grants) };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Local role verification refused:')) throw error;
    throw new Error('Local role verification refused: exact target login or grant inspection failed.');
  } finally {
    if (connection) await connection.end().catch(() => undefined);
  }
}

const LOCAL_ACCOUNT_INVENTORY_READS = new Set([
  'SELECT SCHEMA_NAME AS schema_name FROM information_schema.schemata WHERE SCHEMA_NAME = ?',
  'SELECT User AS account_name, Host AS account_host FROM mysql.user ORDER BY User, Host',
  'SELECT User AS account_name, Host AS account_host, Db AS database_name FROM mysql.db UNION ALL SELECT User AS account_name, Host AS account_host, Db AS database_name FROM mysql.tables_priv UNION ALL SELECT User AS account_name, Host AS account_host, Db AS database_name FROM mysql.columns_priv UNION ALL SELECT User AS account_name, Host AS account_host, Db AS database_name FROM mysql.procs_priv',
  'SELECT USER AS account_name, HOST AS account_host FROM mysql.global_grants',
  'SELECT User AS account_name, Host AS account_host FROM mysql.proxies_priv',
  'SELECT USER AS account_name, HOST AS client_host, DB AS database_name FROM information_schema.PROCESSLIST',
  'SELECT FROM_USER AS role_name, FROM_HOST AS role_host, TO_USER AS member_name, TO_HOST AS member_host FROM mysql.role_edges',
  'SELECT HOST AS account_host, USER AS account_name, DEFAULT_ROLE_HOST AS role_host, DEFAULT_ROLE_USER AS role_name FROM mysql.default_roles',
  'SELECT TABLE_TYPE AS object_type, COUNT(*) AS object_count FROM information_schema.tables WHERE TABLE_SCHEMA = ? GROUP BY TABLE_TYPE',
  'SELECT ROUTINE_TYPE AS routine_type, COUNT(*) AS object_count FROM information_schema.routines WHERE ROUTINE_SCHEMA = ? GROUP BY ROUTINE_TYPE',
  'SELECT COUNT(*) AS object_count FROM information_schema.triggers WHERE TRIGGER_SCHEMA = ?',
  'SELECT COUNT(*) AS object_count FROM information_schema.events WHERE EVENT_SCHEMA = ?',
  'SELECT User AS account_name, Host AS account_host, plugin AS authentication_plugin FROM mysql.user WHERE User IN (?, ?, ?) ORDER BY User, Host',
  "SELECT 'mysql.db' AS source_table, User AS account_name, Host AS account_host, Db AS database_name, '*' AS object_name FROM mysql.db WHERE User IN (?, ?, ?) UNION ALL SELECT 'mysql.tables_priv' AS source_table, User AS account_name, Host AS account_host, Db AS database_name, Table_name AS object_name FROM mysql.tables_priv WHERE User IN (?, ?, ?) UNION ALL SELECT 'mysql.columns_priv' AS source_table, User AS account_name, Host AS account_host, Db AS database_name, CONCAT(Table_name, '.', Column_name) AS object_name FROM mysql.columns_priv WHERE User IN (?, ?, ?) UNION ALL SELECT 'mysql.procs_priv' AS source_table, User AS account_name, Host AS account_host, Db AS database_name, Routine_name AS object_name FROM mysql.procs_priv WHERE User IN (?, ?, ?)",
  'SELECT USER AS account_name, HOST AS account_host, PRIV AS privilege_name FROM mysql.global_grants WHERE USER IN (?, ?, ?) ORDER BY USER, HOST, PRIV',
  'SELECT User AS grantee_user, Host AS grantee_host, Proxied_user AS proxied_user, Proxied_host AS proxied_host, With_grant AS delegation_capability, Grantor AS grantor, Timestamp AS granted_at FROM mysql.proxies_priv ORDER BY User, Host, Proxied_user, Proxied_host',
  'SELECT FROM_USER AS role_name, FROM_HOST AS role_host, TO_USER AS member_name, TO_HOST AS member_host FROM mysql.role_edges WHERE FROM_USER IN (?, ?, ?) OR TO_USER IN (?, ?, ?) ORDER BY FROM_USER, FROM_HOST, TO_USER, TO_HOST',
  'SELECT HOST AS account_host, USER AS account_name, DEFAULT_ROLE_HOST AS role_host, DEFAULT_ROLE_USER AS role_name FROM mysql.default_roles WHERE USER IN (?, ?, ?) OR DEFAULT_ROLE_USER IN (?, ?, ?) ORDER BY USER, HOST, DEFAULT_ROLE_USER, DEFAULT_ROLE_HOST',
  'SELECT USER AS account_name, HOST AS client_host, DB AS database_name, COMMAND AS command FROM information_schema.PROCESSLIST WHERE USER IN (?, ?, ?) ORDER BY USER, HOST, DB',
  'SELECT VERSION() AS server_version, @@version_comment AS version_comment',
  "SHOW GLOBAL VARIABLES WHERE Variable_name IN ('check_proxy_users', 'mysql_native_password_proxy_users', 'sha256_password_proxy_users', 'default_authentication_plugin', 'authentication_policy')",
  "SELECT PLUGIN_NAME AS plugin_name, PLUGIN_STATUS AS plugin_status, PLUGIN_TYPE AS plugin_type FROM information_schema.PLUGINS WHERE PLUGIN_TYPE = 'AUTHENTICATION' ORDER BY PLUGIN_NAME",
]);

export function assertLocalAccountInventoryReadStatement(statement: string): void {
  const normalized = statement.trim().replace(/\s+/g, ' ').replace(/;$/, '');
  if (LOCAL_ACCOUNT_INVENTORY_READS.has(normalized)) return;
  if (/^SHOW GRANTS FOR '[A-Za-z0-9_.$:%-]{1,128}'@'[A-Za-z0-9_.$:%-]{1,128}'$/i.test(normalized)) return;
  throw new Error('Account inventory connection refused: statement is outside the read-only inventory allowlist.');
}

export async function createLocalAccountInventoryConnection(
  authority: ResolvedDatabaseAuthority,
  decision: AuthorizedDatabaseOperation,
  input: { socketPath?: string; password?: string } = {},
): Promise<AuthoritySqlConnection> {
  assertAuthorizedDatabaseOperation(authority, decision, ['database-identity-inventory']);
  const connection = await openLocalLifecycleAdminConnection(authority, input, false);
  return {
    execute: (statement, values) => {
      assertLocalAccountInventoryReadStatement(statement);
      return connection.execute(statement, values);
    },
    query: (statement, values) => {
      assertLocalAccountInventoryReadStatement(statement);
      return connection.query(statement, values);
    },
    end: () => connection.end(),
  };
}

async function openLocalLifecycleAdminConnection(
  authority: ResolvedDatabaseAuthority,
  input: { socketPath?: string; password?: string },
  configureSession = true,
): Promise<AuthoritySqlConnection> {
  if (
    !authority.context.local ||
    authority.context.port !== '3307' ||
    authority.context.credentialClass !== 'lifecycle-admin'
  ) {
    throw new Error('Lifecycle administration refused: target is not the approved local topology.');
  }
  try {
    const connection = await mysql.createConnection({
      socketPath: input.socketPath ?? localServiceSocketPath(),
      user: 'root',
      timezone: 'Z',
      ...(input.password === undefined ? {} : { password: input.password }),
    });
    const wrapped: AuthoritySqlConnection = {
      execute: (statement, values) => connection.execute(statement, values as any),
      query: (statement, values) => connection.query(statement, values as any),
      end: () => connection.end(),
    };
    if (configureSession) {
      try {
        await configureUtcSession(wrapped);
      } catch (error) {
        await wrapped.end();
        throw error;
      }
    }
    return wrapped;
  } catch {
    throw new Error('Lifecycle administration could not connect to the approved local server.');
  }
}

/** Dedicated remote rehearsal path. Generic SQL/runtime factories never admit this operation. */
export async function createAuthorityRehearsalSession(
  authority: ResolvedDatabaseAuthority,
  decision: AuthorizedDatabaseOperation,
  mode: 'preflight' | 'regression' = 'regression',
): Promise<{
  run: (connection: 0 | 1, probe: RehearsalProbe, slots?: readonly number[]) => Promise<unknown>;
  end: () => Promise<void>;
  evidence: Record<string, unknown>;
}> {
  assertAuthorizedDatabaseOperation(authority, decision, ['rehearsal-regression']);
  const checkApproval = () =>
    assertRehearsalAuthorization(authority.context, decision.approvalReference ?? undefined);
  checkApproval();
  if (mode !== 'preflight' && mode !== 'regression') throw new Error('Unknown rehearsal mode.');
  await verifyRehearsalResource();
  const u = new URL(readDatabaseCredentialUrl(authority.credential));
  // Do not pass arbitrary URI options to mysql2 (host/socket/multipleStatements overrides).
  if (u.search && u.search !== '?sslaccept=strict')
    throw new Error('Rehearsal refused: unsupported connection options.');
  if (
    u.hostname !== REHEARSAL.hostname ||
    u.pathname !== `/${REHEARSAL.database}` ||
    (u.port && u.port !== '3306') ||
    u.protocol !== 'mysql:'
  )
    throw new Error('Rehearsal credential identity mismatch.');
  const connections: mysql.Connection[] = [];
  const nonce = randomUUID();
  const lock = 'property-listify:azure84:bounded-rehearsal';
  let initialized = false;
  let closed = false;
  let statements = 0;
  let writeAttempted = false;
  const queryRows = async (c: mysql.Connection, sql: string) => (await c.query(sql))[0] as any[];
  try {
    for (let i = 0; i < 2; i++) {
      const c = await mysql.createConnection({
        host: REHEARSAL.hostname,
        port: 3306,
        database: REHEARSAL.database,
        user: decodeURIComponent(u.username),
        password: decodeURIComponent(u.password),
        ssl: { rejectUnauthorized: true, verifyIdentity: true, minVersion: 'TLSv1.2' },
        timezone: 'Z',
        multipleStatements: false,
        connectTimeout: 15000,
      });
      connections.push(c);
      await configureUtcSession(c);
      await verifySelectedTarget(c, authority);
      const [identity] = await queryRows(
        c,
        'SELECT VERSION() version,@@session.time_zone time_zone',
      );
      const tls = await queryRows(c, "SHOW SESSION STATUS LIKE 'Ssl_cipher'");
      if (
        !/^8\.(0|4)\./.test(identity?.version) ||
        !String(identity?.version).endsWith('-azure') ||
        identity?.time_zone !== '+00:00' ||
        !tls[0]?.Value
      )
        throw new Error('Rehearsal SQL identity/TLS/UTC verification failed.');
    }
    const [acquired]: any = await connections[0].query('SELECT GET_LOCK(?,0) acquired', [lock]);
    if (Number(acquired[0]?.acquired) !== 1)
      throw new Error('Rehearsal already owned by another session.');
    const desired = normalizedDesiredSchema(canonicalSchema);
    const physical = await normalizedPhysicalSchema(
      connections[0] as AuthoritySqlConnection,
      'mysql',
      desired,
    );
    if (
      desired.digest !== REHEARSAL.modelDigest ||
      !compareNormalizedSchemas(desired, physical).congruent
    )
      throw new Error('Rehearsal schema authority mismatch.');
    const manifest = loadAndValidateMigrationManifest();
    if (manifest.manifestDigest !== REHEARSAL.manifestDigest)
      throw new Error('Rehearsal manifest authority mismatch.');
    const history = await queryRows(
      connections[0],
      'SELECT filename,checksum FROM sql_migration_history ORDER BY numeric_version',
    );
    if (
      history.length !== manifest.orderedMigrations.length ||
      !manifest.orderedMigrations.every(
        (e, i) => e.filename === history[i]?.filename && e.checksum === history[i]?.checksum,
      )
    )
      throw new Error('Rehearsal ledger mismatch.');
    const incomplete = await queryRows(
      connections[0],
      "SELECT state FROM sql_migration_attempts WHERE state <> 'succeeded'",
    );
    if (incomplete.length) throw new Error('Rehearsal incomplete attempt evidence.');
    const triggers = await queryRows(
      connections[0],
      'SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()',
    );
    if (triggers.length) throw new Error('Rehearsal triggers are not permitted.');
    // Strong current-target invariant: only canonical reference rows may pre-exist.
    // This prevents fixture cascades touching an unobserved business/customer row.
    for (const table of desired.tables) {
      if (['plans', 'plan_entitlements'].includes(table.name)) continue;
      if (!/^[A-Za-z0-9_]+$/.test(table.name))
        throw new Error('Invalid canonical table identifier.');
      const rows = await queryRows(connections[0], `SELECT 1 FROM \`${table.name}\` LIMIT 1`);
      if (rows.length) throw new Error(`Rehearsal requires empty business tables: ${table.name}.`);
    }
    const evidence = {
      mode,
      modelDigest: desired.digest,
      manifestDigest: manifest.manifestDigest,
      migrationCount: history.length,
      head: history[history.length - 1]?.filename,
      schema: physical,
      identity: await queryRows(
        connections[0],
        'SELECT VERSION() version,DATABASE() selected_database,@@version_comment version_comment,@@session.time_zone time_zone,@@system_time_zone system_time_zone,@@sql_mode sql_mode,@@lower_case_table_names lower_case_table_names,@@character_set_server character_set_server,@@collation_server collation_server,@@transaction_isolation transaction_isolation',
      ),
      checks: await queryRows(
        connections[0],
        "SELECT CONSTRAINT_NAME,ENFORCED FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND CONSTRAINT_TYPE='CHECK' ORDER BY CONSTRAINT_NAME",
      ),
      variables: await queryRows(
        connections[0],
        "SHOW VARIABLES WHERE Variable_name IN ('sql_generate_invisible_primary_key','sql_require_primary_key','innodb_default_row_format','innodb_page_size','max_allowed_packet','foreign_key_checks','check_constraint_checks','explicit_defaults_for_timestamp','character_set_connection','collation_connection','time_zone','system_time_zone')",
      ),
      plans: await queryRows(connections[0], 'SELECT * FROM plans ORDER BY id'),
      entitlements: await queryRows(connections[0], 'SELECT * FROM plan_entitlements ORDER BY id'),
    };
    initialized = true;
    return {
      evidence,
      run: async (index, probe, slots = []) => {
        if (closed || (index !== 0 && index !== 1) || ++statements > 256)
          throw new Error('Rehearsal closed or probe budget exceeded.');
        checkApproval();
        const statement = compileRehearsalProbe(probe, slots, nonce);
        const mutates = /^(INSERT|UPDATE|DELETE)\b/.test(statement.sql);
        if (mode === 'preflight' && !/^(SELECT|WITH)\b/.test(statement.sql))
          throw new Error('Read-only rehearsal preflight refuses non-read probes.');
        // Mark before dispatch: a failed/ambiguous write still requires bounded cleanup.
        if (mutates) writeAttempted = true;
        return connections[index].query(statement.sql, statement.values);
      },
      end: async () => {
        if (closed) return;
        closed = true;
        try {
          if (!writeAttempted) return;
          for (const c of connections) await c.query('ROLLBACK');
          checkApproval();
          await connections[0].query('START TRANSACTION');
          for (const statement of rehearsalCleanup(nonce))
            await connections[0].query(statement.sql, statement.values);
          await connections[0].query('COMMIT');
        } finally {
          await Promise.all(connections.map(c => c.end()));
        }
      },
    };
  } finally {
    if (!initialized) await Promise.all(connections.map(c => c.end()));
  }
}

function vm3Ca(binding: NonNullable<ResolvedDatabaseContext['vm3']>) {
  const ca = readFileSync('/run/secrets/mysql_ca', 'utf8');
  if (createHash('sha256').update(ca).digest('hex') !== binding.ca) throw new Error('VM3 CA mismatch.');
  return ca;
}

function connectionConfig(url: string, context: ResolvedDatabaseContext) {
  const config = buildMysqlConnectionSecurityConfig(url, context.runtimeMode);
  if (!context.vm3) return config;
  return { ...config, ssl: { ...config.ssl, ca: vm3Ca(context.vm3), verifyIdentity: true, rejectUnauthorized: true } };
}

export async function verifyVm3Session(
  connection: Pick<AuthoritySqlConnection, 'execute'>,
  binding: NonNullable<ResolvedDatabaseContext['vm3']>,
) {
  const [rows]: any = await connection.execute(
    'SELECT @@server_uuid AS uuid, CURRENT_USER() AS account_name, VERSION() AS version_string, ' +
    '@@require_secure_transport AS secure_transport, @@lower_case_table_names AS casing, ' +
    '@@session.time_zone AS session_zone, @@partial_revokes AS partial_revokes, CURRENT_ROLE() AS active_roles',
  );
  const row = rows[0];
  if (row?.uuid !== binding.uuid || row.account_name !== binding.account ||
      !/^8\.4\.13(?:\.1)?$/.test(row.version_string) || Number(row.secure_transport) !== 1 ||
      Number(row.casing) !== 0 || row.session_zone !== '+00:00' || Number(row.partial_revokes) !== 0 ||
      row.active_roles !== 'NONE') throw new Error('VM3 server, account or session mismatch.');
  if (binding.account !== 'root@localhost') {
    const [tls]: any = await connection.execute("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    if (!tls[0]?.Value) throw new Error('VM3 TLS session required.');
  }
}

// Verify each physical connection before mysql2 hands it to its first borrower.
// An asynchronous 'connection' event alone cannot block a queued application query.
function guardVm3Pool(pool: mysql.Pool, binding: NonNullable<ResolvedDatabaseContext['vm3']>) {
  const verified = new WeakSet<object>();
  const lease = pool.pool.getConnection.bind(pool.pool);
  pool.pool.getConnection = callback => lease((error, connection) => {
    if (error || verified.has(connection)) return callback(error, connection);
    void verifyVm3Session(connection.promise(), binding).then(() => {
      verified.add(connection);
      callback(null, connection);
    }, () => {
      connection.destroy();
      callback(new Error('VM3 pool identity refused.'), connection);
    });
  });
}

async function openVm3Socket(authority: ResolvedDatabaseAuthority, password: string) {
  const binding = authority.context.vm3!;
  vm3Ca(binding);
  const [scheme, blob] = readFileSync('/run/vm3/ssh_host_ed25519_key.pub', 'utf8').split(' ');
  if (scheme !== 'ssh-ed25519' || !blob ||
      'SHA256:' + createHash('sha256').update(Buffer.from(blob, 'base64')).digest('base64').replace(/=+$/, '') !== VM3_HOST_KEY) throw new Error('VM3 host mismatch.');
  const socket = await mysql.createConnection({
    socketPath: '/var/run/mysqld/mysqld.sock', user: 'root', password, multipleStatements: false,
    timezone: 'Z', connectTimeout: 10000,
  });
  try {
    await configureUtcSession(socket);
    await verifyVm3Session(socket, binding);
    return socket;
  } catch {
    await socket.end();
    throw new Error('VM3 socket identity refused.');
  }
}

export async function provisionVm3(
  authority: ResolvedDatabaseAuthority, decision: AuthorizedDatabaseOperation,
) {
  assertAuthorizedDatabaseOperation(authority, decision, [
    'vm3-bootstrap', 'vm3-serving-grants', 'vm3-reference-grants',
  ]);
  const { buildMigrationPlan, queryMigrationRows, readDatabaseMigrationState } = await import('../../migrations/runSqlMigrations');
  const { vm3Account, verifyVm3Grants, vm3GrantPlan, vm3Secret } = await import('./vm3Provisioning');
  const { reviewedAccountSources, EXPECTED_MODEL_DIGEST } = await import('./localWorktreeAccountPlan');
  type Role = keyof typeof VM3_USERS;
  const database = 'listify_property_sa';
  const { context } = authority;
  const plan = vm3GrantPlan(context);
  if (decision.vm3Plan !== plan.digest) throw new Error('VM3 reviewed grant plan mismatch.');
  const referenceGrants = context.operation === 'vm3-reference-grants';
  const secrets = referenceGrants
    ? new Map<Role, string>()
    : new Map((Object.keys(VM3_USERS) as Role[]).map(role => [role, vm3Secret(role)]));
  const rootSecret = vm3Secret('mysql-root');
  if (!referenceGrants && new Set([...secrets.values(), rootSecret]).size !== secrets.size + 1) {
    throw new Error('VM3 secrets must be distinct.');
  }
  const connection: AuthoritySqlConnection = await openVm3Socket(authority, rootSecret);
  let stage = 'preflight';
  try {
    const rows = (sql: string, values?: string[]) => queryMigrationRows(connection, sql, values);
    const { manifest: { manifest } } = reviewedAccountSources(context.repository.root);
    const lock = await rows('SELECT GET_LOCK(?, 0) AS acquired', [manifest.document.lockName]);
    if (lock[0]?.acquired !== 1) throw new Error();
    if (referenceGrants) {
      const migrationAccount = await rows(
        'SELECT User, Host FROM mysql.user WHERE User = ? AND Host = ?',
        [VM3_USERS.migration, '%'],
      );
      const unsafeAccounts = await rows(
        "SELECT User, Host FROM mysql.user WHERE User = '' OR (User = 'root' AND Host <> 'localhost')",
      );
      if (migrationAccount.length !== 1 || unsafeAccounts.length) throw new Error();
    } else {
      const names = (Object.keys(VM3_USERS) as Role[]).filter(role =>
        plan.createDatabase || role === 'runtime' || role === 'worker').map(role => VM3_USERS[role]);
      if ((await rows(`SELECT User FROM mysql.user WHERE User IN (${names.map(() => '?').join(',')}) OR User = '' OR (User = 'root' AND Host <> 'localhost')`, names)).length) throw new Error();
    }
    if (plan.createDatabase) {
      if ((await rows('SELECT SCHEMA_NAME FROM information_schema.schemata WHERE SCHEMA_NAME = ?', [database])).length) throw new Error();
      stage = 'fresh database';
      await connection.query(plan.createDatabase);
    } else {
      stage = 'completed ledger and schema';
      await connection.query('USE `listify_property_sa`');
      const state = await readDatabaseMigrationState(connection, manifest);
      const review = buildMigrationPlan({
        manifest, ...state, targetFingerprintHash: context.targetFingerprintHash,
        vm3Binding: context.vm3!.digest, acceptedOldHead: plan.head, expectedNewHead: plan.head,
      });
      if (!state.historyTablePresent || !state.attemptTablePresent || state.applied.length !== plan.count ||
          review.pending.length || state.incompleteAttempts.length) throw new Error();
      const desired = normalizedDesiredSchema(canonicalSchema);
      const actual = await normalizedPhysicalSchema(connection, 'mysql', desired);
      if (desired.digest !== EXPECTED_MODEL_DIGEST || !compareNormalizedSchemas(desired, actual).congruent ||
          !summarizeCheckConstraintEnforcement(actual).allEnforced) throw new Error();
    }
    for (const item of plan.accounts) {
      stage = item.role;
      if (referenceGrants) {
        stage = 'existing migration grant inventory';
        const before = await rows('SHOW GRANTS FOR ' + vm3Account('migration'));
        verifyVm3Grants('migration', before.map(row => String(Object.values(row)[0])), item.existingGrants ?? []);
      } else if (item.create) {
        await connection.query(item.create, [secrets.get(item.role)]);
      }
      stage = item.role;
      for (const sql of item.grants) await connection.query(sql);
      const observed = await rows('SHOW GRANTS FOR ' + vm3Account(item.role));
      verifyVm3Grants(
        item.role,
        observed.map(row => String(Object.values(row)[0])),
        item.expectedGrants ?? item.grants,
      );
    }
    return { operation: context.operation, digest: plan.digest, verified: plan.accounts.map(a => a.role) };
  } catch {
    // MySQL errors may echo a CREATE USER statement. DDL implicitly commits.
    throw new Error(`VM3 provisioning stopped at ${stage}. Inspect partial state before any retry.`);
  } finally {
    await connection.end();
  }
}
