import { PORTABLE_TARGET, resolveVm3Binding } from './portableTarget';
import { RECOVERY_VALIDATION_FINGERPRINT } from './recoveryValidationTarget';
import {
  assertRehearsalSourceBinding,
  isRegisteredRehearsal,
  REHEARSAL,
  REHEARSAL_RESOURCE_ID,
} from './rehearsalAuthority';
import { createHash, randomUUID } from 'node:crypto';
import { buildMysqlConnectionSecurityConfig } from '../databaseTls';
import { storeDatabaseCredentialUrl, storeDatabaseCredentialResolver, readDatabaseCredentialUrl } from './credentialVault';
import { resolveDatabaseEnvironment } from './environment';
import { isProtectedIntegrationBranch, readRuntimeWorktreeIdentity } from './worktreeIdentity';
import { readWorktreeDatabaseProfile } from './worktreeProfile';
import {
  readActiveLocalWorktreeCredentialUrl,
  type LocalWorktreeCredentialBinding,
  type LocalWorktreeCredentialRole,
} from './localWorktreeCredentialStore';
import {
  isIsolatedGitHubCiService,
  isolatedCiCredentialClassForOperation,
  selectIsolatedCiCredential,
} from './isolatedCiCredentials';
import type {
  DatabaseCredentialClass,
  DatabaseCredentialRole,
  DatabaseOperation,
  DatabaseTargetClass,
  GitWorktreeIdentity,
  ResolvedDatabaseAuthority,
  ResolvedDatabaseContext,
} from './types';

const LOCAL_HOSTS = new Set(['127.0.0.1']);
const LOCAL_LOOPBACK_PORTS = new Set(['3307']);
// CI owns its isolated test service separately; the local development service
// above remains pinned to 127.0.0.1:3307.
const TEST_LOOPBACK_PORTS = new Set(['3306', '3307']);
const REGISTERED_PROTECTED_REMOTE_TARGETS: Readonly<Record<string, 'production'>> = Object.freeze({
  [PORTABLE_TARGET]: 'production',
  [RECOVERY_VALIDATION_FINGERPRINT]: 'production',
  'mysql://propertylistify-mysql.mysql.database.azure.com:3306/propertylistify_database':
    'production',
});
const CREDENTIAL_CLASSES = new Set<DatabaseCredentialClass>([
  'runtime',
  'worker',
  'read-only',
  'migration',
  'bootstrap-admin',
  'lifecycle-admin',
  'local-owner',
  'test-owner',
  'unknown',
]);

function selectedRehearsalBinding(): { resourceId: string; purpose: string } {
  return { resourceId: REHEARSAL_RESOURCE_ID, purpose: REHEARSAL.purpose };
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function decodeDatabaseName(url: URL): string {
  const rawDatabaseName = url.pathname.replace(/^\//, '');
  if (!/^[A-Za-z0-9_]+$/.test(rawDatabaseName)) {
    throw new Error(
      'Database context resolution refused: database name must use the canonical unencoded identifier form.',
    );
  }
  return rawDatabaseName;
}

type DatabaseTargetIdentity = {
  host: string;
  port: string;
  databaseName: string;
  fingerprint: string;
};

function targetIdentity(url: URL): DatabaseTargetIdentity {
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const defaultPort = url.protocol === 'mysql:' ? '3306' : '(default)';
  const port = url.port || defaultPort;
  const databaseName = decodeDatabaseName(url) || '(none)';

  return {
    host,
    port,
    databaseName,
    fingerprint: `${url.protocol.replace(':', '')}://${host}:${port}/${databaseName}`,
  };
}

function canonicalDatabaseUsername(url: URL): string {
  try {
    return decodeURIComponent(url.username).trim().toLowerCase();
  } catch {
    throw new Error('Protected migration credential refused: migration username is invalid.');
  }
}

function requiresProtectedMigrationCredential(
  targetClass: DatabaseTargetClass,
  credentialClass: DatabaseCredentialClass,
): boolean {
  return (
    credentialClass === 'migration' &&
    (targetClass === 'disposable-rehearsal' ||
      targetClass === 'staging' ||
      targetClass === 'production')
  );
}

const LOCAL_ROLE_OPERATIONS: Readonly<Partial<Record<DatabaseOperation, LocalWorktreeCredentialRole>>> = {
  'runtime-connect': 'runtime',
  'worker-connect': 'runtime',
  'browser-verification': 'runtime',
  'read-only-connect': 'read-only',
  'migration-plan': 'read-only',
  'verification': 'read-only',
  'readiness': 'read-only',
  'diagnostics': 'read-only',
  'migration-apply': 'migration',
  // Named legal-release installation: plan/verify are read-only inspections;
  // apply writes the immutable copy and pointer under the migration lock,
  // mirroring the CLI's read-only/migration credential selection.
  'legal-release-plan': 'read-only',
  'legal-release-verify': 'read-only',
  'legal-release-apply': 'migration',
  // Seed/setup commands inspect the migration ledger before writing data.
  // Keep that control-table read (and reference-data writes the runtime
  // identity deliberately cannot perform) on the migration identity,
  // matching isolatedCiCredentials. Application behavior remains bound
  // to runtime-connect below.
  'reference-seed': 'migration',
  'foundation-seed': 'runtime',
  'demo-seed': 'runtime',
  'scenario-seed': 'runtime',
  'test-fixture': 'migration',
};

const LOCAL_CREDENTIAL_OPERATIONS = new Set<DatabaseOperation>(Object.keys(LOCAL_ROLE_OPERATIONS) as DatabaseOperation[]);

function localCredentialBinding(
  identity: GitWorktreeIdentity,
  target: DatabaseTargetIdentity,
  targetFingerprintHash: string,
): LocalWorktreeCredentialBinding {
  return {
    ownershipKey: identity.ownershipKey,
    worktreePath: identity.worktreePath,
    gitCommonDirectoryFingerprint: identity.gitCommonDirectoryFingerprint,
    databaseName: target.databaseName,
    host: target.host,
    port: target.port,
    targetFingerprint: target.fingerprint,
    targetFingerprintHash,
  };
}

function assertLocalCredentialRoleSelection(
  operation: DatabaseOperation,
  explicit: DatabaseCredentialClass | undefined,
  environmentValue: string | undefined,
  expected: LocalWorktreeCredentialRole,
): void {
  const requested = explicit ?? (environmentValue as DatabaseCredentialClass | undefined);
  // `local-owner` and `test-owner` remain policy labels for compatibility with
  // lifecycle authorization. They never select a login or trigger a fallback.
  if (
    requested === 'local-owner' || requested === 'test-owner' || requested === undefined ||
    (expected === 'runtime' && requested === 'worker')
  ) return;
  if (requested !== expected) {
    throw new Error(`Database credential role refused: ${operation} requires the ${expected} identity for this exact worktree target.`);
  }
}

function requireVerifiedRemoteTls(databaseUrl: string): string {
  let security: ReturnType<typeof buildMysqlConnectionSecurityConfig>;
  try {
    // Target class, rather than APP_ENV/NODE_ENV, decides remote TLS policy.
    security = buildMysqlConnectionSecurityConfig(databaseUrl, 'production');
  } catch {
    throw new Error(
      'Protected database target refused: verified TLS is mandatory regardless of runtime mode.',
    );
  }
  if (!security.ssl?.rejectUnauthorized || security.ssl.verifyIdentity !== true) {
    throw new Error(
      'Protected database target refused: verified TLS is mandatory regardless of runtime mode.',
    );
  }
  const secured = new URL(security.uri);
  // mysql2 receives this canonical option through every authority connection
  // path, including development-mode invocations.
  secured.searchParams.set('sslaccept', 'strict');
  return secured.toString();
}

function selectProtectedMigrationCredential(input: {
  processEnv: NodeJS.ProcessEnv;
  runtimeTarget: URL;
  runtimeTargetIdentity: DatabaseTargetIdentity;
}): string {
  // This deliberately reads only the current process environment. A protected
  // migration credential must not be sourced from a repository, worktree, or
  // central environment file.
  const rawMigrationUrl = String(input.processEnv.DATABASE_MIGRATION_URL ?? '').trim();
  if (!rawMigrationUrl) {
    throw new Error(
      'Protected migration credential refused: DATABASE_MIGRATION_URL is required in the current process environment.',
    );
  }

  let migrationTarget: URL;
  try {
    migrationTarget = new URL(rawMigrationUrl);
  } catch {
    throw new Error('Protected migration credential refused: migration target is invalid.');
  }

  let migrationIdentity: DatabaseTargetIdentity;
  try {
    migrationIdentity = targetIdentity(migrationTarget);
  } catch {
    throw new Error('Protected migration credential refused: migration target is invalid.');
  }

  if (
    migrationTarget.protocol !== 'mysql:' ||
    migrationIdentity.fingerprint !== input.runtimeTargetIdentity.fingerprint
  ) {
    throw new Error(
      'Protected migration credential refused: migration target must exactly match the approved runtime target.',
    );
  }

  if (
    !canonicalDatabaseUsername(migrationTarget) ||
    !migrationTarget.password ||
    canonicalDatabaseUsername(migrationTarget) === canonicalDatabaseUsername(input.runtimeTarget)
  ) {
    throw new Error(
      'Protected migration credential refused: migration credentials must use a distinct nonempty database username and password.',
    );
  }

  try {
    return requireVerifiedRemoteTls(migrationTarget.toString());
  } catch {
    throw new Error(
      'Protected migration credential refused: verified TLS is mandatory regardless of runtime mode.',
    );
  }
}

function classifyCredential(
  explicit: DatabaseCredentialClass | undefined,
  environmentValue: string | undefined,
  targetClass: DatabaseTargetClass,
  operation: DatabaseOperation,
  isolatedGitHubCi: boolean,
): DatabaseCredentialClass {
  const requested = explicit ?? (environmentValue as DatabaseCredentialClass | undefined);
  if (isolatedGitHubCi) {
    const expected = isolatedCiCredentialClassForOperation(operation);
    if (!expected) {
      throw new Error('Isolated CI credential refused: operation has no approved role binding.');
    }
    if (requested && requested !== expected) {
      throw new Error(
        'Isolated CI credential refused: credential class cannot override the operation role.',
      );
    }
    return expected;
  }
  if (requested) {
    if (!CREDENTIAL_CLASSES.has(requested)) {
      throw new Error('Database context resolution refused: credential class is unknown.');
    }
    return requested;
  }
  if (targetClass === 'disposable-test') return 'test-owner';
  if (targetClass === 'clean-main-local' || targetClass === 'disposable-worktree') {
    return 'local-owner';
  }
  return 'unknown';
}

function isLocalPortAllowed(host: string, port: string, runtimeMode: string): boolean {
  return runtimeMode === 'test' ? TEST_LOOPBACK_PORTS.has(port) : LOCAL_LOOPBACK_PORTS.has(port);
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
  }
  return value;
}

export function resolveDatabaseAuthority(input: {
  rehearsal?: { resourceId: string; purpose: string };
  operation: DatabaseOperation;
  cwd?: string;
  processEnv?: NodeJS.ProcessEnv;
  explicitDatabaseUrl?: string;
  credentialClass?: DatabaseCredentialClass;
  correlationId?: string;
  resolvedAt?: Date;
  gitIdentity?: GitWorktreeIdentity;
  centralPath?: string;
  profileRoot?: string;
  localCredentialRoot?: string;
}): ResolvedDatabaseAuthority {
  const cwd = input.cwd ?? process.cwd();
  const processEnv = input.processEnv ?? process.env;
  const identity = input.gitIdentity ?? readRuntimeWorktreeIdentity(cwd, { env: processEnv });
  const environment = resolveDatabaseEnvironment({
    cwd,
    processEnv,
    explicitDatabaseUrl: input.explicitDatabaseUrl,
    centralPath: input.centralPath,
  });
  if (!environment.databaseUrl) {
    throw new Error('Database context resolution refused: no database target is configured.');
  }

  let parsed: URL;
  try {
    parsed = new URL(environment.databaseUrl);
  } catch {
    throw new Error('Database context resolution refused: configured database target is invalid.');
  }

  const initialTargetIdentity = targetIdentity(parsed);
  const local = LOCAL_HOSTS.has(initialTargetIdentity.host);
  const protectedBranch = isProtectedIntegrationBranch(identity.branch);
  let source = environment.source;

  if (
    local &&
    !protectedBranch &&
    (source === 'central-local-fallback' || source === 'worktree-profile')
  ) {
    const profile = readWorktreeDatabaseProfile(identity, input.profileRoot);
    parsed.pathname = `/${profile?.databaseName ?? identity.expectedWorktreeDatabase}`;
    source = profile ? 'worktree-profile' : 'central-local-derived-worktree';
  }

  const resolvedTargetIdentity = targetIdentity(parsed);
  const resolvedHost = resolvedTargetIdentity.host;
  const resolvedPort = resolvedTargetIdentity.port;
  const resolvedDatabaseName = resolvedTargetIdentity.databaseName;
  const resolvedTargetFingerprint = resolvedTargetIdentity.fingerprint;
  const resolvedLocal = LOCAL_HOSTS.has(resolvedHost);
  const expectedTestDatabase = `listify_test_${identity.ownershipKey.slice(0, 12)}`;
  const isolatedCiTestTarget =
    environment.runtimeMode === 'test' &&
    environment.values.CI === 'true' &&
    resolvedDatabaseName === 'listify_test' &&
    resolvedLocal &&
    resolvedPort === '3306';
  const isolatedGitHubCi = isIsolatedGitHubCiService({
    runtimeMode: environment.runtimeMode,
    processEnv,
    host: resolvedHost,
    port: resolvedPort,
    databaseName: resolvedDatabaseName,
  });
  let rehearsalBindingForContext: { resourceId: string; purpose: string } | undefined;
  let targetClass: DatabaseTargetClass = 'unknown';
  if (
    resolvedLocal &&
    parsed.protocol === 'mysql:' &&
    isLocalPortAllowed(resolvedHost, resolvedPort, environment.runtimeMode)
  ) {
    if (resolvedDatabaseName === 'listify_local') {
      targetClass = 'clean-main-local';
    } else if (resolvedDatabaseName === identity.expectedWorktreeDatabase) {
      targetClass = 'disposable-worktree';
    } else if (
      environment.runtimeMode === 'test' &&
      (resolvedDatabaseName === expectedTestDatabase || isolatedCiTestTarget)
    ) {
      targetClass = 'disposable-test';
    }
  } else if (!resolvedLocal) {
    const registeredClass = REGISTERED_PROTECTED_REMOTE_TARGETS[resolvedTargetFingerprint];
    rehearsalBindingForContext = input.rehearsal ?? selectedRehearsalBinding();
    if (isRegisteredRehearsal(resolvedTargetFingerprint, rehearsalBindingForContext)) {
      // This guard runs during target resolution, before a connection can be
      // created. Registration cannot authorize code whose bound source drifted.
      assertRehearsalSourceBinding();
      targetClass = 'disposable-rehearsal';
    } else if (registeredClass) {
      targetClass = registeredClass;
    } else if (resolvedDatabaseName === 'listify_property_sa') {
      targetClass = 'production';
    } else if (resolvedDatabaseName === 'listify_staging') {
      targetClass = 'staging';
    } else {
      targetClass = 'shared-remote';
    }
  }

  const targetDatabaseUrl = parsed.toString();
  if (!resolvedLocal) {
    parsed = new URL(requireVerifiedRemoteTls(parsed.toString()));
  }

  // A MySQL URI does not make a retired MySQL-compatible service a supported
  // provider. Keep its hosts unresolved so authorization fails closed.
  const provider =
    parsed.protocol === 'mysql:' && !/tidb/i.test(resolvedHost) ? 'mysql' : 'unknown';
  const dialect = parsed.protocol === 'mysql:' ? 'mysql' : 'unknown';
  let tlsRequired = !resolvedLocal;
  let certificateVerificationRequired = !resolvedLocal;
  if (parsed.protocol === 'mysql:') {
    const security = buildMysqlConnectionSecurityConfig(parsed.toString(), environment.runtimeMode);
    tlsRequired = Boolean(security.ssl);
    certificateVerificationRequired = Boolean(
      security.ssl?.rejectUnauthorized && security.ssl?.verifyIdentity,
    );
  }

  const targetFingerprintHash = sha256(resolvedTargetFingerprint);
  if (identity.branch.startsWith('portable-vps/') && !identity.registered) {
    const worker = identity.branch === 'portable-vps/worker';
    if (
      targetClass !== 'production' || resolvedLocal ||
      resolvedTargetFingerprint !== PORTABLE_TARGET ||
      !tlsRequired || !certificateVerificationRequired ||
      (worker ? input.operation !== 'worker-connect' :
        !['runtime-connect', 'readiness', 'read-only-connect'].includes(input.operation)) ||
      processEnv.DATABASE_MIGRATION_URL
    ) {
      throw new Error('Portable deployment refused: invalid target, operation or credential channel.');
    }
  }
  const parentFingerprint = environment.values.DATABASE_AUTHORITY_PARENT_FINGERPRINT;
  if (parentFingerprint && parentFingerprint !== targetFingerprintHash) {
    throw new Error(
      'Database context resolution refused: child target fingerprint differs from the parent operation.',
    );
  }

  const ownershipMatches =
    identity.registered &&
    ((targetClass === 'disposable-worktree' &&
      resolvedDatabaseName === identity.expectedWorktreeDatabase) ||
      (targetClass === 'disposable-test' &&
        (resolvedDatabaseName === expectedTestDatabase || isolatedCiTestTarget)) ||
      (targetClass === 'clean-main-local' && protectedBranch));
  const cleanMainOwnershipMatches =
    targetClass === 'clean-main-local' &&
    protectedBranch &&
    identity.registered &&
    identity.clean &&
    Boolean(identity.originMainHead) &&
    identity.head === identity.originMainHead;
  const credentialClass = classifyCredential(
    input.credentialClass,
    environment.values.DATABASE_CREDENTIAL_CLASS,
    targetClass,
    input.operation,
    isolatedGitHubCi,
  );
  const requiresMigrationCredential = requiresProtectedMigrationCredential(
    targetClass,
    credentialClass,
  );
  const selectedIsolatedCiCredential = isolatedGitHubCi
    ? selectIsolatedCiCredential({
        operation: input.operation,
        requestedClass: credentialClass,
        processEnv,
        runtimeTarget: parsed,
      })
    : undefined;
  const localTarget = targetClass === 'disposable-worktree' ||
    targetClass === 'disposable-test' || targetClass === 'clean-main-local';
  const cleanMainReadOnlyTarget = targetClass === 'clean-main-local' &&
    LOCAL_ROLE_OPERATIONS[input.operation] === 'read-only';
  const localCredentialRole: LocalWorktreeCredentialRole | null = localTarget && !isolatedGitHubCi
    ? LOCAL_ROLE_OPERATIONS[input.operation] ?? null
    : cleanMainReadOnlyTarget && !isolatedGitHubCi
      ? 'read-only'
      : null;
  if (localTarget && !isolatedGitHubCi && LOCAL_CREDENTIAL_OPERATIONS.has(input.operation) && !localCredentialRole) {
    throw new Error(`Database credential role refused: no target-specific local role is registered for ${input.operation}.`);
  }
  if (targetClass === 'clean-main-local' && LOCAL_CREDENTIAL_OPERATIONS.has(input.operation) &&
      localCredentialRole !== 'read-only') {
    throw new Error('Database credential role refused: clean-main-local permits only its dedicated read-only identity.');
  }
  if (cleanMainReadOnlyTarget && !cleanMainOwnershipMatches) {
    throw new Error('Database credential role refused: clean-main-local read-only access requires clean main at current origin/main.');
  }
  if (localCredentialRole) {
    assertLocalCredentialRoleSelection(
      input.operation,
      input.credentialClass,
      environment.values.DATABASE_CREDENTIAL_CLASS,
      localCredentialRole,
    );
  }
  const localBinding = localCredentialRole
    ? localCredentialBinding(identity, resolvedTargetIdentity, targetFingerprintHash)
    : undefined;
  const localCredentialUrl = localCredentialRole && localBinding
    ? () => {
        if (!identity.registered || !ownershipMatches ||
            (targetClass === 'clean-main-local' && !cleanMainOwnershipMatches)) {
          throw new Error('Local credential refused: exact registered worktree ownership is unavailable.');
        }
        if (targetClass === 'disposable-worktree') {
          const profile = readWorktreeDatabaseProfile(identity, input.profileRoot);
          if (!profile || profile.databaseName !== resolvedDatabaseName) {
            throw new Error('Local credential refused: matching Database Authority worktree profile is unavailable.');
          }
        }
        return readActiveLocalWorktreeCredentialUrl(localBinding, localCredentialRole, input.localCredentialRoot);
      }
    : undefined;
  const safeTargetUrl = new URL(targetDatabaseUrl);
  if (localTarget) {
    safeTargetUrl.username = '';
    safeTargetUrl.password = '';
  }
  const credentialUrl = selectedIsolatedCiCredential
    ? selectedIsolatedCiCredential.credentialUrl
    : localCredentialUrl
      ? undefined
      : localTarget
        ? safeTargetUrl.toString()
      : requiresMigrationCredential
        ? selectProtectedMigrationCredential({
            processEnv,
            runtimeTarget: parsed,
            runtimeTargetIdentity: resolvedTargetIdentity,
          })
        : parsed.toString();
  const credentialRole: DatabaseCredentialRole | null =
    localCredentialRole ??
    (credentialClass === 'runtime' || credentialClass === 'migration' || credentialClass === 'read-only'
      ? credentialClass
      : null);
  const resolvedAt = input.resolvedAt ?? new Date();
  const context: ResolvedDatabaseContext = {
    rehearsal: targetClass === 'disposable-rehearsal' ? rehearsalBindingForContext : undefined,
    contextVersion: 1,
    contextId: randomUUID(),
    correlationId:
      input.correlationId ?? environment.values.DATABASE_AUTHORITY_CORRELATION_ID ?? randomUUID(),
    resolvedAt: resolvedAt.toISOString(),
    operation: input.operation,
    runtimeMode: environment.runtimeMode,
    environmentSource: source,
    environmentFiles: Object.freeze([...environment.loadedFiles]),
    targetFingerprint: resolvedTargetFingerprint,
    targetFingerprintHash,
    targetClass,
    databaseName: resolvedDatabaseName,
    host: resolvedHost,
    port: resolvedPort,
    provider,
    dialect,
    local: resolvedLocal,
    tls: {
      required: tlsRequired,
      certificateVerificationRequired,
    },
    credentialClass,
    credentialRole,
    credentialSource:
      selectedIsolatedCiCredential?.source ??
      (localCredentialRole ? 'local-worktree-role-file' : undefined) ??
      (requiresMigrationCredential ? 'protected-migration-url' : 'database-url'),
    repository: {
      root: identity.repositoryRoot,
      gitCommonDirectoryFingerprint: identity.gitCommonDirectoryFingerprint,
      head: identity.head,
    },
    worktree: {
      path: identity.worktreePath,
      branch: identity.branch,
      upstream: identity.upstream,
      registered: identity.registered,
      clean: identity.clean,
      ownershipKey: identity.ownershipKey,
      expectedDatabase: identity.expectedWorktreeDatabase,
      ownershipMatches,
      cleanMainOwnershipMatches,
    },
  };
  context.vm3 = resolveVm3Binding(context, processEnv, targetDatabaseUrl, credentialUrl, identity.originMainHead);
  deepFreeze(context);

  return Object.freeze({
    context,
    // Keep the canonical target URL stable for child context resolution. The
    // selected connection credential below carries the mandatory strict TLS
    // marker, and each child resolution enforces it again by target class.
    targetCredential: storeDatabaseCredentialUrl(localTarget ? safeTargetUrl.toString() : targetDatabaseUrl),
    credential: localCredentialUrl
      ? storeDatabaseCredentialResolver(localCredentialUrl)
      : storeDatabaseCredentialUrl(credentialUrl ?? parsed.toString()),
  });
}

export function databaseAuthorityChildEnvironment(
  authority: ResolvedDatabaseAuthority,
  base: NodeJS.ProcessEnv = process.env,
  options: { localCredentialRoot?: string } = {},
): NodeJS.ProcessEnv {
  const isIsolatedCi =
    authority.context.credentialSource === 'isolated-ci-role-url' ||
    authority.context.credentialSource === 'isolated-ci-bootstrap-url';
  const isTargetSpecificLocal =
    !isIsolatedCi &&
    authority.context.local &&
    (authority.context.targetClass === 'disposable-worktree' ||
      authority.context.targetClass === 'disposable-test' ||
      authority.context.targetClass === 'clean-main-local');
  const { DATABASE_BOOTSTRAP_URL: _ignoredBootstrapUrl, ...withoutBootstrap } = base;
  const safeBase = (() => {
    if (isTargetSpecificLocal) {
      const {
        DATABASE_RUNTIME_URL: _ignoredRuntimeUrl,
        DATABASE_WORKER_URL: _ignoredWorkerUrl,
        DATABASE_VERIFIER_URL: _ignoredVerifierUrl,
        DATABASE_MIGRATION_URL: _ignoredMigrationUrl,
        ...withoutRoleUrls
      } = withoutBootstrap;
      return withoutRoleUrls;
    }
    if (isIsolatedCi) return withoutBootstrap;
    const { DATABASE_MIGRATION_URL: _ignoredMigrationUrl, ...withoutMigration } = withoutBootstrap;
    return withoutMigration;
  })();
  const localFixtureRoleUrls = (() => {
    if (!isTargetSpecificLocal || authority.context.operation !== 'test-fixture') return undefined;
    const context = authority.context;
    const binding: LocalWorktreeCredentialBinding = {
      ownershipKey: context.worktree.ownershipKey,
      worktreePath: context.worktree.path,
      gitCommonDirectoryFingerprint: context.repository.gitCommonDirectoryFingerprint,
      databaseName: context.databaseName,
      host: context.host,
      port: context.port,
      targetFingerprint: context.targetFingerprint,
      targetFingerprintHash: context.targetFingerprintHash,
    };
    return {
      runtime: readActiveLocalWorktreeCredentialUrl(binding, 'runtime', options.localCredentialRoot),
      migration: readActiveLocalWorktreeCredentialUrl(binding, 'migration', options.localCredentialRoot),
    };
  })();
  // CI's target handle is credential-free; pass the role selected for this operation.
  const childDatabaseUrl =
    localFixtureRoleUrls?.runtime ??
    (isIsolatedCi
      ? readDatabaseCredentialUrl(authority.credential)
      : readDatabaseCredentialUrl(authority.targetCredential));
  return {
    ...safeBase,
    DATABASE_URL: childDatabaseUrl,
    ...(localFixtureRoleUrls
      ? { DATABASE_MIGRATION_URL: localFixtureRoleUrls.migration }
      : authority.context.credentialSource === 'protected-migration-url'
        ? { DATABASE_MIGRATION_URL: readDatabaseCredentialUrl(authority.credential) }
        : {}),
    DATABASE_AUTHORITY_PARENT_FINGERPRINT: authority.context.targetFingerprintHash,
    DATABASE_AUTHORITY_CORRELATION_ID: authority.context.correlationId,
    ...(isIsolatedCi ? {} : { DATABASE_CREDENTIAL_CLASS: authority.context.credentialClass }),
    NODE_ENV: authority.context.runtimeMode,
    APP_ENV: authority.context.runtimeMode,
  };
}

export function sanitizedDatabaseContext(
  authority: ResolvedDatabaseAuthority,
): ResolvedDatabaseContext {
  return authority.context;
}
