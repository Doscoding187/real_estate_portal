import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authorizeDatabaseOperation, expectedDatabaseAcknowledgement } from '../authorization';
import { resolveDatabaseAuthority } from '../context';
import type { AuthoritySqlConnection } from '../connectionAuthority';
import {
  listLocalWorktreeCredentialMetadata,
  type LocalWorktreeCredentialBinding,
  type LocalWorktreeCredentialRole,
} from '../localWorktreeCredentialStore';
import { buildLocalWorktreeAccountPlan } from '../localWorktreeAccountPlan';
import { provisionLocalWorktreeAccountRoles } from '../localWorktreeAccountProvisioning';
import { deriveGitWorktreeIdentity } from '../worktreeIdentity';
import { writeWorktreeDatabaseProfile } from '../worktreeProfile';
import type { GitWorktreeIdentity } from '../types';

const roots: string[] = [];

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function fixtureIdentity(): GitWorktreeIdentity {
  const root = mkdtempSync(join(tmpdir(), 'listify-role-provision-'));
  roots.push(root);
  const common = join(root, '.git-common');
  const worktree = join(root, 'checkout');
  mkdirSync(common);
  mkdirSync(worktree);
  return deriveGitWorktreeIdentity({
    repositoryRoot: worktree,
    gitCommonDirectory: common,
    worktreePath: worktree,
    branch: 'main',
    head: 'a'.repeat(40),
    originMainHead: 'a'.repeat(40),
    upstream: 'origin/main',
    registered: true,
    clean: true,
  });
}

function bindingFor(identity: GitWorktreeIdentity): LocalWorktreeCredentialBinding {
  const targetFingerprint = `mysql://127.0.0.1:3307/${identity.expectedWorktreeDatabase}`;
  return {
    ownershipKey: identity.ownershipKey,
    worktreePath: identity.worktreePath,
    gitCommonDirectoryFingerprint: identity.gitCommonDirectoryFingerprint,
    databaseName: identity.expectedWorktreeDatabase,
    host: '127.0.0.1',
    port: '3307',
    targetFingerprint,
    targetFingerprintHash: sha256(targetFingerprint),
  };
}

function contextFor(identity: GitWorktreeIdentity, binding: LocalWorktreeCredentialBinding) {
  const authority = resolveDatabaseAuthority({
    operation: 'database-identity-provision',
    cwd: identity.worktreePath,
    gitIdentity: identity,
    explicitDatabaseUrl: binding.targetFingerprint,
    credentialClass: 'lifecycle-admin',
    processEnv: { NODE_ENV: 'development', APP_ENV: 'development' },
  });
  const decision = authorizeDatabaseOperation(authority, {
    root: process.cwd(),
    acknowledgement: expectedDatabaseAcknowledgement(authority.context),
  });
  return { authority, decision };
}

function resultRows<T extends Record<string, unknown>>(rows: T[]): [T[], []] {
  return [rows, []];
}

class FreshTargetConnection implements AuthoritySqlConnection {
  readonly executed: string[] = [];
  readonly queried: string[] = [];
  readonly accounts = new Set<string>();

  constructor(
    private readonly databaseName: string,
    private readonly version = '8.0.46',
  ) {}

  async execute(statement: string, values: readonly unknown[] = []): Promise<unknown> {
    this.executed.push(statement);
    if (statement.startsWith('SELECT SCHEMA_NAME AS schema_name')) {
      return resultRows([{ schema_name: String(values[0]) }]);
    }
    if (statement === 'SELECT DATABASE() AS selected_database') {
      return resultRows([{ selected_database: this.databaseName }]);
    }
    if (statement.startsWith('SELECT TABLE_NAME AS object_name')) return resultRows([]);
    if (statement.startsWith('SELECT User AS account_name, Host AS account_host FROM mysql.user')) return resultRows([]);
    if (statement.startsWith('SELECT User AS account_name, Host AS account_host FROM mysql.db')) return resultRows([]);
    if (statement.startsWith('SELECT USER AS account_name, HOST AS account_host FROM mysql.global_grants')) return resultRows([]);
    if (statement.startsWith('SELECT User AS account_name, Host AS account_host FROM mysql.proxies_priv')) return resultRows([]);
    if (statement.startsWith('SELECT FROM_USER AS role_name')) return resultRows([]);
    if (statement.startsWith('SELECT USER AS account_name FROM information_schema.PROCESSLIST')) return resultRows([]);
    if (statement.startsWith('GRANT ')) return resultRows([]);
    if (/^USE\s/i.test(statement)) {
      throw Object.assign(new Error('This command is not supported in the prepared statement protocol yet'), { code: 'ER_UNSUPPORTED_PS', errno: 1295 });
    }
    throw new Error(`Unexpected test SQL: ${statement}`);
  }

  async query(statement: string): Promise<unknown> {
    this.queried.push(statement);
    if (statement === 'SELECT VERSION() AS version') {
      return resultRows([{ version: this.version }]);
    }
    if (/^USE `listify_wt_[a-z0-9_]+_[a-f0-9]{12}`$/.test(statement)) return resultRows([]);
    const match = statement.match(/^CREATE USER '([a-z0-9_]+)'@'127\.0\.0\.1' IDENTIFIED BY RANDOM PASSWORD$/);
    if (!match) throw new Error(`Unexpected test SQL: ${statement}`);
    this.accounts.add(match[1]);
    return resultRows([{
      user: match[1],
      host: '127.0.0.1',
      'generated password': `server-generated-${match[1]}-test-secret`,
    }]);
  }

  async end(): Promise<void> {}
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
});

describe('digest-bound local worktree role provisioning', () => {
  it('creates only migration/read-only roles before migrations and keeps runtime uncreated', async () => {
    const identity = fixtureIdentity();
    const target = bindingFor(identity);
    const profileRoot = join(identity.repositoryRoot, 'profiles');
    const credentialRoot = join(identity.repositoryRoot, 'credentials');
    writeWorktreeDatabaseProfile(identity, {}, profileRoot);
    const plan = buildLocalWorktreeAccountPlan({ root: process.cwd(), target });
    const { authority, decision } = contextFor(identity, target);
    const connection = new FreshTargetConnection(target.databaseName);
    const verified: LocalWorktreeCredentialRole[] = [];

    const result = await provisionLocalWorktreeAccountRoles({
      authority,
      decision,
      connection,
      identity,
      binding: target,
      plan,
      approvedPlanDigest: plan.planDigest,
      phase: 'pre-migration',
      root: process.cwd(),
      profileRoot,
      credentialRoot,
      verifyRole: async ({ accountName, role, password }) => {
        expect(password).toContain(`server-generated-${accountName}`);
        verified.push(role);
        const statements = role === 'migration'
          ? plan.migration.statements
          : plan.readOnly.statements;
        return {
          currentUser: `${accountName}@127.0.0.1`,
          selectedDatabase: target.databaseName,
          grants: [`GRANT USAGE ON *.* TO '${accountName}'@'127.0.0.1'`, ...statements],
        };
      },
    });

    expect(result).toMatchObject({
      phase: 'pre-migration',
      targetFingerprintHash: target.targetFingerprintHash,
      ownershipKey: target.ownershipKey,
      planDigest: plan.planDigest,
      createdRoles: ['migration', 'read-only'],
      grantedRoles: ['migration', 'read-only'],
      activatedRoles: ['migration', 'read-only'],
      physicalMigrationHead: null,
    });
    expect(connection.queried.filter(statement => statement.startsWith('CREATE USER'))).toHaveLength(2);
    expect(connection.queried.filter(statement => statement.startsWith('CREATE USER')).join('\n')).not.toContain(plan.accounts.runtime);
    expect(connection.executed.join('\n')).not.toContain(plan.accounts.runtime);
    expect(verified).toEqual(['migration', 'read-only']);
    const stored = listLocalWorktreeCredentialMetadata(target, credentialRoot);
    expect(stored.map(item => [item.role, item.active])).toEqual([
      ['migration', true],
      ['read-only', true],
    ]);
    expect(stored.every(item => item.rolePlanDigest === plan.planDigest)).toBe(true);
    expect(stored.find(item => item.role === 'migration')?.grantPlanDigest).toBe(plan.migration.grantDigest);
    expect(stored.find(item => item.role === 'read-only')?.grantPlanDigest).toBe(plan.readOnly.grantDigest);
    expect(JSON.stringify(result)).not.toContain('test-secret');
  });

  it('selects the target schema over the text protocol', async () => {
    const identity = fixtureIdentity();
    const target = bindingFor(identity);
    const profileRoot = join(identity.repositoryRoot, 'profiles');
    const credentialRoot = join(identity.repositoryRoot, 'credentials');
    writeWorktreeDatabaseProfile(identity, {}, profileRoot);
    const plan = buildLocalWorktreeAccountPlan({ root: process.cwd(), target });
    const { authority, decision } = contextFor(identity, target);
    const connection = new FreshTargetConnection(target.databaseName);

    await provisionLocalWorktreeAccountRoles({
      authority,
      decision,
      connection,
      identity,
      binding: target,
      plan,
      approvedPlanDigest: plan.planDigest,
      phase: 'pre-migration',
      root: process.cwd(),
      profileRoot,
      credentialRoot,
      verifyRole: async ({ accountName, role }) => {
        const statements = role === 'migration'
          ? plan.migration.statements
          : plan.readOnly.statements;
        return {
          currentUser: `${accountName}@127.0.0.1`,
          selectedDatabase: target.databaseName,
          grants: [`GRANT USAGE ON *.* TO '${accountName}'@'127.0.0.1'`, ...statements],
        };
      },
    });

    expect(connection.queried).toContain(`USE \`${target.databaseName}\``);
    expect(connection.executed.filter(statement => /^USE\s/i.test(statement))).toEqual([]);
  });

  it('refuses a stale plan digest before opening a provisioning SQL path', async () => {
    const identity = fixtureIdentity();
    const target = bindingFor(identity);
    const profileRoot = join(identity.repositoryRoot, 'profiles');
    writeWorktreeDatabaseProfile(identity, {}, profileRoot);
    const plan = buildLocalWorktreeAccountPlan({ root: process.cwd(), target });
    const { authority, decision } = contextFor(identity, target);
    const connection = new FreshTargetConnection(target.databaseName);

    await expect(provisionLocalWorktreeAccountRoles({
      authority,
      decision,
      connection,
      identity,
      binding: target,
      plan,
      approvedPlanDigest: '0'.repeat(64),
      phase: 'pre-migration',
      profileRoot,
      credentialRoot: join(identity.repositoryRoot, 'credentials'),
      verifyRole: vi.fn(),
    })).rejects.toThrow('reviewed plan binding differs');
    expect(connection.executed).toEqual([]);
    expect(connection.queried).toEqual([]);
  });

  it('refuses MySQL versions without server-generated password support before creating accounts', async () => {
    const identity = fixtureIdentity();
    const target = bindingFor(identity);
    const profileRoot = join(identity.repositoryRoot, 'profiles');
    writeWorktreeDatabaseProfile(identity, {}, profileRoot);
    const plan = buildLocalWorktreeAccountPlan({ root: process.cwd(), target });
    const { authority, decision } = contextFor(identity, target);
    const connection = new FreshTargetConnection(target.databaseName, '8.0.17');

    await expect(provisionLocalWorktreeAccountRoles({
      authority,
      decision,
      connection,
      identity,
      binding: target,
      plan,
      approvedPlanDigest: plan.planDigest,
      phase: 'pre-migration',
      profileRoot,
      credentialRoot: join(identity.repositoryRoot, 'credentials'),
      verifyRole: vi.fn(),
    })).rejects.toThrow('MySQL 8.0.18 or newer is required');
    expect(connection.queried.filter(statement => statement.startsWith('CREATE USER'))).toEqual([]);
  });

  it('rejects production, shared, test, or sibling targets before account creation', async () => {
    const identity = fixtureIdentity();
    const target = bindingFor(identity);
    const { authority, decision } = contextFor(identity, target);
    const profileRoot = join(identity.repositoryRoot, 'profiles');
    writeWorktreeDatabaseProfile(identity, {}, profileRoot);
    const plan = buildLocalWorktreeAccountPlan({ root: process.cwd(), target });
    const connection = new FreshTargetConnection(target.databaseName);

    await expect(provisionLocalWorktreeAccountRoles({
      authority,
      decision,
      connection,
      identity,
      binding: { ...target, databaseName: 'listify_local' },
      plan,
      approvedPlanDigest: plan.planDigest,
      phase: 'pre-migration',
      profileRoot,
      credentialRoot: join(identity.repositoryRoot, 'credentials'),
      verifyRole: vi.fn(),
    })).rejects.toThrow('exact registered worktree, database target, or reviewed plan binding differs');
    expect(connection.executed).toEqual([]);
    expect(connection.queried).toEqual([]);
  });
});
