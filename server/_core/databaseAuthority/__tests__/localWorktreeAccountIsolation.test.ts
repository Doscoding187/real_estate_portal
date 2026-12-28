import { createHash } from 'node:crypto';
import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { authorizeDatabaseOperation } from '../authorization';
import { databaseAuthorityChildEnvironment, resolveDatabaseAuthority } from '../context';
import { assertLocalAccountInventoryReadStatement } from '../connectionAuthority';
import { inspectLocalWorktreeAccountInventory } from '../localWorktreeAccountInventory';
import { readDatabaseCredentialUrl } from '../credentialVault';
import { ISOLATED_CI_ROLE_USERS } from '../isolatedCiCredentials';
import {
  activateLocalWorktreeCredentialVersion,
  deriveLocalWorktreeAccountName,
  inspectLocalCredentialAccountReferences,
  listLocalWorktreeCredentialMetadata,
  localWorktreeCredentialDirectoryExists,
  localWorktreeCredentialRoot,
  prepareLocalWorktreeCredentialDirectory,
  readActiveLocalWorktreeCredentialUrl,
  redactLocalCredentialUrl,
  rollbackLocalWorktreeCredentialVersion,
  stageLocalWorktreeCredentialRotation,
  storeProvisionedLocalWorktreeCredential,
  type LocalWorktreeCredentialBinding,
} from '../localWorktreeCredentialStore';
import {
  buildLocalWorktreeAccountDisposalPlan,
  buildLocalWorktreeAccountPlan,
} from '../localWorktreeAccountPlan';
import { deriveGitWorktreeIdentity } from '../worktreeIdentity';
import { writeWorktreeDatabaseProfile } from '../worktreeProfile';

const roots: string[] = [];

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function binding(overrides: Partial<LocalWorktreeCredentialBinding> = {}): LocalWorktreeCredentialBinding {
  const databaseName = overrides.databaseName ?? 'listify_wt_account_isolation_0123456789ab';
  const targetFingerprint = overrides.targetFingerprint ?? `mysql://127.0.0.1:3307/${databaseName}`;
  return {
    ownershipKey: 'a'.repeat(24),
    worktreePath: '/tmp/property-listify-account-isolation',
    gitCommonDirectoryFingerprint: 'b'.repeat(64),
    databaseName,
    host: '127.0.0.1',
    port: '3307',
    targetFingerprint,
    targetFingerprintHash: sha256(targetFingerprint),
    ...overrides,
  };
}

function fixtureIdentity(name = 'listify-account-isolation', branch = 'infra/database-authority-test') {
  const root = mkdtempSync(join(tmpdir(), `${name}-`));
  roots.push(root);
  const common = join(root, '.git-common');
  const worktree = join(root, name);
  mkdirSync(common);
  mkdirSync(worktree);
  return deriveGitWorktreeIdentity({
    repositoryRoot: worktree,
    gitCommonDirectory: common,
    worktreePath: worktree,
    branch,
    head: 'a'.repeat(40),
    originMainHead: branch === 'main' ? 'a'.repeat(40) : 'b'.repeat(40),
    upstream: 'origin/main',
    registered: true,
    clean: true,
  });
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
});

describe('target-bound local credential identities', () => {
  it('binds account name to ownership, exact target, role, and version', () => {
    const base = binding();
    const runtime = deriveLocalWorktreeAccountName(base, 'runtime');
    expect(runtime).toMatch(/^plrt_[a-f0-9]{20}_v001$/);
    expect(runtime).not.toBe(deriveLocalWorktreeAccountName({ ...base, ownershipKey: 'c'.repeat(24) }, 'runtime'));
    expect(runtime).not.toBe(deriveLocalWorktreeAccountName(binding({ databaseName: 'listify_wt_other_1123456789ab' }), 'runtime'));
    expect(runtime).not.toBe(deriveLocalWorktreeAccountName(base, 'migration'));
    expect(runtime).not.toBe(deriveLocalWorktreeAccountName(base, 'runtime', 2));
  });

  it('stores server-generated secrets privately and activates only after exact grant proof', () => {
    const home = mkdtempSync(join(tmpdir(), 'listify-credential-home-'));
    roots.push(home);
    const storageRoot = join(home, 'identities');
    const target = binding();
    prepareLocalWorktreeCredentialDirectory(target, storageRoot);
    const secret = 'srv%HR%7D@#/:x9Qw';
    const record = storeProvisionedLocalWorktreeCredential(target, 'runtime', 1, secret, storageRoot);
    const ownerDirectory = join(storageRoot, target.ownershipKey);
    const targetDirectory = join(ownerDirectory, target.targetFingerprintHash.slice(0, 20));
    const file = join(targetDirectory, 'runtime.v001.json');
    expect(lstatSync(storageRoot).mode & 0o777).toBe(0o700);
    expect(lstatSync(ownerDirectory).mode & 0o777).toBe(0o700);
    expect(lstatSync(targetDirectory).mode & 0o777).toBe(0o700);
    expect(lstatSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(file, 'utf8')).password).toBe(secret);
    expect(record.accountName).toBe(deriveLocalWorktreeAccountName(target, 'runtime'));
    expect(() => activateLocalWorktreeCredentialVersion(target, 'runtime', 1, {
      currentUser: `${record.accountName}@127.0.0.1`,
      selectedDatabase: target.databaseName,
      grantPlanDigest: '1'.repeat(64),
      observedGrantDigest: '2'.repeat(64),
    }, storageRoot)).toThrow('exact grant verification differs');

    activateLocalWorktreeCredentialVersion(target, 'runtime', 1, {
      currentUser: `${record.accountName}@127.0.0.1`,
      selectedDatabase: target.databaseName,
      grantPlanDigest: '1'.repeat(64),
      observedGrantDigest: '1'.repeat(64),
    }, storageRoot);
    const activePointer = join(targetDirectory, 'runtime.active.json');
    const pointerRecord = JSON.parse(readFileSync(activePointer, 'utf8'));
    writeFileSync(activePointer, JSON.stringify({ ...pointerRecord, credentialVersion: '../escape' }), { mode: 0o600 });
    expect(() => readActiveLocalWorktreeCredentialUrl(target, 'runtime', storageRoot)).toThrow('exact target, account, or version');
    expect(inspectLocalCredentialAccountReferences(record.accountName, storageRoot).complete).toBe(false);
    writeFileSync(activePointer, JSON.stringify(pointerRecord), { mode: 0o600 });
    const credentialUrl = readActiveLocalWorktreeCredentialUrl(target, 'runtime', storageRoot);
    // WHATWG URL preserves '%' sequences in passwords; the stored secret
    // must survive a decode round-trip exactly (mysql2 decodes the URI).
    expect(decodeURIComponent(new URL(credentialUrl).password)).toBe(secret);
    expect(redactLocalCredentialUrl(credentialUrl)).not.toContain(secret);
    expect(listLocalWorktreeCredentialMetadata(target, storageRoot)).toContainEqual({
      role: 'runtime', credentialVersion: 1, accountName: record.accountName,
      active: true, targetFingerprintHash: target.targetFingerprintHash,
    });
    expect(inspectLocalCredentialAccountReferences(record.accountName, storageRoot)).toMatchObject({
      complete: true,
      references: [{ ownershipKey: target.ownershipKey, role: 'runtime', version: 1, active: true }],
    });
  });

  it('rejects ASCII control characters in generated credentials', () => {
    const home = mkdtempSync(join(tmpdir(), 'listify-credential-control-'));
    roots.push(home);
    const target = binding();
    const storageRoot = join(home, 'identities');
    for (const control of ['\u0000', '\u001f', '\u007f']) {
      expect(() =>
        storeProvisionedLocalWorktreeCredential(
          target,
          'runtime',
          1,
          `generated-secret-${control}-suffix`,
          storageRoot,
        ),
      ).toThrow('generated credential is invalid');
    }
  });

  it('stages rotation as a new identity and switches the pointer only after verification', () => {
    const home = mkdtempSync(join(tmpdir(), 'listify-credential-rotation-'));
    roots.push(home);
    const storageRoot = join(home, 'identities');
    const target = binding();
    const first = storeProvisionedLocalWorktreeCredential(target, 'read-only', 1, 'first-generated-secret-value', storageRoot);
    activateLocalWorktreeCredentialVersion(target, 'read-only', 1, {
      currentUser: `${first.accountName}@127.0.0.1`, selectedDatabase: target.databaseName,
      grantPlanDigest: '3'.repeat(64), observedGrantDigest: '3'.repeat(64),
    }, storageRoot);
    const staged = stageLocalWorktreeCredentialRotation(target, 'read-only', 2, storageRoot);
    expect(staged.active).toBe(false);
    expect(listLocalWorktreeCredentialMetadata(target, storageRoot)).toHaveLength(1);
    const second = storeProvisionedLocalWorktreeCredential(target, 'read-only', 2, 'second-generated-secret-value', storageRoot);
    activateLocalWorktreeCredentialVersion(target, 'read-only', 2, {
      currentUser: `${second.accountName}@127.0.0.1`, selectedDatabase: target.databaseName,
      grantPlanDigest: '4'.repeat(64), observedGrantDigest: '4'.repeat(64),
    }, storageRoot);
    expect(readActiveLocalWorktreeCredentialUrl(target, 'read-only', storageRoot)).toContain(second.accountName);
    expect(listLocalWorktreeCredentialMetadata(target, storageRoot).map(item => [item.credentialVersion, item.active])).toEqual([[1, false], [2, true]]);
    expect(() => rollbackLocalWorktreeCredentialVersion(target, 'read-only', 1, {
      currentUser: `${first.accountName}@127.0.0.1`, selectedDatabase: target.databaseName,
      grantPlanDigest: '3'.repeat(64), observedGrantDigest: '4'.repeat(64),
    }, storageRoot)).toThrow('exact grant verification differs');
    const restored = rollbackLocalWorktreeCredentialVersion(target, 'read-only', 1, {
      currentUser: `${first.accountName}@127.0.0.1`, selectedDatabase: target.databaseName,
      grantPlanDigest: '3'.repeat(64), observedGrantDigest: '3'.repeat(64),
    }, storageRoot);
    expect(restored).toMatchObject({ credentialVersion: 1, active: true, accountName: first.accountName });
    expect(readActiveLocalWorktreeCredentialUrl(target, 'read-only', storageRoot)).toContain(first.accountName);
    expect(listLocalWorktreeCredentialMetadata(target, storageRoot).map(item => [item.credentialVersion, item.active])).toEqual([[1, true], [2, false]]);
  });

  it('rejects symlinked roots and unsafe credential-file permissions', () => {
    const home = mkdtempSync(join(tmpdir(), 'listify-credential-symlink-'));
    roots.push(home);
    const target = binding();
    const realRoot = join(home, 'real');
    const linkedRoot = join(home, 'linked');
    mkdirSync(realRoot, { mode: 0o700 });
    symlinkSync(realRoot, linkedRoot);
    expect(() => prepareLocalWorktreeCredentialDirectory(target, linkedRoot)).toThrow('symbolic links are not allowed');
    expect(inspectLocalCredentialAccountReferences(deriveLocalWorktreeAccountName(target, 'runtime'), linkedRoot).complete).toBe(false);
    chmodSync(realRoot, 0o755);
    expect(() => localWorktreeCredentialDirectoryExists(target, realRoot)).toThrow('0700 directory');
    chmodSync(realRoot, 0o700);
    const stored = storeProvisionedLocalWorktreeCredential(target, 'migration', 1, 'migration-generated-secret', realRoot);
    const file = join(realRoot, target.ownershipKey, target.targetFingerprintHash.slice(0, 20), 'migration.v001.json');
    activateLocalWorktreeCredentialVersion(target, 'migration', 1, {
      currentUser: `${stored.accountName}@127.0.0.1`, selectedDatabase: target.databaseName,
      grantPlanDigest: '5'.repeat(64), observedGrantDigest: '5'.repeat(64),
    }, realRoot);
    chmodSync(file, 0o644);
    expect(() => readActiveLocalWorktreeCredentialUrl(target, 'migration', realRoot)).toThrow('0600 file');
    expect(inspectLocalCredentialAccountReferences(stored.accountName, realRoot)).toMatchObject({ complete: false });
  });
});

describe('local operation role resolution', () => {
  it('selects operation roles and refuses a missing Authority profile or role file without shared fallback', () => {
    const identity = fixtureIdentity();
    const profileRoot = join(identity.repositoryRoot, 'profiles');
    const localCredentialRoot = join(identity.repositoryRoot, 'role-files');
    const targetUrl = `mysql://listify_app:legacy-shared-secret@127.0.0.1:3307/${identity.expectedWorktreeDatabase}`;
    const resolve = (operation: 'runtime-connect' | 'migration-plan' | 'migration-apply' | 'reference-seed' | 'foundation-seed' | 'demo-seed' | 'scenario-seed') =>
      resolveDatabaseAuthority({
        operation,
        cwd: identity.worktreePath,
        gitIdentity: identity,
        explicitDatabaseUrl: targetUrl,
        credentialClass: operation === 'runtime-connect' || operation === 'foundation-seed' || operation === 'demo-seed' || operation === 'scenario-seed' ? 'runtime' : operation === 'migration-plan' ? 'read-only' : 'migration',
        processEnv: { NODE_ENV: 'development', APP_ENV: 'development' },
        profileRoot,
        localCredentialRoot,
      });

    const runtime = resolve('runtime-connect');
    expect(runtime.context.credentialRole).toBe('runtime');
    expect(runtime.context.credentialSource).toBe('local-worktree-role-file');
    expect(() => readDatabaseCredentialUrl(runtime.credential)).toThrow('matching Database Authority worktree profile is unavailable');
    expect(() => resolveDatabaseAuthority({
      operation: 'runtime-connect', cwd: identity.worktreePath, gitIdentity: identity,
      explicitDatabaseUrl: targetUrl, credentialClass: 'read-only',
      processEnv: { NODE_ENV: 'development', APP_ENV: 'development' }, profileRoot, localCredentialRoot,
    })).toThrow('requires the runtime identity');

    writeWorktreeDatabaseProfile(identity, {}, profileRoot);
    let missingCredentialError = '';
    try { readDatabaseCredentialUrl(runtime.credential); } catch (error) { missingCredentialError = String(error); }
    expect(missingCredentialError).toContain('private storage directory is missing');
    expect(missingCredentialError).not.toContain('legacy-shared-secret');
    expect(resolve('migration-plan').context.credentialRole).toBe('read-only');
    expect(resolve('migration-apply').context.credentialRole).toBe('migration');
    // reference-seed runs on the migration identity (ledger check plus
    // reference-data writes runtime cannot perform); other seeds stay runtime.
    expect(resolve('reference-seed').context.credentialRole).toBe('migration');
    for (const operation of ['foundation-seed', 'demo-seed', 'scenario-seed'] as const) {
      expect(resolve(operation).context.credentialRole).toBe('runtime');
    }
  });

  it('allows clean main read-only inspection only through its exact dedicated role credential', () => {
    const identity = fixtureIdentity('listify-clean-main-readonly', 'main');
    const credentialRoot = join(identity.repositoryRoot, 'private-role-files');
    const targetFingerprint = 'mysql://127.0.0.1:3307/listify_local';
    const target = binding({
      ownershipKey: identity.ownershipKey,
      worktreePath: identity.worktreePath,
      gitCommonDirectoryFingerprint: identity.gitCommonDirectoryFingerprint,
      databaseName: 'listify_local',
      targetFingerprint,
      targetFingerprintHash: sha256(targetFingerprint),
    });
    const metadata = storeProvisionedLocalWorktreeCredential(
      target,
      'read-only',
      1,
      'dedicated-read-only-test-password',
      credentialRoot,
    );
    activateLocalWorktreeCredentialVersion(target, 'read-only', 1, {
      currentUser: `${metadata.accountName}@127.0.0.1`,
      selectedDatabase: 'listify_local',
      grantPlanDigest: '7'.repeat(64),
      observedGrantDigest: '7'.repeat(64),
    }, credentialRoot);

    const authority = resolveDatabaseAuthority({
      operation: 'read-only-connect',
      cwd: identity.worktreePath,
      gitIdentity: identity,
      explicitDatabaseUrl: 'mysql://listify_app:legacy-shared-secret@127.0.0.1:3307/listify_local',
      processEnv: { NODE_ENV: 'development', APP_ENV: 'development' },
      localCredentialRoot: credentialRoot,
    });
    expect(authority.context.targetClass).toBe('clean-main-local');
    expect(authority.context.credentialRole).toBe('read-only');
    expect(authority.context.credentialSource).toBe('local-worktree-role-file');
    expect(new URL(readDatabaseCredentialUrl(authority.credential)).username).toBe(metadata.accountName);
    expect(readDatabaseCredentialUrl(authority.credential)).not.toContain('legacy-shared-secret');
    expect(readDatabaseCredentialUrl(authority.targetCredential)).toBe(targetFingerprint);
    expect(() => authorizeDatabaseOperation(authority, { root: process.cwd() })).not.toThrow();

    expect(() => storeProvisionedLocalWorktreeCredential(
      target,
      'runtime',
      1,
      'runtime-password-must-not-store',
      credentialRoot,
    )).toThrow('only a dedicated read-only identity');
    expect(() => resolveDatabaseAuthority({
      operation: 'runtime-connect',
      cwd: identity.worktreePath,
      gitIdentity: identity,
      explicitDatabaseUrl: targetFingerprint,
      processEnv: { NODE_ENV: 'development', APP_ENV: 'development' },
      localCredentialRoot: credentialRoot,
    })).toThrow('clean-main-local permits only its dedicated read-only identity');
  });

  it('removes inherited shared role URLs from local children and keeps isolated CI role URLs intact', () => {
    const identity = fixtureIdentity('listify-role-child');
    const local = resolveDatabaseAuthority({
      operation: 'runtime-connect', cwd: identity.worktreePath, gitIdentity: identity,
      explicitDatabaseUrl: `mysql://legacy:legacy-secret@127.0.0.1:3307/${identity.expectedWorktreeDatabase}`,
      credentialClass: 'runtime', processEnv: { NODE_ENV: 'development', APP_ENV: 'development' },
    });
    const child = databaseAuthorityChildEnvironment(local, {
      DATABASE_RUNTIME_URL: 'mysql://legacy:runtime-secret@127.0.0.1:3307/elsewhere',
      DATABASE_WORKER_URL: 'mysql://legacy:worker-secret@127.0.0.1:3307/elsewhere',
      DATABASE_VERIFIER_URL: 'mysql://legacy:verify-secret@127.0.0.1:3307/elsewhere',
      DATABASE_MIGRATION_URL: 'mysql://legacy:migration-secret@127.0.0.1:3307/elsewhere',
      DATABASE_BOOTSTRAP_URL: 'mysql://root:bootstrap-secret@127.0.0.1:3307/elsewhere',
    });
    expect(child.DATABASE_URL).toBe(`mysql://127.0.0.1:3307/${identity.expectedWorktreeDatabase}`);
    expect(child).not.toHaveProperty('DATABASE_RUNTIME_URL');
    expect(child).not.toHaveProperty('DATABASE_WORKER_URL');
    expect(child).not.toHaveProperty('DATABASE_VERIFIER_URL');
    expect(child).not.toHaveProperty('DATABASE_MIGRATION_URL');
    expect(JSON.stringify(child)).not.toMatch(/runtime-secret|worker-secret|verify-secret|migration-secret|bootstrap-secret|legacy-secret/);

    const ciIdentity = fixtureIdentity('listify-role-ci');
    const ciProcessEnv = {
      CI: 'true', GITHUB_ACTIONS: 'true', NODE_ENV: 'test', APP_ENV: 'test',
      DATABASE_RUNTIME_URL: 'mysql://listify_ci_app:app-secret@127.0.0.1:3306/listify_test',
      DATABASE_WORKER_URL: 'mysql://listify_ci_worker:worker-secret@127.0.0.1:3306/listify_test',
      DATABASE_VERIFIER_URL: 'mysql://listify_ci_verifier:verify-secret@127.0.0.1:3306/listify_test',
      DATABASE_MIGRATION_URL: 'mysql://listify_ci_migration:migration-secret@127.0.0.1:3306/listify_test',
    };
    const ci = resolveDatabaseAuthority({
      operation: 'runtime-connect', cwd: ciIdentity.worktreePath, gitIdentity: ciIdentity,
      explicitDatabaseUrl: 'mysql://listify_ci_app:app-secret@127.0.0.1:3306/listify_test',
      processEnv: ciProcessEnv,
    });
    expect(ci.context.credentialSource).toBe('isolated-ci-role-url');
    const ciChild = databaseAuthorityChildEnvironment(ci, ciProcessEnv);
    expect(ciChild.DATABASE_URL).toBe(ciProcessEnv.DATABASE_RUNTIME_URL);
    expect(ciChild.DATABASE_RUNTIME_URL).toBe(ciProcessEnv.DATABASE_RUNTIME_URL);

    const ciFixture = resolveDatabaseAuthority({
      operation: 'test-fixture',
      cwd: ciIdentity.worktreePath,
      gitIdentity: ciIdentity,
      explicitDatabaseUrl: 'mysql://listify_ci_app:app-secret@127.0.0.1:3306/listify_test',
      processEnv: ciProcessEnv,
    });
    const ciFixtureChild = databaseAuthorityChildEnvironment(ciFixture, ciProcessEnv);
    const fixtureUrl = new URL(ciFixtureChild.DATABASE_URL!);
    expect(fixtureUrl.username).toBe(ISOLATED_CI_ROLE_USERS.migration);
    expect(fixtureUrl.password).toBe('migration-secret');
    expect(fixtureUrl.pathname).toBe('/listify_test');
    expect(ciFixtureChild.DATABASE_RUNTIME_URL).toBe(ciProcessEnv.DATABASE_RUNTIME_URL);
  });

  it('gives the local Authority test runner distinct runtime and migration identities', () => {
    const identity = fixtureIdentity('listify-role-test-fixture');
    const targetUrl = `mysql://listify_app:legacy-secret@127.0.0.1:3307/${identity.expectedWorktreeDatabase}`;
    const profileRoot = join(identity.repositoryRoot, 'profiles');
    const credentialRoot = join(identity.repositoryRoot, 'role-files');
    writeWorktreeDatabaseProfile(identity, {}, profileRoot);
    const targetFingerprint = `mysql://127.0.0.1:3307/${identity.expectedWorktreeDatabase}`;
    const target = binding({
      ownershipKey: identity.ownershipKey,
      worktreePath: identity.worktreePath,
      gitCommonDirectoryFingerprint: identity.gitCommonDirectoryFingerprint,
      databaseName: identity.expectedWorktreeDatabase,
      targetFingerprint,
      targetFingerprintHash: sha256(targetFingerprint),
    });
    const grantPlanDigest = '6'.repeat(64);
    for (const [role, password] of [
      ['runtime', 'runtime-server-generated-test-secret'],
      ['migration', 'migration-server-generated-test-secret'],
    ] as const) {
      const metadata = storeProvisionedLocalWorktreeCredential(target, role, 1, password, credentialRoot);
      activateLocalWorktreeCredentialVersion(target, role, 1, {
        currentUser: `${metadata.accountName}@127.0.0.1`,
        selectedDatabase: target.databaseName,
        grantPlanDigest,
        observedGrantDigest: grantPlanDigest,
      }, credentialRoot);
    }
    const authority = resolveDatabaseAuthority({
      operation: 'test-fixture',
      cwd: identity.worktreePath,
      gitIdentity: identity,
      explicitDatabaseUrl: targetUrl,
      credentialClass: 'test-owner',
      processEnv: { NODE_ENV: 'test', APP_ENV: 'test' },
      profileRoot,
      localCredentialRoot: credentialRoot,
    });
    const child = databaseAuthorityChildEnvironment(authority, {
      NODE_ENV: 'test', APP_ENV: 'test',
      DATABASE_RUNTIME_URL: 'mysql://legacy:shared@127.0.0.1:3307/elsewhere',
      DATABASE_MIGRATION_URL: 'mysql://legacy:shared@127.0.0.1:3307/elsewhere',
    }, { localCredentialRoot: credentialRoot });
    const runtimeUrl = new URL(child.DATABASE_URL!);
    const migrationUrl = new URL(child.DATABASE_MIGRATION_URL!);
    expect(runtimeUrl.username).toBe(deriveLocalWorktreeAccountName(target, 'runtime'));
    expect(runtimeUrl.password).toBe('runtime-server-generated-test-secret');
    expect(migrationUrl.username).toBe(deriveLocalWorktreeAccountName(target, 'migration'));
    expect(migrationUrl.password).toBe('migration-server-generated-test-secret');
    expect(runtimeUrl.pathname).toBe(`/${target.databaseName}`);
    expect(migrationUrl.pathname).toBe(`/${target.databaseName}`);
    expect(JSON.stringify(child)).not.toContain('legacy');
  });

  it('rejects a sibling database before any connection can be authorized', () => {
    const identity = fixtureIdentity('listify-cross-target');
    const sibling = resolveDatabaseAuthority({
      operation: 'runtime-connect', cwd: identity.worktreePath, gitIdentity: identity,
      explicitDatabaseUrl: 'mysql://legacy:secret@127.0.0.1:3307/listify_wt_other_1123456789ab',
      credentialClass: 'runtime', processEnv: { NODE_ENV: 'development', APP_ENV: 'development' },
    });
    expect(sibling.context.targetClass).toBe('unknown');
    expect(() => authorizeDatabaseOperation(sibling, { root: process.cwd() })).toThrow('fails closed');
  });
});

describe('source-bound role and disposal plans', () => {
  it('limits the lifecycle-root inventory connection to fixed reads and SHOW GRANTS', () => {
    expect(() => assertLocalAccountInventoryReadStatement(
      'SELECT User AS account_name, Host AS account_host FROM mysql.user ORDER BY User, Host',
    )).not.toThrow();
    expect(() => assertLocalAccountInventoryReadStatement(
      'SELECT User AS account_name, Host AS account_host FROM mysql.proxies_priv',
    )).not.toThrow();
    expect(() => assertLocalAccountInventoryReadStatement("SHOW GRANTS FOR 'plrt_a123'@'127.0.0.1'")).not.toThrow();
    for (const statement of [
      'CREATE USER test IDENTIFIED BY RANDOM PASSWORD',
      "GRANT SELECT ON db.* TO 'user'@'127.0.0.1'",
      "REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'user'@'127.0.0.1'",
      'SELECT 1 INTO OUTFILE \'/tmp/authority-inventory\'',
      'SELECT 1; DROP DATABASE test',
      'SET SESSION sql_generate_invisible_primary_key = OFF',
    ]) expect(() => assertLocalAccountInventoryReadStatement(statement)).toThrow('outside the read-only inventory allowlist');
  });

  it('pins the complete 0223 migration lineage and emits target-scoped role grants', () => {
    const target = binding();
    const plan = buildLocalWorktreeAccountPlan({ root: process.cwd(), target });
    expect(plan.manifest).toMatchObject({
      digest: 'e4d9bc9db3852b7fd2532b7a5d5f8e11f975dba456529f3db830cf18f3754a1d',
      migrationCount: 224,
      expectedHead: '0223_agent_profile_submission.sql',
    });
    expect(plan.canonicalModel).toMatchObject({ tableCount: 241, structuralDigest: 'abb566374f93511408db67c1f203fc55a7b2d9601790aba67840b4f8361b7831' });
    expect(plan.migration.statementCount).toBe(1238);
    expect(plan.migration.statementCounts).toMatchObject({
      'CREATE TABLE': 264, 'ALTER TABLE': 501, 'CREATE INDEX': 436,
      'CREATE UNIQUE INDEX': 4, UPDATE: 11, INSERT: 4, DELETE: 2, 'DROP TABLE': 16,
    });
    expect(plan.migration.dataTransformations).toHaveLength(17);
    expect(plan.migration.destructiveActions.some(action => action.action === 'drop-table')).toBe(true);
    expect(plan.migration.schemaPrivileges).toEqual([]);
    expect(plan.migration.privileges).toEqual(['ALTER', 'CREATE', 'DELETE', 'DROP', 'INDEX', 'INSERT', 'REFERENCES', 'SELECT', 'UPDATE']);
    expect(plan.migration.tablePrivileges.find(item => item.table === 'favorites')).toMatchObject({
      table: 'favorites', privileges: expect.arrayContaining(['CREATE', 'DELETE', 'SELECT']),
    });
    expect(plan.migration.tablePrivileges.find(item => item.table === 'recently_viewed')).toMatchObject({
      table: 'recently_viewed', privileges: expect.arrayContaining(['CREATE', 'DELETE', 'SELECT']),
    });
    expect(plan.migration.tablePrivileges.find(item => item.table === 'sql_migration_history')).toMatchObject({
      table: 'sql_migration_history', privileges: expect.arrayContaining(['CREATE', 'INSERT', 'SELECT', 'UPDATE']),
    });
    expect(plan.migration.tablePrivileges.find(item => item.table === 'sql_migration_attempts')).toMatchObject({
      table: 'sql_migration_attempts', privileges: expect.arrayContaining(['CREATE', 'INSERT', 'SELECT', 'UPDATE']),
    });
    // ADD PRIMARY KEY migrations (0093/0094) need SELECT for the runner's
    // null/duplicate precondition checks on the target table.
    expect(plan.migration.tablePrivileges.find(item => item.table === 'user_onboarding_state')).toMatchObject({
      table: 'user_onboarding_state', privileges: expect.arrayContaining(['SELECT']),
    });
    expect(plan.migration.tablePrivileges.find(item => item.table === 'content_topics')).toMatchObject({
      table: 'content_topics', privileges: expect.arrayContaining(['SELECT']),
    });
    // The Places reference-data adapter upserts as the migration identity.
    for (const placeTable of ['place', 'place_name', 'place_relationship', 'place_evidence', 'place_external_mapping']) {
      expect(plan.migration.tablePrivileges.find(item => item.table === placeTable)).toMatchObject({
        table: placeTable, privileges: expect.arrayContaining(['INSERT', 'SELECT', 'UPDATE']),
      });
    }
    for (const legalTable of ['legal_releases', 'legal_active_release']) {
      expect(plan.migration.tablePrivileges.find(item => item.table === legalTable)).toMatchObject({
        table: legalTable, privileges: expect.arrayContaining(['INSERT', 'SELECT', 'UPDATE']),
      });
    }
    expect(plan.migration.tablePrivileges.find(item => item.table === 'user_legal_acceptances')).toMatchObject({
      table: 'user_legal_acceptances', privileges: expect.arrayContaining(['SELECT']),
    });
    expect(plan.migration.statements).toHaveLength(plan.migration.tablePrivileges.length);
    expect(plan.migration.statements.every(statement =>
      /^GRANT .+ ON `[^`]+`\.`[A-Za-z0-9_]+` TO /.test(statement),
    )).toBe(true);
    // MySQL on this host is case-sensitive (lower_case_table_names=0); a
    // lower-cased camelCase grant does not match the table it must create.
    expect(plan.migration.statements.some(statement => statement.includes('`propertyImages`'))).toBe(true);
    expect(plan.migration.statements.some(statement => statement.includes('`propertyimages`'))).toBe(false);
    expect(plan.migration.grantPhase).toBe('before-migrations');
    expect(plan.readOnly.grantPhase).toBe('before-migrations');
    expect(plan.readOnly.statements).toEqual([
      `GRANT SELECT ON \`${target.databaseName.replace(/_/g, '\\_')}\`.* TO '${plan.accounts['read-only']}'@'127.0.0.1'`,
    ]);
    expect(plan.runtime.grantPhase).toBe('after-migrations');
    expect(plan.runtime.requiredMigrationHead).toBe('0223_agent_profile_submission.sql');
    expect(plan.runtime.statements).toHaveLength(243);
    expect(plan.runtime.statements.every(statement => statement.includes(`ON \`${target.databaseName}\`.`))).toBe(true);
    expect(plan.runtime.statements.join('\n')).not.toMatch(/ALL\s+PRIVILEGES|ON\s+\*\.\*/i);
    // Runtime may SELECT the runner ledgers (accepted-head checks in the
    // seed/verify adapters) but never write them.
    for (const ledger of ['sql_migration_history', 'sql_migration_attempts']) {
      const ledgerStatements = plan.runtime.statements.filter(statement => statement.includes(`\`${ledger}\``));
      expect(ledgerStatements).toHaveLength(1);
      expect(ledgerStatements[0]).toMatch(/^GRANT SELECT ON /);
    }
    expect(plan.migration.statements.join('\n')).not.toContain('SESSION_VARIABLES_ADMIN');
    expect(plan.migration.sessionVariablePolicy).toContain('does not require SESSION_VARIABLES_ADMIN');
    expect(plan.planDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(plan.provisioning.executionAuthority).toBe('none');
    expect(plan.provisioning.applicationOrder).toEqual([
      'create-target-specific-migration-and-read-only-accounts',
      'apply-migration-and-read-only-grants',
      'generate-read-only-migration-plan',
      'apply-migrations-through-0223_agent_profile_submission.sql',
      'create-target-specific-runtime-account',
      'apply-runtime-table-grants',
    ]);
  });

  it('blocks disposal when any account, grant, live process, ownership, or secret reference is uncertain', () => {
    const target = binding();
    const plan = buildLocalWorktreeAccountPlan({ root: process.cwd(), target });
    const safe = {
      target, profileVerified: true, schemaExists: true,
      accountInventoryComplete: true, grantInventoryComplete: true, orphanGrantCount: 0,
      processInventoryComplete: true, unknownConsumerPresent: false, credentialInventoryComplete: true,
      roleMembershipPresent: false, proxyRelationshipPresent: false,
      legacySharedGrantPresent: false, unknownGrantPresent: false,
      accounts: (['runtime', 'migration', 'read-only'] as const).map(role => ({
        accountName: plan.accounts[role], host: '127.0.0.1',
        grants: ['GRANT USAGE ON *.*', ...(role === 'runtime' ? plan.runtime.statements : role === 'migration' ? plan.migration.statements : plan.readOnly.statements)],
        liveConnectionCount: 0, referencedOwnershipKeys: [target.ownershipKey],
        credentialVersion: 1, activeCredential: true,
      })),
    };
    const ready = buildLocalWorktreeAccountDisposalPlan({ plan, inventory: safe });
    expect(ready.blocked).toBe(false);
    expect(ready.statements.join('\n')).toContain('REVOKE ALL PRIVILEGES');
    expect(ready.statements.join('\n')).toContain('DROP USER');
    expect(ready.executionAuthority).toBe('none');

    const blocked = buildLocalWorktreeAccountDisposalPlan({
      plan,
      inventory: {
        ...safe,
        legacySharedGrantPresent: true,
        accounts: safe.accounts.map(account => account.accountName === plan.accounts.runtime
          ? { ...account, liveConnectionCount: 1, referencedOwnershipKeys: [target.ownershipKey, 'c'.repeat(24)] }
          : account),
      },
    });
    expect(blocked.blocked).toBe(true);
    expect(blocked.statements).toEqual([]);
    expect(blocked.blockers.join(' ')).toMatch(/legacy shared identity|live connections|another ownership/);
  });

  it('inventories the legacy shared account without treating it as a new per-target identity', async () => {
    const identity = fixtureIdentity('listify-legacy-account-inventory');
    const databaseName = identity.expectedWorktreeDatabase;
    const targetFingerprint = `mysql://127.0.0.1:3307/${databaseName}`;
    const target = binding({
      ownershipKey: identity.ownershipKey,
      worktreePath: identity.worktreePath,
      gitCommonDirectoryFingerprint: identity.gitCommonDirectoryFingerprint,
      databaseName,
      targetFingerprint,
      targetFingerprintHash: sha256(targetFingerprint),
    });
    const plan = buildLocalWorktreeAccountPlan({ root: process.cwd(), target });
    const profileRoot = join(identity.repositoryRoot, 'profiles');
    const credentialRoot = join(identity.repositoryRoot, 'credentials');
    writeWorktreeDatabaseProfile(identity, {}, profileRoot);
    const escapedDatabaseName = databaseName.replace(/_/g, '\\_');
    const siblingLiteralDatabase = databaseName.replace('_', 'x');
    const legacyGrant = `GRANT SELECT, INSERT, UPDATE, DELETE ON \`${escapedDatabaseName}\`.* TO \`listify_app\`@\`127.0.0.1\``;
    const wildcardGrant = 'GRANT SELECT ON `listify\\_wt\\_%`.* TO `wildcard_reader`@`127.0.0.1`';
    const globalGrant = 'GRANT SELECT ON *.* TO `global_reader`@`127.0.0.1`';
    const siblingTableGrant = `GRANT SELECT ON \`${siblingLiteralDatabase}\`.\`properties\` TO \`sibling_table_reader\`@\`127.0.0.1\``;
    const connection = {
      async execute(statement: string) {
        if (statement.includes('information_schema.schemata')) return [[{ schema_name: databaseName }]];
        if (statement.includes('FROM mysql.user')) return [[
          { account_name: 'listify_app', account_host: '127.0.0.1' },
          { account_name: 'wildcard_reader', account_host: '127.0.0.1' },
          { account_name: 'global_reader', account_host: '127.0.0.1' },
          { account_name: 'sibling_table_reader', account_host: '127.0.0.1' },
        ]];
        if (statement.includes('FROM mysql.db')) return [[]];
        if (statement.includes('mysql.global_grants')) return [[]];
        if (statement.includes('mysql.proxies_priv')) return [[]];
        if (statement.includes('information_schema.PROCESSLIST')) return [[]];
        if (statement.includes('mysql.role_edges')) return [[]];
        if (statement.includes('mysql.default_roles')) return [[]];
        throw new Error('unexpected inventory SQL');
      },
      async query(statement: string) {
        if (statement.includes("'listify_app'")) return [[{ grant: legacyGrant }]];
        if (statement.includes("'wildcard_reader'")) return [[{ grant: wildcardGrant }]];
        if (statement.includes("'global_reader'")) return [[{ grant: globalGrant }]];
        if (statement.includes("'sibling_table_reader'")) return [[{ grant: siblingTableGrant }]];
        throw new Error('unexpected inventory SQL');
      },
      async end() {},
    };
    const inventory = await inspectLocalWorktreeAccountInventory({
      connection: connection as any,
      binding: target,
      plan,
      identity,
      profileRoot,
      credentialRoot,
    });
    expect(inventory).toMatchObject({
      profileVerified: true,
      schemaExists: true,
      accountInventoryComplete: true,
      grantInventoryComplete: true,
      processInventoryComplete: true,
      unknownConsumerPresent: false,
      legacySharedGrantPresent: true,
      orphanGrantCount: 0,
      unknownGrantPresent: true,
    });
    expect(inventory.accounts.map(account => account.accountName)).toEqual(
      expect.arrayContaining(['listify_app', 'wildcard_reader', 'global_reader']),
    );
    expect(inventory.accounts.map(account => account.accountName)).not.toContain('sibling_table_reader');
    const disposal = buildLocalWorktreeAccountDisposalPlan({ plan, inventory });
    expect(disposal.blocked).toBe(true);
    expect(disposal.blockers.join(' ')).toContain('legacy shared identity');
    expect(disposal.statements).toEqual([]);
  });

  it('blocks disposal when a user without a direct target grant is connected to the target', async () => {
    const identity = fixtureIdentity('listify-unknown-live-consumer');
    const databaseName = identity.expectedWorktreeDatabase;
    const targetFingerprint = `mysql://127.0.0.1:3307/${databaseName}`;
    const target = binding({
      ownershipKey: identity.ownershipKey,
      worktreePath: identity.worktreePath,
      gitCommonDirectoryFingerprint: identity.gitCommonDirectoryFingerprint,
      databaseName,
      targetFingerprint,
      targetFingerprintHash: sha256(targetFingerprint),
    });
    const plan = buildLocalWorktreeAccountPlan({ root: process.cwd(), target });
    const profileRoot = join(identity.repositoryRoot, 'profiles');
    writeWorktreeDatabaseProfile(identity, {}, profileRoot);
    const accountRows = [
      ...Object.values(plan.accounts).map(accountName => ({ account_name: accountName, account_host: '127.0.0.1' })),
      { account_name: 'unclassified_client', account_host: '127.0.0.1' },
    ];
    const connection = {
      async execute(statement: string) {
        if (statement.includes('information_schema.schemata')) return [[{ schema_name: databaseName }]];
        if (statement.includes('FROM mysql.user')) return [accountRows];
        if (statement.includes('FROM mysql.db')) return [[]];
        if (statement.includes('mysql.global_grants')) return [[]];
        if (statement.includes('mysql.proxies_priv')) return [[]];
        if (statement.includes('information_schema.PROCESSLIST')) return [[{
          account_name: 'unclassified_client', database_name: databaseName,
        }]];
        if (statement.includes('mysql.role_edges')) return [[]];
        if (statement.includes('mysql.default_roles')) return [[]];
        throw new Error('unexpected inventory SQL');
      },
      async query(statement: string) {
        if (statement.startsWith('SHOW GRANTS FOR')) return [[{ grant: 'GRANT USAGE ON *.*' }]];
        throw new Error('unexpected inventory SQL');
      },
      async end() {},
    };
    const inventory = await inspectLocalWorktreeAccountInventory({
      connection: connection as any, binding: target, plan, identity, profileRoot,
      credentialRoot: join(identity.repositoryRoot, 'credentials'),
    });
    const disposal = buildLocalWorktreeAccountDisposalPlan({ plan, inventory });
    expect(inventory.unknownConsumerPresent).toBe(true);
    expect(disposal.blocked).toBe(true);
    expect(disposal.blockers.join(' ')).toContain('unaccounted consumer');
    expect(disposal.statements).toEqual([]);
  });

  it('fails disposal closed when privilege-table rows outlive their MySQL account', async () => {
    const identity = fixtureIdentity('listify-orphan-grant-inventory');
    const databaseName = identity.expectedWorktreeDatabase;
    const targetFingerprint = `mysql://127.0.0.1:3307/${databaseName}`;
    const target = binding({
      ownershipKey: identity.ownershipKey,
      worktreePath: identity.worktreePath,
      gitCommonDirectoryFingerprint: identity.gitCommonDirectoryFingerprint,
      databaseName,
      targetFingerprint,
      targetFingerprintHash: sha256(targetFingerprint),
    });
    const plan = buildLocalWorktreeAccountPlan({ root: process.cwd(), target });
    const profileRoot = join(identity.repositoryRoot, 'profiles');
    writeWorktreeDatabaseProfile(identity, {}, profileRoot);
    const connection = {
      async execute(statement: string) {
        if (statement.includes('information_schema.schemata')) return [[{ schema_name: databaseName }]];
        if (statement.includes('FROM mysql.user')) return [[{ account_name: plan.accounts.runtime, account_host: '127.0.0.1' }]];
        if (statement.includes('FROM mysql.db')) return [[{
          account_name: 'orphaned_user', account_host: '127.0.0.1', database_name: databaseName,
        }]];
        if (statement.includes('mysql.global_grants')) return [[]];
        if (statement.includes('mysql.proxies_priv')) return [[{
          account_name: 'orphaned_proxy', account_host: '127.0.0.1',
        }]];
        if (statement.includes('information_schema.PROCESSLIST')) return [[]];
        if (statement.includes('mysql.role_edges')) return [[]];
        if (statement.includes('mysql.default_roles')) return [[]];
        throw new Error('unexpected inventory SQL');
      },
      async query(statement: string) {
        if (statement.startsWith('SHOW GRANTS FOR')) return [[{ grant: 'GRANT USAGE ON *.*' }]];
        throw new Error('unexpected inventory SQL');
      },
      async end() {},
    };
    const inventory = await inspectLocalWorktreeAccountInventory({
      connection: connection as any, binding: target, plan, identity, profileRoot,
      credentialRoot: join(identity.repositoryRoot, 'credentials'),
    });
    const disposal = buildLocalWorktreeAccountDisposalPlan({ plan, inventory });
    expect(inventory.orphanGrantCount).toBe(2);
    expect(inventory.proxyRelationshipPresent).toBe(true);
    expect(disposal.blocked).toBe(true);
    expect(disposal.blockers.join(' ')).toContain('orphan privilege-table rows');
    expect(disposal.statements).toEqual([]);
  });

  it('keeps secrets outside generated plan output and verifies local-only isolation roots', () => {
    const target = binding();
    const plan = buildLocalWorktreeAccountPlan({ root: process.cwd(), target });
    expect(JSON.stringify(plan)).not.toContain('password');
    expect(JSON.stringify(plan)).not.toContain(homedir());
    expect(localWorktreeCredentialRoot('/tmp/example')).toBe('/tmp/example/.config/property-listify/local-worktree-identities');
  });
});
