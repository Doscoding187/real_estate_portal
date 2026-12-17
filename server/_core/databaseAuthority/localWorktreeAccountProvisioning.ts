import { join } from 'node:path';
import * as canonicalSchema from '../../../drizzle/schema';
import { loadAndValidateMigrationManifest } from '../../migrations/migrationManifest';
import type { AuthorizedDatabaseOperation } from './authorization';
import { assertAuthorizedDatabaseOperation } from './authorization';
import type { AuthoritySqlConnection } from './connectionAuthority';
import {
  activateLocalWorktreeCredentialVersion,
  deriveLocalWorktreeAccountName,
  inspectActiveLocalWorktreeCredentialPlanBinding,
  inspectLocalCredentialAccountReferences,
  listLocalWorktreeCredentialMetadata,
  localWorktreeCredentialDirectoryExists,
  prepareLocalWorktreeCredentialDirectory,
  readActiveLocalWorktreeCredentialUrl,
  readActiveLocalWorktreeCredentialUrlForPlanReconciliation,
  reconcileActiveLocalWorktreeCredentialPlanBinding,
  storeProvisionedLocalWorktreeCredential,
  LOCAL_WORKTREE_CREDENTIAL_ROLES,
  type LocalWorktreeCredentialBinding,
  type LocalWorktreeCredentialRole,
} from './localWorktreeCredentialStore';
import {
  canonicalGrantStatement,
  grantStatementsDigest,
  type LocalWorktreeAccountPlan,
} from './localWorktreeAccountPlan';
import type { GitWorktreeIdentity, ResolvedDatabaseAuthority } from './types';
import { readWorktreeDatabaseProfile } from './worktreeProfile';
import {
  compareNormalizedSchemas,
  normalizedDesiredSchema,
  normalizedPhysicalSchema,
} from './schemaCongruency';

const EXPECTED_MANIFEST_DIGEST = '03c432f7262df96da3b3fe52d86fc12d6a676d6733ae48da9d0b14404813bf16';
const EXPECTED_MIGRATION_HEAD = '0222_create_agency_specialisations.sql';
const EXPECTED_MIGRATION_COUNT = 223;
const SHA256 = /^[a-f0-9]{64}$/;
const ROLE_ORDER: readonly LocalWorktreeCredentialRole[] = ['migration', 'read-only'];

export type LocalWorktreeAccountProvisioningPhase = 'pre-migration' | 'post-migration';

export type LocalProvisionedRoleEvidence = {
  currentUser: string;
  selectedDatabase: string;
  grants: readonly string[];
};

export type LocalWorktreeAccountProvisioningResult = {
  phase: LocalWorktreeAccountProvisioningPhase;
  targetFingerprintHash: string;
  ownershipKey: string;
  planDigest: string;
  createdRoles: readonly LocalWorktreeCredentialRole[];
  grantedRoles: readonly LocalWorktreeCredentialRole[];
  activatedRoles: readonly LocalWorktreeCredentialRole[];
  physicalMigrationHead: string | null;
  expectedNextOperation: string;
  executionAuthority: 'database-identity-provision';
};

export class LocalWorktreeAccountProvisioningError extends Error {
  readonly code = 'LOCAL_WORKTREE_ACCOUNT_PROVISIONING_HALTED';

  constructor(phase: LocalWorktreeAccountProvisioningPhase, stage: string) {
    super(
      `Local account provisioning halted during ${phase} at ${stage}. Partial account, grant, or private credential state may exist; inspect with the read-only identity inventory before any retry.`,
    );
    this.name = 'LocalWorktreeAccountProvisioningError';
  }
}

export type LocalWorktreeAccountProvisioningInput = {
  authority: ResolvedDatabaseAuthority;
  decision: AuthorizedDatabaseOperation;
  connection: AuthoritySqlConnection;
  identity: GitWorktreeIdentity;
  binding: LocalWorktreeCredentialBinding;
  plan: LocalWorktreeAccountPlan;
  approvedPlanDigest: string;
  phase: LocalWorktreeAccountProvisioningPhase;
  root?: string;
  profileRoot?: string;
  credentialRoot?: string;
  verifyRole: (input: {
    accountName: string;
    password: string;
    role: LocalWorktreeCredentialRole;
  }) => Promise<LocalProvisionedRoleEvidence>;
  verifyMigrationReadiness?: (input: {
    connection: AuthoritySqlConnection;
    binding: LocalWorktreeCredentialBinding;
    plan: LocalWorktreeAccountPlan;
    root?: string;
  }) => Promise<string>;
};

export type LocalWorktreeProvisioningBaseInput = Omit<
  LocalWorktreeAccountProvisioningInput,
  'phase'
>;

export type LocalWorktreeCredentialPlanReconciliationRole = {
  role: LocalWorktreeCredentialRole;
  credentialVersion: number;
  accountName: string;
  accountHost: '127.0.0.1';
  previousPlanDigest: string;
  currentPlanDigest: string;
  grantPlanDigest: string;
  changed: boolean;
  recovered: boolean;
};

export type LocalWorktreePlanReconciliationResult = {
  targetFingerprintHash: string;
  ownershipKey: string;
  planDigest: string;
  manifestDigest: string;
  physicalMigrationHead: string;
  roles: readonly LocalWorktreeCredentialPlanReconciliationRole[];
  reconciledRoles: readonly LocalWorktreeCredentialRole[];
  alreadyCurrentRoles: readonly LocalWorktreeCredentialRole[];
  executionAuthority: 'database-identity-provision';
};

function rowsFromResult(result: unknown): Array<Record<string, unknown>> {
  const value: any = result;
  if (Array.isArray(value?.[0])) return value[0];
  if (Array.isArray(value?.rows)) return value.rows;
  if (Array.isArray(value)) return value;
  return [];
}

function rowValue(row: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (row[key] !== undefined) return row[key];
    const match = Object.keys(row).find(existing => existing.toLowerCase() === key.toLowerCase());
    if (match) return row[match];
  }
  return undefined;
}

function assertExactAuthorityBinding(input: LocalWorktreeProvisioningBaseInput): void {
  const { authority, decision, identity, binding, plan, approvedPlanDigest } = input;
  assertAuthorizedDatabaseOperation(authority, decision, ['database-identity-provision']);
  const context = authority.context;
  if (
    context.operation !== 'database-identity-provision' ||
    context.targetClass !== 'disposable-worktree' ||
    context.credentialClass !== 'lifecycle-admin' ||
    !context.local || context.host !== '127.0.0.1' || context.port !== '3307' ||
    !context.worktree.registered || !context.worktree.ownershipMatches ||
    !identity.registered || identity.worktreePath !== context.worktree.path ||
    identity.ownershipKey !== context.worktree.ownershipKey ||
    identity.expectedWorktreeDatabase !== context.worktree.expectedDatabase ||
    identity.gitCommonDirectoryFingerprint !== context.repository.gitCommonDirectoryFingerprint ||
    binding.ownershipKey !== identity.ownershipKey ||
    binding.worktreePath !== identity.worktreePath ||
    binding.gitCommonDirectoryFingerprint !== identity.gitCommonDirectoryFingerprint ||
    binding.databaseName !== identity.expectedWorktreeDatabase ||
    binding.databaseName !== context.databaseName ||
    binding.host !== context.host || binding.port !== context.port ||
    binding.targetFingerprint !== context.targetFingerprint ||
    binding.targetFingerprintHash !== context.targetFingerprintHash ||
    plan.target.ownershipKey !== binding.ownershipKey ||
    plan.target.worktreePath !== binding.worktreePath ||
    plan.target.gitCommonDirectoryFingerprint !== binding.gitCommonDirectoryFingerprint ||
    plan.target.databaseName !== binding.databaseName ||
    plan.target.host !== binding.host || plan.target.port !== binding.port ||
    plan.target.targetFingerprint !== binding.targetFingerprint ||
    plan.target.targetFingerprintHash !== binding.targetFingerprintHash ||
    plan.executionAuthority !== 'none' ||
    !SHA256.test(approvedPlanDigest) || plan.planDigest !== approvedPlanDigest ||
    plan.manifest.digest !== EXPECTED_MANIFEST_DIGEST ||
    plan.manifest.migrationCount !== EXPECTED_MIGRATION_COUNT ||
    plan.manifest.expectedHead !== EXPECTED_MIGRATION_HEAD ||
    !/^listify_wt_[a-z0-9_]+_[a-f0-9]{12}$/.test(binding.databaseName)
  ) {
    throw new Error('Local account provisioning refused: exact registered worktree, database target, or reviewed plan binding differs.');
  }

  const profile = readWorktreeDatabaseProfile(identity, input.profileRoot);
  if (
    !profile || profile.databaseName !== binding.databaseName ||
    profile.ownershipKey !== binding.ownershipKey ||
    profile.worktreePath !== binding.worktreePath ||
    profile.gitCommonDirectoryFingerprint !== binding.gitCommonDirectoryFingerprint
  ) {
    throw new Error('Local account provisioning refused: matching Database Authority ownership profile is unavailable.');
  }
}

function expectedGrantDigest(plan: LocalWorktreeAccountPlan, role: LocalWorktreeCredentialRole): string {
  return role === 'runtime'
    ? plan.runtime.grantDigest
    : role === 'migration'
      ? plan.migration.grantDigest
      : plan.readOnly.grantDigest;
}

function expectedGrantStatements(plan: LocalWorktreeAccountPlan, role: LocalWorktreeCredentialRole): readonly string[] {
  return role === 'runtime'
    ? plan.runtime.statements
    : role === 'migration'
      ? plan.migration.statements
      : plan.readOnly.statements;
}

function exactAccountGrantDigest(
  grants: readonly string[],
  plan: LocalWorktreeAccountPlan,
  role: LocalWorktreeCredentialRole,
): string {
  const actual = grants.map(canonicalGrantStatement).sort();
  const expected = [
    'GRANT USAGE ON *.*',
    ...expectedGrantStatements(plan, role),
  ].map(canonicalGrantStatement).sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Local account provisioning refused: the exact ${role} grant set differs from its reviewed plan.`);
  }
  return grantStatementsDigest(grants.filter(grant => canonicalGrantStatement(grant) !== 'GRANT USAGE ON *.*'));
}

async function assertTargetSchemaExists(
  connection: AuthoritySqlConnection,
  databaseName: string,
): Promise<void> {
  const rows = rowsFromResult(await connection.execute(
    'SELECT SCHEMA_NAME AS schema_name FROM information_schema.schemata WHERE SCHEMA_NAME = ?',
    [databaseName],
  ));
  if (!rows.some(row => String(rowValue(row, 'schema_name')) === databaseName)) {
    throw new Error('Local account provisioning refused: exact owned target schema is absent.');
  }
}

async function selectAndVerifyTarget(
  connection: AuthoritySqlConnection,
  binding: LocalWorktreeCredentialBinding,
): Promise<void> {
  if (!/^listify_wt_[a-z0-9_]+_[a-f0-9]{12}$/.test(binding.databaseName)) {
    throw new Error('Local account provisioning refused: target identifier is outside the worktree database namespace.');
  }
  // USE is not supported by the prepared-statement protocol (ER_UNSUPPORTED_PS); use the text protocol.
  await connection.query(`USE \`${binding.databaseName}\``);
  const rows = rowsFromResult(await connection.execute('SELECT DATABASE() AS selected_database'));
  if (String(rowValue(rows[0] ?? {}, 'selected_database')) !== binding.databaseName) {
    throw new Error('Local account provisioning refused: lifecycle connection selected a different database.');
  }
}

async function assertGeneratedPasswordSupport(connection: AuthoritySqlConnection): Promise<void> {
  const rows = rowsFromResult(await connection.query('SELECT VERSION() AS version'));
  const version = String(rowValue(rows[0] ?? {}, 'version') ?? '').trim();
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match || /mariadb|tidb/i.test(version)) {
    throw new Error('Local account provisioning refused: the connected server is not a supported MySQL version.');
  }
  const [major, minor, patch] = match.slice(1).map(Number);
  const supportsRandomPasswords =
    major > 8 || (major === 8 && (minor > 0 || (minor === 0 && patch >= 18)));
  if (!supportsRandomPasswords) {
    throw new Error('Local account provisioning refused: MySQL 8.0.18 or newer is required for server-generated credentials.');
  }
}

async function assertFreshEmptyTarget(
  connection: AuthoritySqlConnection,
  binding: LocalWorktreeCredentialBinding,
): Promise<void> {
  const objects = await connection.execute(
    'SELECT TABLE_NAME AS object_name FROM information_schema.tables WHERE table_schema = ? ' +
    'UNION ALL SELECT ROUTINE_NAME AS object_name FROM information_schema.routines WHERE routine_schema = ? ' +
    'UNION ALL SELECT TRIGGER_NAME AS object_name FROM information_schema.triggers WHERE trigger_schema = ? ' +
    'UNION ALL SELECT EVENT_NAME AS object_name FROM information_schema.events WHERE event_schema = ?',
    [binding.databaseName, binding.databaseName, binding.databaseName, binding.databaseName],
  );
  if (rowsFromResult(objects).length > 0) {
    throw new Error('Local account provisioning refused: target is not an empty fresh schema; inspect physical state first.');
  }
}

async function assertNoAccountCollision(
  connection: AuthoritySqlConnection,
  plan: LocalWorktreeAccountPlan,
  roles: readonly LocalWorktreeCredentialRole[],
): Promise<void> {
  const names = roles.map(role => plan.accounts[role]);
  if (names.some(name => !/^[a-z0-9_]{1,32}$/.test(name))) {
    throw new Error('Local account provisioning refused: planned account name is invalid.');
  }
  const placeholders = names.map(() => '?').join(', ');
  const accounts = rowsFromResult(await connection.execute(
    `SELECT User AS account_name, Host AS account_host FROM mysql.user WHERE User IN (${placeholders}) ORDER BY User, Host`,
    names,
  ));
  const grantRows = rowsFromResult(await connection.execute(
    `SELECT User AS account_name, Host AS account_host FROM mysql.db WHERE User IN (${placeholders}) ` +
    `UNION ALL SELECT User AS account_name, Host AS account_host FROM mysql.tables_priv WHERE User IN (${placeholders}) ` +
    `UNION ALL SELECT User AS account_name, Host AS account_host FROM mysql.columns_priv WHERE User IN (${placeholders}) ` +
    `UNION ALL SELECT User AS account_name, Host AS account_host FROM mysql.procs_priv WHERE User IN (${placeholders})`,
    [...names, ...names, ...names, ...names],
  ));
  const globalRows = rowsFromResult(await connection.execute(
    `SELECT USER AS account_name, HOST AS account_host FROM mysql.global_grants WHERE USER IN (${placeholders})`,
    names,
  ));
  const proxyRows = rowsFromResult(await connection.execute(
    `SELECT User AS account_name, Host AS account_host FROM mysql.proxies_priv WHERE User IN (${placeholders}) OR Proxied_user IN (${placeholders})`,
    [...names, ...names],
  ));
  const roleRows = rowsFromResult(await connection.execute(
    `SELECT FROM_USER AS role_name, FROM_HOST AS role_host, TO_USER AS member_name, TO_HOST AS member_host ` +
    `FROM mysql.role_edges WHERE FROM_USER IN (${placeholders}) OR TO_USER IN (${placeholders})`,
    [...names, ...names],
  ));
  const liveRows = rowsFromResult(await connection.execute(
    `SELECT USER AS account_name FROM information_schema.PROCESSLIST WHERE USER IN (${placeholders})`,
    names,
  ));
  if (accounts.length || grantRows.length || globalRows.length || proxyRows.length || roleRows.length || liveRows.length) {
    throw new Error('Local account provisioning refused: a planned identity or related grant already exists; inspect inventory before any action.');
  }
}

function assertNoSecretReferences(
  plan: LocalWorktreeAccountPlan,
  roles: readonly LocalWorktreeCredentialRole[],
  credentialRoot?: string,
): void {
  for (const role of roles) {
    const references = inspectLocalCredentialAccountReferences(plan.accounts[role], credentialRoot);
    if (!references.complete || references.references.length > 0) {
      throw new Error('Local account provisioning refused: a planned account has an existing or uncertain private credential reference.');
    }
  }
}

function parseGeneratedPassword(result: unknown, expectedAccount: string): string {
  const rows = rowsFromResult(result);
  const row = rows.find(candidate =>
    String(rowValue(candidate, 'user')) === expectedAccount &&
    String(rowValue(candidate, 'host')) === '127.0.0.1',
  );
  const password = rowValue(row ?? {}, 'generated password', 'generated_password');
  if (typeof password !== 'string' || password.length < 16) {
    throw new Error('Local account provisioning refused: MySQL did not return the expected generated-password row.');
  }
  return password;
}

async function createRoleAndStorePassword(input: {
  connection: AuthoritySqlConnection;
  binding: LocalWorktreeCredentialBinding;
  plan: LocalWorktreeAccountPlan;
  role: LocalWorktreeCredentialRole;
  credentialRoot?: string;
}): Promise<{ accountName: string; password: string }> {
  const accountName = input.plan.accounts[input.role];
  const result = await input.connection.query(
    `CREATE USER '${accountName}'@'127.0.0.1' IDENTIFIED BY RANDOM PASSWORD`,
  );
  const password = parseGeneratedPassword(result, accountName);
  storeProvisionedLocalWorktreeCredential(
    input.binding,
    input.role,
    1,
    password,
    input.credentialRoot,
    {
      rolePlanDigest: input.plan.planDigest,
      grantPlanDigest: expectedGrantDigest(input.plan, input.role),
    },
  );
  return { accountName, password };
}

async function applyGrants(
  connection: AuthoritySqlConnection,
  statements: readonly string[],
): Promise<void> {
  for (const statement of statements) await connection.execute(statement);
}

async function verifyAndActivateRole(input: {
  binding: LocalWorktreeCredentialBinding;
  plan: LocalWorktreeAccountPlan;
  role: LocalWorktreeCredentialRole;
  password: string;
  verifyRole: LocalWorktreeAccountProvisioningInput['verifyRole'];
  credentialRoot?: string;
}): Promise<void> {
  const accountName = input.plan.accounts[input.role];
  const evidence = await input.verifyRole({ accountName, password: input.password, role: input.role });
  const observedGrantDigest = exactAccountGrantDigest(evidence.grants, input.plan, input.role);
  activateLocalWorktreeCredentialVersion(input.binding, input.role, 1, {
    currentUser: evidence.currentUser,
    selectedDatabase: evidence.selectedDatabase,
    grantPlanDigest: expectedGrantDigest(input.plan, input.role),
    observedGrantDigest,
    rolePlanDigest: input.plan.planDigest,
  }, input.credentialRoot);
}

function readCredentialPassword(
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  credentialRoot?: string,
): string {
  let url: URL;
  try {
    url = new URL(readActiveLocalWorktreeCredentialUrl(binding, role, credentialRoot));
  } catch {
    throw new Error(`Local account provisioning refused: active ${role} credential is unavailable or invalid.`);
  }
  const password = decodeURIComponent(url.password);
  if (!password || decodeURIComponent(url.username) !== deriveLocalWorktreeAccountName(binding, role)) {
    throw new Error(`Local account provisioning refused: active ${role} credential does not match the planned account.`);
  }
  return password;
}

function readCredentialPasswordForReconciliation(
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  credentialRoot?: string,
): string {
  let url: URL;
  try {
    url = new URL(readActiveLocalWorktreeCredentialUrlForPlanReconciliation(binding, role, credentialRoot));
  } catch {
    throw new Error(`Local account provisioning refused: active ${role} credential is unavailable for reconciliation.`);
  }
  const password = decodeURIComponent(url.password);
  if (!password || decodeURIComponent(url.username) !== deriveLocalWorktreeAccountName(binding, role)) {
    throw new Error(`Local account provisioning refused: active ${role} credential does not match the planned account.`);
  }
  return password;
}

async function verifyExistingInitialRoles(input: LocalWorktreeAccountProvisioningInput): Promise<void> {
  const metadata = listLocalWorktreeCredentialMetadata(input.binding, input.credentialRoot);
  for (const role of ROLE_ORDER) {
    const credential = metadata.find(item => item.role === role && item.active && item.credentialVersion === 1);
    if (
      !credential || credential.accountName !== input.plan.accounts[role] ||
      credential.rolePlanDigest !== input.plan.planDigest ||
      credential.grantPlanDigest !== expectedGrantDigest(input.plan, role)
    ) {
      throw new Error(`Local account provisioning refused: active verified ${role} credential is missing.`);
    }
    const password = readCredentialPassword(input.binding, role, input.credentialRoot);
    const evidence = await input.verifyRole({ accountName: credential.accountName, password, role });
    exactAccountGrantDigest(evidence.grants, input.plan, role);
    if (
      evidence.currentUser !== `${credential.accountName}@127.0.0.1` ||
      evidence.selectedDatabase !== input.binding.databaseName
    ) throw new Error(`Local account provisioning refused: existing ${role} login is bound to a different account or database.`);
  }
}

async function resolveMigrationHead(
  connection: AuthoritySqlConnection,
  input: LocalWorktreeProvisioningBaseInput,
): Promise<string> {
  if (input.verifyMigrationReadiness) {
    return input.verifyMigrationReadiness({
      connection,
      binding: input.binding,
      plan: input.plan,
      root: input.root,
    });
  }
  return verifyFullMigrationHead(connection, input);
}

function assertZeroCount(rows: Array<Record<string, unknown>>, label: string): void {
  if (rows.length !== 1) {
    throw new Error(`Local account provisioning refused: ${label} evidence is incomplete.`);
  }
  const count = Number(rowValue(rows[0], 'relation_count'));
  if (!Number.isSafeInteger(count) || count !== 0) {
    throw new Error(`Local account provisioning refused: ${label} is present and requires separate review.`);
  }
}

async function assertActiveCredentialAccountRestrictions(
  connection: AuthoritySqlConnection,
  accountName: string,
): Promise<void> {
  const rows = rowsFromResult(await connection.execute(
    "SELECT plugin AS authentication_plugin, account_locked, password_expired " +
      "FROM mysql.user WHERE User = ? AND Host = '127.0.0.1'",
    [accountName],
  ));
  if (
    rows.length !== 1 ||
    String(rowValue(rows[0], 'authentication_plugin') ?? '') !== 'caching_sha2_password' ||
    String(rowValue(rows[0], 'account_locked') ?? '') !== 'N' ||
    String(rowValue(rows[0], 'password_expired') ?? '') !== 'N'
  ) {
    throw new Error('Local account provisioning refused: active role authentication or account restriction differs from the approved model.');
  }
  const proxyRows = rowsFromResult(await connection.execute(
    "SELECT COUNT(*) AS relation_count FROM mysql.proxies_priv " +
      "WHERE (User = ? AND Host = '127.0.0.1') OR (Proxied_user = ? AND Proxied_host = '127.0.0.1')",
    [accountName, accountName],
  ));
  assertZeroCount(proxyRows, 'a proxy identity relationship');
  const roleRows = rowsFromResult(await connection.execute(
    'SELECT COUNT(*) AS relation_count FROM mysql.role_edges ' +
      "WHERE (FROM_USER = ? AND FROM_HOST = '127.0.0.1') OR (TO_USER = ? AND TO_HOST = '127.0.0.1')",
    [accountName, accountName],
  ));
  assertZeroCount(roleRows, 'a role membership');
  const defaultRoleRows = rowsFromResult(await connection.execute(
    'SELECT COUNT(*) AS relation_count FROM mysql.default_roles ' +
      "WHERE (USER = ? AND HOST = '127.0.0.1') OR (DEFAULT_ROLE_USER = ? AND DEFAULT_ROLE_HOST = '127.0.0.1')",
    [accountName, accountName],
  ));
  assertZeroCount(defaultRoleRows, 'a default role assignment');
  const globalGrantRows = rowsFromResult(await connection.execute(
    'SELECT COUNT(*) AS relation_count FROM mysql.global_grants WHERE USER = ? AND HOST = ?',
    [accountName, '127.0.0.1'],
  ));
  assertZeroCount(globalGrantRows, 'a global privilege grant');
}

async function verifyFullMigrationHead(
  connection: AuthoritySqlConnection,
  input: Pick<LocalWorktreeAccountProvisioningInput, 'binding' | 'plan' | 'root'>,
): Promise<string> {
  const manifest = loadAndValidateMigrationManifest({
    migrationsDirectory: join(input.root ?? process.cwd(), 'server/migrations'),
  });
  if (
    manifest.manifestDigest !== input.plan.manifest.digest ||
    manifest.manifestDigest !== EXPECTED_MANIFEST_DIGEST ||
    manifest.orderedMigrations.length !== EXPECTED_MIGRATION_COUNT ||
    manifest.document.expectedHead !== EXPECTED_MIGRATION_HEAD
  ) throw new Error('Local account provisioning refused: current migration manifest differs from the reviewed role plan.');

  const controls = rowsFromResult(await connection.execute(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = ? AND table_name IN (?, ?)',
    [input.binding.databaseName, manifest.document.historyTable, manifest.document.attemptTable],
  ));
  const names = new Set(controls.map(row => String(rowValue(row, 'table_name'))));
  if (!names.has(manifest.document.historyTable) || !names.has(manifest.document.attemptTable)) {
    throw new Error('Local account provisioning refused: migration ledgers are absent; runtime grants require the verified full migration head.');
  }
  const history = rowsFromResult(await connection.execute(
    `SELECT filename, checksum FROM \`${manifest.document.historyTable}\` ORDER BY numeric_version, filename`,
  )).map(row => ({
    filename: String(rowValue(row, 'filename') ?? ''),
    checksum: String(rowValue(row, 'checksum') ?? ''),
  }));
  if (
    history.length !== manifest.orderedMigrations.length ||
    manifest.orderedMigrations.some((migration, index) =>
      migration.filename !== history[index]?.filename || migration.checksum !== history[index]?.checksum,
    )
  ) throw new Error('Local account provisioning refused: physical migration history does not match the complete reviewed manifest.');
  const attempts = rowsFromResult(await connection.execute(
    `SELECT attempt_id FROM \`${manifest.document.attemptTable}\` WHERE state <> 'succeeded'`,
  ));
  if (attempts.length) throw new Error('Local account provisioning refused: incomplete or failed migration attempts remain.');
  const head = history[history.length - 1]?.filename ?? '';
  if (head !== EXPECTED_MIGRATION_HEAD) {
    throw new Error('Local account provisioning refused: physical migration head differs from the reviewed terminal migration.');
  }
  const desired = normalizedDesiredSchema(canonicalSchema);
  const physical = await normalizedPhysicalSchema(connection, 'mysql', desired);
  if (!compareNormalizedSchemas(desired, physical).congruent) {
    throw new Error('Local account provisioning refused: physical schema does not match the canonical application model.');
  }
  return head;
}

/**
 * The two phases intentionally perform database and private credential writes only after
 * the CLI has authorized this exact local target and the caller supplies the current plan
 * digest. Partial MySQL DDL is never rolled back or repaired automatically.
 */
export async function provisionLocalWorktreeAccountRoles(
  input: LocalWorktreeAccountProvisioningInput,
): Promise<LocalWorktreeAccountProvisioningResult> {
  assertExactAuthorityBinding(input);
  await assertTargetSchemaExists(input.connection, input.binding.databaseName);
  await selectAndVerifyTarget(input.connection, input.binding);
  await assertGeneratedPasswordSupport(input.connection);

  if (input.phase === 'pre-migration') {
    await assertFreshEmptyTarget(input.connection, input.binding);
    const allRoles = ['runtime', 'migration', 'read-only'] as const;
    assertNoSecretReferences(input.plan, allRoles, input.credentialRoot);
    await assertNoAccountCollision(input.connection, input.plan, allRoles);
    prepareLocalWorktreeCredentialDirectory(input.binding, input.credentialRoot);
    const createdRoles: LocalWorktreeCredentialRole[] = [];
    const grantedRoles: LocalWorktreeCredentialRole[] = [];
    const activatedRoles: LocalWorktreeCredentialRole[] = [];
    try {
      const credentials = new Map<LocalWorktreeCredentialRole, string>();
      for (const role of ROLE_ORDER) {
        const created = await createRoleAndStorePassword({
          connection: input.connection,
          binding: input.binding,
          plan: input.plan,
          role,
          credentialRoot: input.credentialRoot,
        });
        createdRoles.push(role);
        credentials.set(role, created.password);
      }
      for (const role of ROLE_ORDER) {
        await applyGrants(input.connection, expectedGrantStatements(input.plan, role));
        grantedRoles.push(role);
        await verifyAndActivateRole({
          binding: input.binding,
          plan: input.plan,
          role,
          password: credentials.get(role)!,
          verifyRole: input.verifyRole,
          credentialRoot: input.credentialRoot,
        });
        activatedRoles.push(role);
      }
    } catch (error) {
      if (error instanceof LocalWorktreeAccountProvisioningError) throw error;
      throw new LocalWorktreeAccountProvisioningError('pre-migration',
        createdRoles.length < ROLE_ORDER.length
          ? `account creation or private storage after ${createdRoles.length} roles`
          : grantedRoles.length < ROLE_ORDER.length
            ? `grant verification after ${grantedRoles.length} roles`
            : 'credential activation');
    }
    return Object.freeze({
      phase: input.phase,
      targetFingerprintHash: input.binding.targetFingerprintHash,
      ownershipKey: input.binding.ownershipKey,
      planDigest: input.plan.planDigest,
      createdRoles: Object.freeze(createdRoles),
      grantedRoles: Object.freeze(grantedRoles),
      activatedRoles: Object.freeze(activatedRoles),
      physicalMigrationHead: null,
      expectedNextOperation: `generate a read-only migration plan for ${EXPECTED_MIGRATION_HEAD}`,
      executionAuthority: 'database-identity-provision',
    });
  }

  if (!localWorktreeCredentialDirectoryExists(input.binding, input.credentialRoot)) {
    throw new Error('Local account provisioning refused: initial migration/read-only role credentials are not present.');
  }
  await verifyExistingInitialRoles(input);
  const head = await resolveMigrationHead(input.connection, input);
  assertNoSecretReferences(input.plan, ['runtime'], input.credentialRoot);
  await assertNoAccountCollision(input.connection, input.plan, ['runtime']);

  const runtimeDirectoryMetadata = listLocalWorktreeCredentialMetadata(input.binding, input.credentialRoot);
  if (runtimeDirectoryMetadata.some(item => item.role === 'runtime')) {
    throw new Error('Local account provisioning refused: runtime role state already exists; inspect the read-only identity inventory.');
  }

  const created = await createRoleAndStorePassword({
    connection: input.connection,
    binding: input.binding,
    plan: input.plan,
    role: 'runtime',
    credentialRoot: input.credentialRoot,
  });
  try {
    await applyGrants(input.connection, input.plan.runtime.statements);
    await verifyAndActivateRole({
      binding: input.binding,
      plan: input.plan,
      role: 'runtime',
      password: created.password,
      verifyRole: input.verifyRole,
      credentialRoot: input.credentialRoot,
    });
  } catch {
    throw new LocalWorktreeAccountProvisioningError('post-migration', 'runtime grant verification or credential activation');
  }
  return Object.freeze({
    phase: input.phase,
    targetFingerprintHash: input.binding.targetFingerprintHash,
    ownershipKey: input.binding.ownershipKey,
    planDigest: input.plan.planDigest,
    createdRoles: Object.freeze(['runtime'] as const),
    grantedRoles: Object.freeze(['runtime'] as const),
    activatedRoles: Object.freeze(['runtime'] as const),
    physicalMigrationHead: head,
    expectedNextOperation: 'run read-only Authority status and readiness checks before application startup',
    executionAuthority: 'database-identity-provision',
  });
}

export async function reconcileLocalWorktreeCredentialPlanBindings(
  input: LocalWorktreeProvisioningBaseInput,
): Promise<LocalWorktreePlanReconciliationResult> {
  assertExactAuthorityBinding(input);
  await assertTargetSchemaExists(input.connection, input.binding.databaseName);
  await selectAndVerifyTarget(input.connection, input.binding);
  await assertGeneratedPasswordSupport(input.connection);
  const physicalMigrationHead = await resolveMigrationHead(input.connection, input);
  if (!localWorktreeCredentialDirectoryExists(input.binding, input.credentialRoot)) {
    throw new Error('Local plan binding reconciliation refused: target role credential storage is absent.');
  }

  const activeStates = LOCAL_WORKTREE_CREDENTIAL_ROLES.map(role =>
    inspectActiveLocalWorktreeCredentialPlanBinding(input.binding, role, input.credentialRoot),
  ).filter((state): state is NonNullable<typeof state> => state !== null);
  for (const requiredRole of ROLE_ORDER) {
    if (!activeStates.some(state => state.role === requiredRole)) {
      throw new Error(`Local plan binding reconciliation refused: active ${requiredRole} credential is absent.`);
    }
  }

  const plannedEntries: Array<{
    state: (typeof activeStates)[number];
    previousPlanDigest: string;
    recovered: boolean;
  }> = [];
  const currentRoles: LocalWorktreeCredentialRole[] = [];

  for (const state of activeStates) {
    const role = state.role;
    const expectedRoleGrantDigest = expectedGrantDigest(input.plan, role);
    if (
      state.credentialVersion !== 1 ||
      state.accountName !== input.plan.accounts[role] ||
      state.accountHost !== '127.0.0.1'
    ) {
      throw new Error('Local plan binding reconciliation refused: active account identity or credential version differs from the canonical plan.');
    }
    if (
      state.recordVersion !== 2 ||
      !state.rolePlanDigest ||
      !state.grantPlanDigest ||
      !state.pointerRolePlanDigest ||
      !state.pointerGrantPlanDigest ||
      !SHA256.test(state.rolePlanDigest) ||
      !SHA256.test(state.grantPlanDigest) ||
      !SHA256.test(state.pointerRolePlanDigest) ||
      !SHA256.test(state.pointerGrantPlanDigest)
    ) {
      throw new Error('Local plan binding reconciliation refused: previous plan binding evidence is missing, legacy, incomplete, or malformed.');
    }
    if (
      state.grantPlanDigest !== expectedRoleGrantDigest ||
      state.pointerGrantPlanDigest !== expectedRoleGrantDigest
    ) {
      throw new Error('Local plan binding reconciliation refused: effective grant plan digest differs from the current canonical plan.');
    }
    const password = readCredentialPasswordForReconciliation(input.binding, role, input.credentialRoot);
    const evidence = await input.verifyRole({
      accountName: state.accountName,
      password,
      role,
    });
    if (
      evidence.currentUser !== `${state.accountName}@127.0.0.1` ||
      evidence.selectedDatabase !== input.binding.databaseName
    ) {
      throw new Error('Local plan binding reconciliation refused: active role login is bound to a different account or database.');
    }
    const observedGrantDigest = exactAccountGrantDigest(evidence.grants, input.plan, role);
    if (observedGrantDigest !== expectedRoleGrantDigest) {
      throw new Error('Local plan binding reconciliation refused: live role grants differ from the current canonical plan.');
    }
    await assertActiveCredentialAccountRestrictions(input.connection, state.accountName);

    const recordCurrent = state.rolePlanDigest === input.plan.planDigest;
    const pointerCurrent = state.pointerRolePlanDigest === input.plan.planDigest;
    if (recordCurrent && pointerCurrent) {
      currentRoles.push(role);
      continue;
    }
    if (recordCurrent && !pointerCurrent) {
      plannedEntries.push({
        state,
        previousPlanDigest: state.pointerRolePlanDigest,
        recovered: true,
      });
      continue;
    }
    if (
      !recordCurrent &&
      state.pointerRolePlanDigest === state.rolePlanDigest
    ) {
      plannedEntries.push({
        state,
        previousPlanDigest: state.rolePlanDigest,
        recovered: false,
      });
      continue;
    }
    throw new Error('Local plan binding reconciliation refused: previous and current plan bindings are inconsistent or unrecognised.');
  }

  const roles: LocalWorktreeCredentialPlanReconciliationRole[] = [];
  for (const role of currentRoles) {
    const state = activeStates.find(candidate => candidate.role === role)!;
    roles.push({
      role,
      credentialVersion: state.credentialVersion,
      accountName: state.accountName,
      accountHost: state.accountHost,
      previousPlanDigest: input.plan.planDigest,
      currentPlanDigest: input.plan.planDigest,
      grantPlanDigest: expectedGrantDigest(input.plan, role),
      changed: false,
      recovered: false,
    });
  }
  for (const entry of plannedEntries) {
    const role = entry.state.role;
    const expectedRoleGrantDigest = expectedGrantDigest(input.plan, role);
    const reconciled = reconcileActiveLocalWorktreeCredentialPlanBinding(
      input.binding,
      role,
      {
        currentPlanDigest: input.plan.planDigest,
        grantPlanDigest: expectedRoleGrantDigest,
      },
      input.credentialRoot,
    );
    if (reconciled.previousPlanDigest !== entry.previousPlanDigest || !reconciled.changed) {
      throw new Error('Local plan binding reconciliation refused: credential metadata update did not match verified evidence.');
    }
    roles.push({
      role: reconciled.role,
      credentialVersion: reconciled.credentialVersion,
      accountName: reconciled.accountName,
      accountHost: reconciled.accountHost,
      previousPlanDigest: reconciled.previousPlanDigest,
      currentPlanDigest: reconciled.currentPlanDigest,
      grantPlanDigest: reconciled.grantPlanDigest,
      changed: reconciled.changed,
      recovered: entry.recovered || reconciled.recovered,
    });
  }

  const after = listLocalWorktreeCredentialMetadata(input.binding, input.credentialRoot);
  for (const role of LOCAL_WORKTREE_CREDENTIAL_ROLES) {
    const active = after.find(item => item.role === role && item.active);
    if (!active) continue;
    if (
      active.rolePlanDigest !== input.plan.planDigest ||
      active.grantPlanDigest !== expectedGrantDigest(input.plan, role)
    ) {
      throw new Error('Local plan binding reconciliation refused: post-update credential plan binding verification failed.');
    }
  }

  return Object.freeze({
    targetFingerprintHash: input.binding.targetFingerprintHash,
    ownershipKey: input.binding.ownershipKey,
    planDigest: input.plan.planDigest,
    manifestDigest: input.plan.manifest.digest,
    physicalMigrationHead,
    roles: Object.freeze(roles.sort((left, right) => left.role.localeCompare(right.role))),
    reconciledRoles: Object.freeze(plannedEntries.map(entry => entry.state.role)),
    alreadyCurrentRoles: Object.freeze(currentRoles),
    executionAuthority: 'database-identity-provision' as const,
  });
}

export type LocalWorktreeLegalGrantAlignResult = {
  targetFingerprintHash: string;
  ownershipKey: string;
  planDigest: string;
  appliedStatements: number;
  executionAuthority: 'database-identity-provision';
};

const LEGAL_GRANT_TABLES = ['legal_releases', 'legal_active_release', 'user_legal_acceptances'] as const;

/**
 * Align an already-provisioned worktree's migration role with the current
 * reviewed plan for the legal-release installer tables only. Applies the
 * exact plan statements for those tables through the lifecycle-admin
 * connection, then re-verifies the migration role's complete grant set
 * against the current plan. No other role or table is touched.
 */
export async function alignLocalWorktreeMigrationLegalGrants(
  input: LocalWorktreeAccountProvisioningInput,
): Promise<LocalWorktreeLegalGrantAlignResult> {
  assertExactAuthorityBinding(input);
  await assertTargetSchemaExists(input.connection, input.binding.databaseName);
  await selectAndVerifyTarget(input.connection, input.binding);

  const metadata = listLocalWorktreeCredentialMetadata(input.binding, input.credentialRoot);
  const credential = metadata.find(
    item => item.role === 'migration' && item.active && item.credentialVersion === 1,
  );
  if (!credential || credential.accountName !== input.plan.accounts.migration) {
    throw new Error('Local legal grant alignment refused: active verified migration credential is missing.');
  }

  const statements = expectedGrantStatements(input.plan, 'migration').filter(statement =>
    LEGAL_GRANT_TABLES.some(table => statement.includes(`.\`${table}\``)),
  );
  if (statements.length === 0) {
    throw new Error('Local legal grant alignment refused: reviewed plan carries no legal-table migration grants.');
  }
  await applyGrants(input.connection, statements);

  const password = readCredentialPassword(input.binding, 'migration', input.credentialRoot);
  const evidence = await input.verifyRole({
    accountName: credential.accountName,
    password,
    role: 'migration',
  });
  exactAccountGrantDigest(evidence.grants, input.plan, 'migration');
  if (
    evidence.currentUser !== `${credential.accountName}@127.0.0.1` ||
    evidence.selectedDatabase !== input.binding.databaseName
  ) {
    throw new Error('Local legal grant alignment refused: migration login is bound to a different account or database.');
  }

  return Object.freeze({
    targetFingerprintHash: input.binding.targetFingerprintHash,
    ownershipKey: input.binding.ownershipKey,
    planDigest: input.plan.planDigest,
    appliedStatements: statements.length,
    executionAuthority: 'database-identity-provision',
  });
}
