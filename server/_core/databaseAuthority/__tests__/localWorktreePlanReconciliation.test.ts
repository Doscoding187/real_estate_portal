import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authorizeDatabaseOperation, expectedDatabaseAcknowledgement } from '../authorization';
import { resolveDatabaseAuthority } from '../context';
import type { AuthoritySqlConnection } from '../connectionAuthority';
import {
  activateLocalWorktreeCredentialVersion,
  deriveLocalWorktreeAccountName,
  inspectActiveLocalWorktreeCredentialPlanBinding,
  listLocalWorktreeCredentialMetadata,
  localWorktreeCredentialDirectoryExists,
  prepareLocalWorktreeCredentialDirectory,
  readActiveLocalWorktreeCredentialUrl,
  storeProvisionedLocalWorktreeCredential,
  type LocalWorktreeCredentialBinding,
  type LocalWorktreeCredentialRole,
} from '../localWorktreeCredentialStore';
import {
  buildLocalWorktreeAccountPlan,
  type LocalWorktreeAccountPlan,
} from '../localWorktreeAccountPlan';
import {
  provisionLocalWorktreeAccountRoles,
  reconcileLocalWorktreeCredentialPlanBindings,
  type LocalProvisionedRoleEvidence,
  type LocalWorktreeProvisioningBaseInput,
} from '../localWorktreeAccountProvisioning';
import { deriveGitWorktreeIdentity } from '../worktreeIdentity';
import { writeWorktreeDatabaseProfile } from '../worktreeProfile';
import type { GitWorktreeIdentity } from '../types';

const roots: string[] = [];

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function fixtureIdentity(): GitWorktreeIdentity {
  const root = mkdtempSync(join(tmpdir(), 'listify-plan-reconcile-'));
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

function clonePlan(
  plan: LocalWorktreeAccountPlan,
  mutate: (binding: Record<string, any>) => void = () => undefined,
): LocalWorktreeAccountPlan {
  const { planDigest: _planDigest, ...rest } = plan;
  const binding = JSON.parse(JSON.stringify(rest));
  mutate(binding);
  return Object.freeze({
    ...binding,
    planDigest: sha256(JSON.stringify(binding)),
  }) as LocalWorktreeAccountPlan;
}

function priorEquivalentPlan(plan: LocalWorktreeAccountPlan): LocalWorktreeAccountPlan {
  return clonePlan(plan, binding => {
    binding.canonicalModel.structuralDigest = 'f'.repeat(64);
    binding.migration.grantSourceDigests['server/_core/databaseAuthority/localWorktreeAccountPlan.ts'] =
      'e'.repeat(64);
  });
}

function grantDigestFor(plan: LocalWorktreeAccountPlan, role: LocalWorktreeCredentialRole): string {
  return role === 'runtime'
    ? plan.runtime.grantDigest
    : role === 'migration'
      ? plan.migration.grantDigest
      : plan.readOnly.grantDigest;
}

function grantsFor(plan: LocalWorktreeAccountPlan, role: LocalWorktreeCredentialRole, accountName: string) {
  const statements =
    role === 'runtime'
      ? plan.runtime.statements
      : role === 'migration'
        ? plan.migration.statements
        : plan.readOnly.statements;
  return [`GRANT USAGE ON *.* TO '${accountName}'@'127.0.0.1'`, ...statements];
}

function seedInitialRoles(input: {
  target: LocalWorktreeCredentialBinding;
  credentialRoot: string;
  plan: LocalWorktreeAccountPlan;
  rolePlanDigest: string;
}) {
  const { target, credentialRoot, plan, rolePlanDigest } = input;
  prepareLocalWorktreeCredentialDirectory(target, credentialRoot);
  for (const role of ['migration', 'read-only'] as const) {
    const accountName = plan.accounts[role];
    const grantPlanDigest = grantDigestFor(plan, role);
    const secret = `server-generated-${role}-fixture-secret-1234`;
    storeProvisionedLocalWorktreeCredential(target, role, 1, secret, credentialRoot, {
      rolePlanDigest,
      grantPlanDigest,
    });
    activateLocalWorktreeCredentialVersion(target, role, 1, {
      currentUser: `${accountName}@127.0.0.1`,
      selectedDatabase: target.databaseName,
      grantPlanDigest,
      observedGrantDigest: grantPlanDigest,
      rolePlanDigest,
    }, credentialRoot);
  }
}

function resultRows<T extends Record<string, unknown>>(rows: T[]): [T[], []] {
  return [rows, []];
}

class ReconciliationConnection implements AuthoritySqlConnection {
  readonly executed: Array<{ statement: string; values: readonly unknown[] }> = [];
  readonly queried: string[] = [];
  locked = false;
  proxyRelations = 0;
  existingAccounts = new Set<string>();

  constructor(private readonly databaseName: string) {}

  async execute(statement: string, values: readonly unknown[] = []): Promise<unknown> {
    this.executed.push({ statement, values });
    if (statement.startsWith('SELECT SCHEMA_NAME AS schema_name')) {
      return resultRows([{ schema_name: String(values[0]) }]);
    }
    if (statement === 'SELECT DATABASE() AS selected_database') {
      return resultRows([{ selected_database: this.databaseName }]);
    }
    if (statement.startsWith('SELECT plugin AS authentication_plugin')) {
      return resultRows([{
        authentication_plugin: 'caching_sha2_password',
        account_locked: this.locked ? 'Y' : 'N',
        password_expired: 'N',
      }]);
    }
    if (statement.includes('COUNT(*) AS relation_count FROM mysql.proxies_priv')) {
      return resultRows([{ relation_count: this.proxyRelations }]);
    }
    if (statement.includes('COUNT(*) AS relation_count')) {
      return resultRows([{ relation_count: 0 }]);
    }
    if (statement.startsWith('SELECT User AS account_name, Host AS account_host FROM mysql.user WHERE User IN')) {
      const names = values.map(String);
      return resultRows(
        names.filter(name => this.existingAccounts.has(name)).map(accountName => ({
          account_name: accountName,
          account_host: '127.0.0.1',
        })),
      );
    }
    if (
      statement.startsWith('SELECT User AS account_name, Host AS account_host FROM mysql.db') ||
      statement.startsWith('SELECT USER AS account_name, HOST AS account_host FROM mysql.global_grants') ||
      statement.startsWith('SELECT User AS account_name, Host AS account_host FROM mysql.proxies_priv WHERE User IN') ||
      statement.startsWith('SELECT FROM_USER AS role_name') ||
      statement.startsWith('SELECT USER AS account_name FROM information_schema.PROCESSLIST')
    ) {
      return resultRows([]);
    }
    if (statement.startsWith('GRANT ')) return resultRows([]);
    throw new Error(`Unexpected test execute: ${statement}`);
  }

  async query(statement: string, values: readonly unknown[] = []): Promise<unknown> {
    this.queried.push(statement);
    if (statement === 'SELECT VERSION() AS version') {
      return resultRows([{ version: '8.0.46' }]);
    }
    if (/^USE `listify_wt_[a-z0-9_]+_[a-f0-9]{12}`$/.test(statement)) return resultRows([]);
    const create = statement.match(/^CREATE USER '([a-z0-9_]+)'@'127\.0\.0\.1' IDENTIFIED BY RANDOM PASSWORD$/);
    if (create) {
      this.existingAccounts.add(create[1]);
      return resultRows([{
        user: create[1],
        host: '127.0.0.1',
        'generated password': `server-generated-${create[1]}-runtime-secret`,
      }]);
    }
    throw new Error(`Unexpected test query: ${statement} ${JSON.stringify(values)}`);
  }

  async end(): Promise<void> {}
}

function baseReconciliationInput(input: {
  authority: ReturnType<typeof contextFor>['authority'];
  decision: ReturnType<typeof contextFor>['decision'];
  connection: ReconciliationConnection;
  identity: GitWorktreeIdentity;
  target: LocalWorktreeCredentialBinding;
  plan: LocalWorktreeAccountPlan;
  profileRoot: string;
  credentialRoot: string;
  verifyRole?: LocalWorktreeProvisioningBaseInput['verifyRole'];
  verifyMigrationReadiness?: LocalWorktreeProvisioningBaseInput['verifyMigrationReadiness'];
}): LocalWorktreeProvisioningBaseInput {
  const { plan, verifyRole, verifyMigrationReadiness, target, ...rest } = input;
  return {
    ...rest,
    binding: target,
    plan,
    approvedPlanDigest: plan.planDigest,
    root: process.cwd(),
    verifyMigrationReadiness:
      verifyMigrationReadiness ??
      (async () => plan.manifest.expectedHead),
    verifyRole:
      verifyRole ??
      (async ({ accountName, role }) => ({
        currentUser: `${accountName}@127.0.0.1`,
        selectedDatabase: target.databaseName,
        grants: grantsFor(plan, role, accountName),
      })),
  };
}

function setupFixture() {
  const identity = fixtureIdentity();
  const target = bindingFor(identity);
  const profileRoot = join(identity.repositoryRoot, 'profiles');
  const credentialRoot = join(identity.repositoryRoot, 'credentials');
  writeWorktreeDatabaseProfile(identity, {}, profileRoot);
  const plan = buildLocalWorktreeAccountPlan({ root: process.cwd(), target });
  const { authority, decision } = contextFor(identity, target);
  return { identity, target, profileRoot, credentialRoot, plan, authority, decision };
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
});

describe('local worktree credential plan-binding reconciliation', () => {
  it('reconciles equivalent existing migration/read-only roles and is repeatable without changing passwords or grants', async () => {
    const { identity, target, profileRoot, credentialRoot, plan, authority, decision } = setupFixture();
    const priorPlan = priorEquivalentPlan(plan);
    seedInitialRoles({ target, credentialRoot, plan, rolePlanDigest: priorPlan.planDigest });
    const beforeUrls = {
      migration: readActiveLocalWorktreeCredentialUrl(target, 'migration', credentialRoot),
      readOnly: readActiveLocalWorktreeCredentialUrl(target, 'read-only', credentialRoot),
    };
    const connection = new ReconciliationConnection(target.databaseName);
    const verified: LocalWorktreeCredentialRole[] = [];
    const input = baseReconciliationInput({
      authority,
      decision,
      connection,
      identity,
      target,
      plan,
      profileRoot,
      credentialRoot,
      verifyRole: async ({ accountName, role }) => {
        verified.push(role);
        return {
          currentUser: `${accountName}@127.0.0.1`,
          selectedDatabase: target.databaseName,
          grants: grantsFor(plan, role, accountName),
        };
      },
    });

    const result = await reconcileLocalWorktreeCredentialPlanBindings(input);

    expect(result).toMatchObject({
      targetFingerprintHash: target.targetFingerprintHash,
      ownershipKey: target.ownershipKey,
      planDigest: plan.planDigest,
      manifestDigest: plan.manifest.digest,
      physicalMigrationHead: plan.manifest.expectedHead,
      reconciledRoles: ['migration', 'read-only'],
      alreadyCurrentRoles: [],
      executionAuthority: 'database-identity-provision',
    });
    expect(result.roles.map(role => [role.role, role.previousPlanDigest, role.changed])).toEqual([
      ['migration', priorPlan.planDigest, true],
      ['read-only', priorPlan.planDigest, true],
    ]);
    expect(verified).toEqual(['migration', 'read-only']);
    expect(readActiveLocalWorktreeCredentialUrl(target, 'migration', credentialRoot)).toBe(beforeUrls.migration);
    expect(readActiveLocalWorktreeCredentialUrl(target, 'read-only', credentialRoot)).toBe(beforeUrls.readOnly);
    expect(
      connection.executed.filter(item => item.statement.startsWith('GRANT ')),
    ).toEqual([]);
    const metadata = listLocalWorktreeCredentialMetadata(target, credentialRoot);
    expect(
      metadata.filter(item => item.active).map(item => [item.role, item.rolePlanDigest, item.grantPlanDigest]),
    ).toEqual([
      ['migration', plan.planDigest, plan.migration.grantDigest],
      ['read-only', plan.planDigest, plan.readOnly.grantDigest],
    ]);

    const repeated = await reconcileLocalWorktreeCredentialPlanBindings(input);
    expect(repeated.reconciledRoles).toEqual([]);
    expect(repeated.alreadyCurrentRoles).toEqual(['migration', 'read-only']);
    expect(repeated.roles.every(role => !role.changed)).toBe(true);
  });

  it('passes post-migration runtime provisioning preflight after reconciliation', async () => {
    const { identity, target, profileRoot, credentialRoot, plan, authority, decision } = setupFixture();
    seedInitialRoles({
      target,
      credentialRoot,
      plan,
      rolePlanDigest: priorEquivalentPlan(plan).planDigest,
    });
    const connection = new ReconciliationConnection(target.databaseName);
    const verifyRole = async ({
      accountName,
      role,
    }: {
      accountName: string;
      password: string;
      role: LocalWorktreeCredentialRole;
    }): Promise<LocalProvisionedRoleEvidence> => ({
      currentUser: `${accountName}@127.0.0.1`,
      selectedDatabase: target.databaseName,
      grants: grantsFor(plan, role, accountName),
    });

    await reconcileLocalWorktreeCredentialPlanBindings(
      baseReconciliationInput({
        authority,
        decision,
        connection,
        identity,
        target,
        plan,
        profileRoot,
        credentialRoot,
        verifyRole,
      }),
    );
    const runtimeSecret = `server-generated-${plan.accounts.runtime}-runtime-secret`;
    const result = await provisionLocalWorktreeAccountRoles({
      authority,
      decision,
      connection,
      identity,
      binding: target,
      plan,
      approvedPlanDigest: plan.planDigest,
      phase: 'post-migration',
      root: process.cwd(),
      profileRoot,
      credentialRoot,
      verifyMigrationReadiness: async () => plan.manifest.expectedHead,
      verifyRole,
    });

    expect(result).toMatchObject({
      phase: 'post-migration',
      planDigest: plan.planDigest,
      createdRoles: ['runtime'],
      grantedRoles: ['runtime'],
      activatedRoles: ['runtime'],
      physicalMigrationHead: plan.manifest.expectedHead,
    });
    expect(runtimeSecret).toContain(plan.accounts.runtime);
    const metadata = listLocalWorktreeCredentialMetadata(target, credentialRoot);
    expect(metadata.every(item => item.rolePlanDigest === plan.planDigest)).toBe(true);
    expect(metadata.find(item => item.role === 'runtime')).toMatchObject({
      active: true,
      accountName: plan.accounts.runtime,
      grantPlanDigest: plan.runtime.grantDigest,
    });
  });

  it('recovers a record-updated/pointer-pending interrupted reconciliation', async () => {
    const { identity, target, profileRoot, credentialRoot, plan, authority, decision } = setupFixture();
    seedInitialRoles({
      target,
      credentialRoot,
      plan,
      rolePlanDigest: priorEquivalentPlan(plan).planDigest,
    });
    const directory = join(
      credentialRoot,
      target.ownershipKey,
      target.targetFingerprintHash.slice(0, 20),
    );
    const recordPath = join(directory, 'migration.v001.json');
    const record = JSON.parse(readFileSync(recordPath, 'utf8'));
    record.rolePlanDigest = plan.planDigest;
    writeFileSync(recordPath, `${JSON.stringify(record)}\n`, { mode: 0o600 });
    expect(
      inspectActiveLocalWorktreeCredentialPlanBinding(target, 'migration', credentialRoot),
    ).toMatchObject({
      rolePlanDigest: plan.planDigest,
      pointerRolePlanDigest: priorEquivalentPlan(plan).planDigest,
    });

    const connection = new ReconciliationConnection(target.databaseName);
    const result = await reconcileLocalWorktreeCredentialPlanBindings(
      baseReconciliationInput({
        authority,
        decision,
        connection,
        identity,
        target,
        plan,
        profileRoot,
        credentialRoot,
      }),
    );

    expect(result.reconciledRoles).toEqual(['migration', 'read-only']);
    expect(result.roles.find(role => role.role === 'migration')).toMatchObject({
      changed: true,
      recovered: true,
      previousPlanDigest: priorEquivalentPlan(plan).planDigest,
      currentPlanDigest: plan.planDigest,
    });
    expect(
      inspectActiveLocalWorktreeCredentialPlanBinding(target, 'migration', credentialRoot),
    ).toMatchObject({
      rolePlanDigest: plan.planDigest,
      pointerRolePlanDigest: plan.planDigest,
    });
  });

  it('rejects changed target/ownership and changed account identity before metadata updates', async () => {
    const { identity, target, profileRoot, credentialRoot, plan, authority, decision } = setupFixture();
    seedInitialRoles({
      target,
      credentialRoot,
      plan,
      rolePlanDigest: priorEquivalentPlan(plan).planDigest,
    });
    const connection = new ReconciliationConnection(target.databaseName);

    await expect(
      reconcileLocalWorktreeCredentialPlanBindings(
        baseReconciliationInput({
          authority,
          decision,
          connection,
          identity,
          target: { ...target, ownershipKey: 'c'.repeat(24) },
          plan,
          profileRoot,
          credentialRoot,
        }),
      ),
    ).rejects.toThrow('exact registered worktree, database target, or reviewed plan binding differs');
    expect(connection.executed).toEqual([]);

    const changedAccountPlan = clonePlan(plan, binding => {
      binding.accounts.migration = 'plmg_changed_account_v001';
    });
    await expect(
      reconcileLocalWorktreeCredentialPlanBindings(
        baseReconciliationInput({
          authority,
          decision,
          connection,
          identity,
          target,
          plan: changedAccountPlan,
          profileRoot,
          credentialRoot,
        }),
      ),
    ).rejects.toThrow('account identity or credential version differs');
    expect(
      listLocalWorktreeCredentialMetadata(target, credentialRoot)
        .filter(item => item.active)
        .every(item => item.rolePlanDigest === priorEquivalentPlan(plan).planDigest),
    ).toBe(true);
  });

  it('rejects changed grant/privilege requirements and live grant or account restrictions', async () => {
    const { identity, target, profileRoot, credentialRoot, plan, authority, decision } = setupFixture();
    seedInitialRoles({
      target,
      credentialRoot,
      plan,
      rolePlanDigest: priorEquivalentPlan(plan).planDigest,
    });
    const connection = new ReconciliationConnection(target.databaseName);

    const changedGrantPlan = clonePlan(plan, binding => {
      binding.readOnly.grantDigest = '3'.repeat(64);
    });
    await expect(
      reconcileLocalWorktreeCredentialPlanBindings(
        baseReconciliationInput({
          authority,
          decision,
          connection,
          identity,
          target,
          plan: changedGrantPlan,
          profileRoot,
          credentialRoot,
        }),
      ),
    ).rejects.toThrow('effective grant plan digest differs');

    await expect(
      reconcileLocalWorktreeCredentialPlanBindings(
        baseReconciliationInput({
          authority,
          decision,
          connection,
          identity,
          target,
          plan,
          profileRoot,
          credentialRoot,
          verifyRole: async ({ accountName, role }) => ({
            currentUser: `${accountName}@127.0.0.1`,
            selectedDatabase: target.databaseName,
            grants:
              role === 'read-only'
                ? [
                    `GRANT USAGE ON *.* TO '${accountName}'@'127.0.0.1'`,
                    ...plan.readOnly.statements,
                    `GRANT SELECT ON \`${target.databaseName}\`.\`agencies\` TO '${accountName}'@'127.0.0.1'`,
                  ]
                : grantsFor(plan, role, accountName),
          }),
        }),
      ),
    ).rejects.toThrow('exact read-only grant set differs from its reviewed plan');

    const lockedConnection = new ReconciliationConnection(target.databaseName);
    lockedConnection.locked = true;
    await expect(
      reconcileLocalWorktreeCredentialPlanBindings(
        baseReconciliationInput({
          authority,
          decision,
          connection: lockedConnection,
          identity,
          target,
          plan,
          profileRoot,
          credentialRoot,
        }),
      ),
    ).rejects.toThrow('authentication or account restriction differs');

    const proxyConnection = new ReconciliationConnection(target.databaseName);
    proxyConnection.proxyRelations = 1;
    await expect(
      reconcileLocalWorktreeCredentialPlanBindings(
        baseReconciliationInput({
          authority,
          decision,
          connection: proxyConnection,
          identity,
          target,
          plan,
          profileRoot,
          credentialRoot,
        }),
      ),
    ).rejects.toThrow('proxy identity relationship is present');
  });

  it('rejects missing, legacy, malformed, or inconsistent previous plan binding evidence', async () => {
    const { identity, target, profileRoot, credentialRoot, plan, authority, decision } = setupFixture();
    const connection = new ReconciliationConnection(target.databaseName);
    prepareLocalWorktreeCredentialDirectory(target, credentialRoot);
    for (const role of ['migration', 'read-only'] as const) {
      const accountName = plan.accounts[role];
      storeProvisionedLocalWorktreeCredential(
        target,
        role,
        1,
        `server-generated-${role}-legacy-secret-1234`,
        credentialRoot,
      );
      activateLocalWorktreeCredentialVersion(target, role, 1, {
        currentUser: `${accountName}@127.0.0.1`,
        selectedDatabase: target.databaseName,
        grantPlanDigest: grantDigestFor(plan, role),
        observedGrantDigest: grantDigestFor(plan, role),
      }, credentialRoot);
    }
    await expect(
      reconcileLocalWorktreeCredentialPlanBindings(
        baseReconciliationInput({
          authority,
          decision,
          connection,
          identity,
          target,
          plan,
          profileRoot,
          credentialRoot,
        }),
      ),
    ).rejects.toThrow('previous plan binding evidence is missing, legacy, incomplete, or malformed');
  });

  it('rejects malformed previous plan binding metadata without changing credentials or grants', async () => {
    const { identity, target, profileRoot, credentialRoot, plan, authority, decision } = setupFixture();
    seedInitialRoles({
      target,
      credentialRoot,
      plan,
      rolePlanDigest: priorEquivalentPlan(plan).planDigest,
    });
    const directory = join(
      credentialRoot,
      target.ownershipKey,
      target.targetFingerprintHash.slice(0, 20),
    );
    const recordPath = join(directory, 'migration.v001.json');
    const record = JSON.parse(readFileSync(recordPath, 'utf8'));
    record.rolePlanDigest = 'not-a-sha256-digest';
    writeFileSync(recordPath, `${JSON.stringify(record)}\n`, { mode: 0o600 });
    const connection = new ReconciliationConnection(target.databaseName);

    await expect(
      reconcileLocalWorktreeCredentialPlanBindings(
        baseReconciliationInput({
          authority,
          decision,
          connection,
          identity,
          target,
          plan,
          profileRoot,
          credentialRoot,
        }),
      ),
    ).rejects.toThrow('record does not match the exact worktree, target, role, and account identity');
    expect(
      connection.executed.filter(item => item.statement.startsWith('GRANT ')),
    ).toEqual([]);
  });

  it('rejects an inconsistent pointer-current/record-old state without writing credentials', async () => {
    const { identity, target, profileRoot, credentialRoot, plan, authority, decision } = setupFixture();
    seedInitialRoles({
      target,
      credentialRoot,
      plan,
      rolePlanDigest: priorEquivalentPlan(plan).planDigest,
    });
    const directory = join(
      credentialRoot,
      target.ownershipKey,
      target.targetFingerprintHash.slice(0, 20),
    );
    const pointerPath = join(directory, 'read-only.active.json');
    const pointer = JSON.parse(readFileSync(pointerPath, 'utf8'));
    pointer.rolePlanDigest = plan.planDigest;
    writeFileSync(pointerPath, `${JSON.stringify(pointer)}\n`, { mode: 0o600 });
    const connection = new ReconciliationConnection(target.databaseName);

    await expect(
      reconcileLocalWorktreeCredentialPlanBindings(
        baseReconciliationInput({
          authority,
          decision,
          connection,
          identity,
          target,
          plan,
          profileRoot,
          credentialRoot,
        }),
      ),
    ).rejects.toThrow('inconsistent or unrecognised');
    expect(
      inspectActiveLocalWorktreeCredentialPlanBinding(target, 'read-only', credentialRoot),
    ).toMatchObject({
      rolePlanDigest: priorEquivalentPlan(plan).planDigest,
      pointerRolePlanDigest: plan.planDigest,
    });
  });
});
