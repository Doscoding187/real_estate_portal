import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authorizeDatabaseOperation } from '../authorization';
import {
  assertLocalAccountInventoryReadStatement,
  type AuthoritySqlConnection,
} from '../connectionAuthority';
import { resolveDatabaseAuthority } from '../context';
import { deriveLocalWorktreeAccountName } from '../localWorktreeCredentialStore';
import {
  assertLocalWorktreeIdentityPreflightBinding,
  deriveLocalWorktreeIdentityPreflightTarget,
  inspectLocalWorktreeIdentityPreflight,
  type IdentityPreflightExpectation,
} from '../localWorktreeIdentityPreflight';
import { deriveGitWorktreeIdentity } from '../worktreeIdentity';
import { writeWorktreeDatabaseProfile } from '../worktreeProfile';
import type { GitWorktreeIdentity } from '../types';

const roots: string[] = [];
const SECRET_SENTINEL = 'never-print-this-diagnostic-secret';
const PRIVATE_PATH_SENTINEL = '/private/credential/path/never-print';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function fixtureIdentity(): GitWorktreeIdentity {
  const root = mkdtempSync(join(tmpdir(), 'listify-identity-preflight-'));
  roots.push(root);
  const common = join(root, '.git-common');
  const worktree = join(root, 'worktree');
  mkdirSync(common);
  mkdirSync(worktree);
  return deriveGitWorktreeIdentity({
    repositoryRoot: worktree,
    gitCommonDirectory: common,
    worktreePath: worktree,
    branch: 'feat/identity-preflight-test',
    head: 'a'.repeat(40),
    originMainHead: 'b'.repeat(40),
    upstream: 'origin/main',
    registered: true,
    clean: true,
  });
}

type Setup = {
  identity: GitWorktreeIdentity;
  profileRoot: string;
  expected: IdentityPreflightExpectation;
  authority: ReturnType<typeof resolveDatabaseAuthority>;
  decision: ReturnType<typeof authorizeDatabaseOperation>;
};

function setup(): Setup {
  const identity = fixtureIdentity();
  const profileRoot = join(identity.repositoryRoot, 'profiles');
  const targetFingerprint = `mysql://127.0.0.1:3307/${identity.expectedWorktreeDatabase}`;
  const expected = {
    databaseName: identity.expectedWorktreeDatabase,
    ownershipKey: identity.ownershipKey,
    targetFingerprint,
    targetFingerprintHash: sha256(targetFingerprint),
  };
  writeWorktreeDatabaseProfile(identity, {}, profileRoot);
  const authority = resolveDatabaseAuthority({
    operation: 'database-identity-inventory',
    cwd: identity.worktreePath,
    gitIdentity: identity,
    explicitDatabaseUrl: targetFingerprint,
    credentialClass: 'lifecycle-admin',
    processEnv: { NODE_ENV: 'development', APP_ENV: 'development' },
    profileRoot,
  });
  const decision = authorizeDatabaseOperation(authority, { root: process.cwd() });
  return { identity, profileRoot, expected, authority, decision };
}

type QueryOverrides = (statement: string, values: readonly unknown[]) => unknown | Promise<unknown>;

function fakeConnection(overrides: QueryOverrides = () => []): AuthoritySqlConnection & {
  query: ReturnType<typeof vi.fn>;
  execute: ReturnType<typeof vi.fn>;
} {
  return {
    query: vi.fn(async (statement: string, values: readonly unknown[] = []) => {
      assertLocalAccountInventoryReadStatement(statement);
      return overrides(statement, values);
    }),
    execute: vi.fn(async () => {
      throw new Error('execute must not be used by identity preflight');
    }),
    end: vi.fn(async () => undefined),
  };
}

function emptyInventory(statement: string, target: string): unknown[] {
  if (statement.startsWith('SELECT SCHEMA_NAME')) return [{ schema_name: target }];
  if (statement.startsWith('SELECT COUNT(*)')) return [{ object_count: 0 }];
  if (statement.startsWith('SELECT VERSION()')) {
    return [{ server_version: '8.0.46', version_comment: 'MySQL Community Server' }];
  }
  if (statement.startsWith('SHOW GLOBAL VARIABLES')) {
    return [
      'check_proxy_users',
      'mysql_native_password_proxy_users',
      'sha256_password_proxy_users',
      'default_authentication_plugin',
      'authentication_policy',
    ].map(name => ({ Variable_name: name, Value: 'OFF' }));
  }
  return [];
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
});

describe('read-only local worktree identity preflight', () => {
  it('requires the exact target, registered owner, and fingerprint before issuing SQL', async () => {
    const context = setup();
    const connection = fakeConnection();
    expect(
      deriveLocalWorktreeIdentityPreflightTarget({
        identity: context.identity,
        expected: context.expected,
        profileRoot: context.profileRoot,
      }),
    ).toBe(context.expected.targetFingerprint);
    expect(() =>
      deriveLocalWorktreeIdentityPreflightTarget({
        identity: context.identity,
        expected: {
          ...context.expected,
          databaseName: 'listify_local',
          targetFingerprint: 'mysql://127.0.0.1:3307/listify_local',
          targetFingerprintHash: sha256('mysql://127.0.0.1:3307/listify_local'),
        },
        profileRoot: context.profileRoot,
      }),
    ).toThrow('exact registered target, owner, and fingerprint binding differs');
    expect(() =>
      deriveLocalWorktreeIdentityPreflightTarget({
        identity: context.identity,
        expected: context.expected,
        profileRoot: join(context.profileRoot, 'missing-profile-root'),
      }),
    ).toThrow('matching Authority ownership profile is unavailable');

    const mismatchCases: IdentityPreflightExpectation[] = [
      { ...context.expected, databaseName: 'listify_wt_other_0123456789ab' },
      { ...context.expected, ownershipKey: 'f'.repeat(24) },
      {
        ...context.expected,
        targetFingerprint: 'mysql://127.0.0.1:3307/listify_wt_other_0123456789ab',
      },
      { ...context.expected, targetFingerprintHash: 'e'.repeat(64) },
    ];

    for (const expected of mismatchCases) {
      await expect(
        inspectLocalWorktreeIdentityPreflight({
          authority: context.authority,
          decision: context.decision,
          connection,
          expected,
          profileRoot: context.profileRoot,
        }),
      ).rejects.toThrow('exact registered target, owner, and fingerprint binding differs');
    }

    expect(connection.query).not.toHaveBeenCalled();
    expect(() =>
      assertLocalWorktreeIdentityPreflightBinding({
        authority: context.authority,
        expected: {} as IdentityPreflightExpectation,
        profileRoot: context.profileRoot,
      }),
    ).toThrow('exact registered target, owner, and fingerprint binding differs');
  });

  it.each([
    ['8.4.7', '', 'verified'],
    ['8.4.13.1', '', 'verified'],
    ['8.4.13-1.el9', 'authentication_policy', 'unverified'],
    ['8.4.13', 'mysql_native_password_proxy_users', 'unverified'],
    ['8.0.46', '', 'unverified'],
    ['8.4.7-TiDB', '', 'unverified'],
    ['8.40.1', '', 'unverified'],
    ['', '', 'unverified'],
  ])('audits version %s with additional missing variable "%s"', async (version, missing, status) => {
    const context = setup();
    const connection = fakeConnection(statement => {
      if (statement.startsWith('SELECT VERSION()')) {
        return [{ server_version: version, version_comment: 'MySQL Community Server' }];
      }
      const rows = emptyInventory(statement, context.expected.databaseName);
      if (!statement.startsWith('SHOW GLOBAL VARIABLES')) return rows;
      return rows.filter(row => {
        const { Variable_name: name } = row as { Variable_name: string };
        return name !== 'default_authentication_plugin' && name !== missing;
      });
    });
    const report = await inspectLocalWorktreeIdentityPreflight({
      authority: context.authority,
      decision: context.decision,
      connection,
      expected: context.expected,
      profileRoot: context.profileRoot,
    });
    expect(report.status).toBe(status);
    expect(report.server.authenticationVariablesMissing).toEqual(
      status === 'verified' ? [] : [missing || 'default_authentication_plugin'],
    );
    expect(report.executionAuthority).toBe('none');
    expect(connection.execute).not.toHaveBeenCalled();
  });

  it('reports an existing empty schema accurately and returns no execution authority', async () => {
    const context = setup();
    const connection = fakeConnection(statement =>
      emptyInventory(statement, context.expected.databaseName),
    );
    const report = await inspectLocalWorktreeIdentityPreflight({
      authority: context.authority,
      decision: context.decision,
      connection,
      expected: context.expected,
      profileRoot: context.profileRoot,
    });

    expect(report).toMatchObject({
      executionAuthority: 'none',
      status: 'verified',
      target: {
        databaseName: context.expected.databaseName,
        ownershipKey: context.identity.ownershipKey,
        targetFingerprintHash: context.expected.targetFingerprintHash,
        profileVerified: true,
        registeredWorktree: true,
      },
      schema: {
        status: 'verified',
        exists: true,
        empty: true,
        counts: { tables: 0, views: 0, procedures: 0, functions: 0, triggers: 0, events: 0 },
      },
      accountMetadata: { status: 'verified' },
      server: {
        versionStatus: 'verified',
        version: '8.0.46',
        authenticationVariablesStatus: 'verified',
        authenticationVariablesMissing: [],
      },
    });
    expect(connection.execute).not.toHaveBeenCalled();
    expect(
      connection.query.mock.calls.every(([statement]) =>
        /^(SELECT|SHOW)\b/i.test(statement.trim()),
      ),
    ).toBe(true);
  });

  it('marks missing expected proxy or authentication variables unverified', async () => {
    const context = setup();
    const connection = fakeConnection(statement => {
      const base = emptyInventory(statement, context.expected.databaseName);
      if (statement.startsWith('SHOW GLOBAL VARIABLES')) {
        return [{ Variable_name: 'check_proxy_users', Value: 'OFF' }];
      }
      return base;
    });
    const report = await inspectLocalWorktreeIdentityPreflight({
      authority: context.authority,
      decision: context.decision,
      connection,
      expected: context.expected,
      profileRoot: context.profileRoot,
    });

    expect(report.server.authenticationVariablesStatus).toBe('unverified');
    expect(report.server.authenticationVariablesMissing).toContain('authentication_policy');
    expect(report.status).toBe('unverified');
  });

  it('reports schema objects and planned account or privilege metadata as conflicts', async () => {
    const context = setup();
    const connection = fakeConnection((statement, values) => {
      const base = emptyInventory(statement, context.expected.databaseName);
      if (
        statement ===
        'SELECT TABLE_TYPE AS object_type, COUNT(*) AS object_count FROM information_schema.tables WHERE TABLE_SCHEMA = ? GROUP BY TABLE_TYPE'
      ) {
        return [{ object_type: 'BASE TABLE', object_count: 2 }];
      }
      if (statement.startsWith('SELECT User AS account_name, Host AS account_host, plugin')) {
        return [
          {
            account_name: values[0],
            account_host: '127.0.0.1',
            authentication_plugin: 'caching_sha2_password',
          },
        ];
      }
      if (statement.startsWith("SELECT 'mysql.db'")) {
        return [
          {
            source_table: 'mysql.db',
            account_name: values[0],
            account_host: '127.0.0.1',
            database_name: context.expected.databaseName,
            object_name: '*',
          },
        ];
      }
      if (statement.startsWith('SELECT FROM_USER AS role_name')) {
        return [
          {
            role_name: values[0],
            role_host: '127.0.0.1',
            member_name: 'some_role_member',
            member_host: 'localhost',
          },
        ];
      }
      if (statement.startsWith('SELECT USER AS account_name, HOST AS client_host')) {
        return [
          {
            account_name: values[1],
            client_host: '127.0.0.1:54210',
            database_name: context.expected.databaseName,
            command: 'Sleep',
          },
        ];
      }
      return base;
    });
    const report = await inspectLocalWorktreeIdentityPreflight({
      authority: context.authority,
      decision: context.decision,
      connection,
      expected: context.expected,
      profileRoot: context.profileRoot,
    });

    expect(report.status).toBe('conflicting');
    expect(report.schema).toMatchObject({
      status: 'conflicting',
      empty: false,
      counts: { tables: 2 },
    });
    expect(report.accountMetadata).toMatchObject({
      status: 'conflicting',
      accounts: [{ accountName: report.plannedAccounts.runtime, accountHost: '127.0.0.1' }],
      privilegeRows: [{ sourceTable: 'mysql.db', accountName: report.plannedAccounts.runtime }],
      roleRows: [{ roleName: report.plannedAccounts.runtime, memberName: 'some_role_member' }],
      liveConnections: [{ accountName: report.plannedAccounts.migration, command: 'Sleep' }],
    });
  });

  it('includes full proxy fields and distinguishes root administration from a planned mapping', async () => {
    const context = setup();
    const plannedRuntimeAccount = deriveLocalWorktreeAccountName(
      {
        ownershipKey: context.identity.ownershipKey,
        worktreePath: context.identity.worktreePath,
        gitCommonDirectoryFingerprint: context.identity.gitCommonDirectoryFingerprint,
        databaseName: context.expected.databaseName,
        host: '127.0.0.1',
        port: '3307',
        targetFingerprint: context.expected.targetFingerprint,
        targetFingerprintHash: context.expected.targetFingerprintHash,
      },
      'runtime',
    );
    const connection = fakeConnection(statement => {
      const base = emptyInventory(statement, context.expected.databaseName);
      if (statement.startsWith('SELECT User AS grantee_user')) {
        return [
          {
            grantee_user: 'root',
            grantee_host: 'localhost',
            proxied_user: '',
            proxied_host: '',
            delegation_capability: 'Y',
            grantor: 'boot@',
            granted_at: '2026-12-01 12:00:00',
          },
          {
            grantee_user: 'proxy-user',
            grantee_host: 'localhost',
            proxied_user: plannedRuntimeAccount,
            proxied_host: '127.0.0.1',
            delegation_capability: 'N',
            grantor: 'root@localhost',
            granted_at: '2026-12-02 12:00:00',
          },
        ];
      }
      return base;
    });
    const report = await inspectLocalWorktreeIdentityPreflight({
      authority: context.authority,
      decision: context.decision,
      connection,
      expected: context.expected,
      profileRoot: context.profileRoot,
    });

    expect(report.accountMetadata.proxyRows).toEqual([
      {
        granteeUser: 'root',
        granteeHost: 'localhost',
        proxiedUser: '',
        proxiedHost: '',
        delegationCapability: true,
        grantor: 'boot@',
        grantedAt: '2026-12-01 12:00:00',
        relevance: 'server-admin-delegation',
      },
      {
        granteeUser: 'proxy-user',
        granteeHost: 'localhost',
        proxiedUser: plannedRuntimeAccount,
        proxiedHost: '127.0.0.1',
        delegationCapability: false,
        grantor: 'root@localhost',
        grantedAt: '2026-12-02 12:00:00',
        relevance: 'planned-proxied-account',
      },
    ]);
    expect(report.accountMetadata.status).toBe('conflicting');
  });

  it('reports the standard root proxy-delegation capability without treating it as a planned account conflict', async () => {
    const context = setup();
    const connection = fakeConnection(statement => {
      const base = emptyInventory(statement, context.expected.databaseName);
      if (statement.startsWith('SELECT User AS grantee_user')) {
        return [
          {
            grantee_user: 'root',
            grantee_host: 'localhost',
            proxied_user: '',
            proxied_host: '',
            delegation_capability: 'Y',
            grantor: 'boot@',
            granted_at: '2026-08-04 18:50:51',
          },
        ];
      }
      return base;
    });
    const report = await inspectLocalWorktreeIdentityPreflight({
      authority: context.authority,
      decision: context.decision,
      connection,
      expected: context.expected,
      profileRoot: context.profileRoot,
    });

    expect(report.status).toBe('verified');
    expect(report.accountMetadata.status).toBe('verified');
    expect(report.accountMetadata.proxyRows).toEqual([
      {
        granteeUser: 'root',
        granteeHost: 'localhost',
        proxiedUser: '',
        proxiedHost: '',
        delegationCapability: true,
        grantor: 'boot@',
        grantedAt: '2026-08-04 18:50:51',
        relevance: 'server-admin-delegation',
      },
    ]);
    expect(
      report.findings.find(finding => finding.check === 'planned-account-metadata')?.summary,
    ).toContain('standard root proxy-delegation capability is recorded separately');
  });

  it('executes only allowlisted read statements and rejects mutation SQL', async () => {
    const context = setup();
    const connection = fakeConnection(statement =>
      emptyInventory(statement, context.expected.databaseName),
    );
    await inspectLocalWorktreeIdentityPreflight({
      authority: context.authority,
      decision: context.decision,
      connection,
      expected: context.expected,
      profileRoot: context.profileRoot,
    });
    expect(connection.query).toHaveBeenCalled();
    expect(connection.execute).not.toHaveBeenCalled();
    for (const [statement] of connection.query.mock.calls) {
      expect(() => assertLocalAccountInventoryReadStatement(statement)).not.toThrow();
      expect(statement.trim()).toMatch(/^(SELECT|SHOW)\b/i);
    }
    for (const mutation of [
      'CREATE USER x IDENTIFIED BY RANDOM PASSWORD',
      'ALTER USER x IDENTIFIED BY "secret"',
      'DROP USER x',
      'GRANT SELECT ON db.* TO x',
      'REVOKE SELECT ON db.* FROM x',
      'UPDATE mysql.user SET plugin = "x"',
    ]) {
      expect(() => assertLocalAccountInventoryReadStatement(mutation)).toThrow(
        'outside the read-only inventory allowlist',
      );
    }
  });

  it('redacts unexpected secrets and private paths and contains no provisioning entry point', async () => {
    const context = setup();
    const connection = fakeConnection((statement, values) => {
      const base = emptyInventory(statement, context.expected.databaseName);
      if (statement.startsWith('SELECT User AS account_name, Host AS account_host, plugin')) {
        return [
          {
            account_name: values[2],
            account_host: '127.0.0.1',
            authentication_plugin: 'caching_sha2_password',
            authentication_string: SECRET_SENTINEL,
            password: SECRET_SENTINEL,
            credentialPath: PRIVATE_PATH_SENTINEL,
          },
        ];
      }
      if (statement.startsWith('SELECT USER AS account_name, HOST AS account_host, PRIV')) {
        throw new Error(`${SECRET_SENTINEL} ${PRIVATE_PATH_SENTINEL}`);
      }
      return base;
    });
    const report = await inspectLocalWorktreeIdentityPreflight({
      authority: context.authority,
      decision: context.decision,
      connection,
      expected: context.expected,
      profileRoot: context.profileRoot,
    });
    const rendered = JSON.stringify(report);
    expect(rendered).not.toContain(SECRET_SENTINEL);
    expect(rendered).not.toContain(PRIVATE_PATH_SENTINEL);
    expect(report.status).toBe('unverified');
    expect(report.accountMetadata.accounts[0]).not.toHaveProperty('authentication_string');
    expect(report.accountMetadata.accounts[0]).not.toHaveProperty('credentialPath');

    const source = readFileSync(
      new URL('../localWorktreeIdentityPreflight.ts', import.meta.url),
      'utf8',
    );
    expect(source).not.toContain("from './lifecycle'");
    expect(source).not.toMatch(
      /provisionLocalWorktreeAccountRoles|CREATE USER|ALTER USER|DROP USER|\bGRANT\s|\bREVOKE\s|\.execute\s*\(/i,
    );
  });
});
