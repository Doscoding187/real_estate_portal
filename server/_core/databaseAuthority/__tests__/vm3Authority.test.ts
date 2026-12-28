import { describe, expect, it } from 'vitest';
import { authorizeDatabaseOperation, expectedDatabaseAcknowledgement } from '../authorization';
import { resolveDatabaseAuthority } from '../context';
import { verifyVm3Session } from '../connectionAuthority';
import { PORTABLE_TARGET, VM3_USERS, vm3Binding } from '../portableTarget';
import { deriveGitWorktreeIdentity } from '../worktreeIdentity';
import { verifyVm3Grants, vm3GrantPlan } from '../vm3Provisioning';
import { buildMigrationPlan, runSqlMigrations } from '../../../migrations/runSqlMigrations';
import { loadAndValidateMigrationManifest } from '../../../migrations/migrationManifest';
import type { DatabaseOperation } from '../types';

const root = process.cwd();
const git = deriveGitWorktreeIdentity({
  repositoryRoot: root, gitCommonDirectory: root, worktreePath: root, branch: 'main',
  head: 'd'.repeat(40), originMainHead: 'd'.repeat(40), registered: true, clean: true,
});
const uuid = '11111111-aaaa-bbbb-cccc-111111111111';
const ca = 'a'.repeat(64);
const binding = vm3Binding(uuid, ca);
const env = { NODE_ENV: 'production', APP_ENV: 'production', DATABASE_VM3_SERVER_UUID: uuid, DATABASE_VM3_CA_SHA256: ca };
const inspector = PORTABLE_TARGET.replace('mysql://', `mysql://${VM3_USERS['read-only']}:inspector@`);
const migrator = PORTABLE_TARGET.replace('mysql://', `mysql://${VM3_USERS.migration}:migrator@`);
function resolve(operation: DatabaseOperation, overrides: NodeJS.ProcessEnv = {}, gitIdentity = git) {
  const apply = operation === 'release-apply';
  const admin = operation.startsWith('vm3-');
  return resolveDatabaseAuthority({
    operation, gitIdentity, explicitDatabaseUrl: admin ? PORTABLE_TARGET : inspector,
    credentialClass: admin ? 'bootstrap-admin' : apply ? 'migration' : 'read-only',
    processEnv: { ...env, ...(apply ? { DATABASE_MIGRATION_URL: migrator } : {}), ...overrides },
  });
}
function approval({ context }: ReturnType<typeof resolve>) {
  return { actor: 'reviewer', reference: 'fixture', targetFingerprintHash: context.targetFingerprintHash,
    credentialClass: context.credentialClass, operation: context.operation, vm3Operation: context.operation,
    vm3Binding: binding.digest, vm3Plan: 'f'.repeat(64) };
}

describe('protected VM3 establishment without network or secrets', () => {
  it('requires a clean operator, exact environment, approval, phase, plan and acknowledgement', async () => {
    const a = resolve('vm3-bootstrap');
    expect(a.context.targetFingerprintHash).toBe('fd14aadf80313c8471952dc64ca68706f9472a042ea5a6b358a22049c5bcf893');
    const acknowledgement = expectedDatabaseAcknowledgement(a.context);
    expect(() => resolve('vm3-bootstrap', {}, { ...git, clean: false })).toThrow();
    expect(() => resolve('vm3-bootstrap', {}, { ...git, originMainHead: null })).toThrow();
    expect(() => resolve('vm3-bootstrap', { DATABASE_VM3_SERVER_UUID: '' })).toThrow();
    expect(() => resolve('vm3-bootstrap', { DATABASE_MIGRATION_URL: migrator })).toThrow();
    expect(() => authorizeDatabaseOperation(a, { approval: approval(a) })).toThrow(/acknowledgement/);
    for (const change of [
      { vm3Binding: vm3Binding(uuid, 'c'.repeat(64)).digest }, { vm3Operation: 'vm3-serving-grants' },
      { vm3Plan: undefined }, { credentialClass: undefined }, { actor: '' }, { targetFingerprintHash: 'd'.repeat(64) },
    ]) expect(() => authorizeDatabaseOperation(a, { acknowledgement, approval: { ...approval(a), ...change } })).toThrow();
    const decision = authorizeDatabaseOperation(a, { acknowledgement, approval: approval(a) });
    expect(vm3GrantPlan(a.context).digest).not.toBe('a'.repeat(64));
  });

  it('uses the reviewed 224 sources, table grants and local-only backup', () => {
    const a = resolve('vm3-bootstrap');
    const initial = vm3GrantPlan(a.context);
    const serving = vm3GrantPlan(resolve('vm3-serving-grants').context);
    const reference = vm3GrantPlan(resolve('vm3-reference-grants').context);
    expect(initial.digest).not.toBe(serving.digest);
    expect(reference.digest).not.toBe(initial.digest);
    expect(initial.count).toBe(224);
    expect(initial.head).toBe('0223_agent_profile_submission.sql');
    expect(initial.accounts.map(item => item.role)).toEqual(['read-only', 'migration', 'backup']);
    expect(serving.accounts.map(item => item.role)).toEqual(['runtime', 'worker']);
    expect(reference.accounts.map(item => item.role)).toEqual(['migration']);
    expect(reference.createDatabase).toBeNull();
    expect(reference.accounts[0].create).toBeNull();
    expect(reference.accounts[0].grants).toEqual([
      "GRANT INSERT ON `listify_property_sa`.`plans` TO 'propertylistify_release_migrator'@'%'",
    ]);
    expect(reference.accounts[0].grants.join(' ')).not.toMatch(/UPDATE|DELETE|DROP/);
    const existingTables = reference.accounts[0].existingGrants?.join('\n') ?? '';
    expect(existingTables).toContain("GRANT CREATE, REFERENCES, SELECT, UPDATE ON `listify_property_sa`.`plans`");
    expect(existingTables).toContain("GRANT ALTER, CREATE, INDEX, INSERT, SELECT, UPDATE ON `listify_property_sa`.`plan_entitlements`");
    expect(reference.accounts[0].expectedGrants?.join('\n')).toContain(
      "GRANT CREATE, INSERT, REFERENCES, SELECT, UPDATE ON `listify_property_sa`.`plans`",
    );
    for (const table of ['place', 'place_name', 'place_relationship', 'place_evidence', 'place_external_mapping',
      'legal_releases', 'legal_active_release', 'user_legal_acceptances']) {
      expect(existingTables).toContain(`\u0060listify_property_sa\u0060.\u0060${table}\u0060`);
    }
    expect(reference.accounts[0].expectedGrants).toEqual(expect.arrayContaining([
      "GRANT CREATE, INSERT, REFERENCES, SELECT, UPDATE ON `listify_property_sa`.`plans` TO 'propertylistify_release_migrator'@'%'",
      "GRANT ALTER, CREATE, INDEX, INSERT, SELECT, UPDATE ON `listify_property_sa`.`plan_entitlements` TO 'propertylistify_release_migrator'@'%'",
    ]));
    expect(verifyVm3Grants('migration', [...(reference.accounts[0].existingGrants ?? [])], reference.accounts[0].existingGrants ?? [])).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyVm3Grants('migration', [...(reference.accounts[0].expectedGrants ?? [])], reference.accounts[0].expectedGrants ?? [])).toMatch(/^[a-f0-9]{64}$/);
    expect(() => verifyVm3Grants('migration', [...(reference.accounts[0].existingGrants ?? []), reference.accounts[0].grants[0]], reference.accounts[0].existingGrants ?? [])).toThrow();
    expect(reference.acknowledgement).toBe(expectedDatabaseAcknowledgement(resolve('vm3-reference-grants').context));
    expect(serving.accounts[0].grants).toHaveLength(243);
    expect(serving.accounts[1].grants.join(' ')).not.toMatch(/sql_migration|DELETE|DROP/);
    expect(initial.accounts[1].grants.join(' ')).not.toContain('.*');
    for (const { grants, role, create } of [...initial.accounts, ...serving.accounts]) {
      if (create) expect(create).toContain(role === 'backup' ? "@'localhost'" : ' REQUIRE SSL');
      expect(grants.join(' ')).not.toMatch(/ALL PRIVILEGES|GRANT OPTION|SESSION_VARIABLES_ADMIN|TRIGGER/);
      expect(verifyVm3Grants(role, [...grants], grants)).toMatch(/^[a-f0-9]{64}$/);
      expect(() => verifyVm3Grants(role, [...grants, grants[0] + ' WITH GRANT OPTION'], grants)).toThrow();
    }
    const backup = initial.accounts[2].grants;
    expect(() => verifyVm3Grants('backup', [backup[0].replace('localhost', '%')], backup)).toThrow();
    expect(() => verifyVm3Grants('backup', [backup[0].replaceAll('\\', '')], backup)).toThrow();
  });

  it('authorizes the bounded reference grant delta only for the exact VM3 target and plan', async () => {
    const a = resolve('vm3-reference-grants');
    const plan = vm3GrantPlan(a.context);
    const decision = authorizeDatabaseOperation(a, {
      approval: { ...approval(a), vm3Plan: plan.digest },
      acknowledgement: plan.acknowledgement,
    });
    expect(decision.vm3Plan).toBe(plan.digest);
    expect(plan.digest).not.toBe('a'.repeat(64));
    expect(() => authorizeDatabaseOperation(a, {
      approval: { ...approval(a), vm3Plan: plan.digest, vm3Operation: 'vm3-serving-grants' },
      acknowledgement: plan.acknowledgement,
    })).toThrow();
  });

  it('isolates release credentials and pins empty-to-0223 with a server-specific plan', async () => {
    expect(() => resolve('release-plan', { DATABASE_MIGRATION_URL: migrator })).toThrow();
    for (const url of [migrator.replace('@mysql', '@other'), migrator.replace(':migrator', ':inspector'),
      migrator.replace(VM3_USERS.migration, 'root'), migrator + '?socketPath=/tmp/mysql.sock']) {
      expect(() => resolve('release-apply', { DATABASE_MIGRATION_URL: url })).toThrow();
    }
    expect(() => resolve('migration-apply')).toThrow();
    const a = resolve('release-apply');
    const decision = authorizeDatabaseOperation(a, { approval: approval(a), acknowledgement: expectedDatabaseAcknowledgement(a.context) });
    const manifest = loadAndValidateMigrationManifest();
    const input = { manifest, targetFingerprintHash: a.context.targetFingerprintHash, applied: [], acceptedOldHead: null };
    const plan = buildMigrationPlan({ ...input, vm3Binding: binding.digest });
    expect(plan.pending.length).toBe(224);
    expect(plan.planDigest).not.toBe(buildMigrationPlan({ ...input, vm3Binding: 'a'.repeat(64) }).planDigest);
    await expect(runSqlMigrations({ authority: a, authorization: decision, operation: 'release-apply',
      expectedPlanDigest: plan.planDigest, expectedNewHead: manifest.document.expectedHead, acceptedOldHead: 'other',
    })).rejects.toThrow(/VM3/);
  });

  it('rejects clones, unexpected SQL accounts, non-native settings and plaintext sessions', async () => {
    const account = VM3_USERS.worker + '@%';
    const session = { uuid, account_name: account, active_roles: 'NONE', version_string: '8.4.13',
      secure_transport: 1, casing: 0, partial_revokes: 0, session_zone: '+00:00' };
    const check = (changes: object, cipher = 'TLS_AES_256_GCM_SHA384') => verifyVm3Session({
      execute: async sql => [[sql.startsWith('SHOW') ? { Value: cipher } : { ...session, ...changes }]],
    }, { ...binding, account });
    await check({});
    for (const change of [{ uuid: 'clone' }, { account_name: 'root@localhost' }, { casing: 1 },
      { version_string: '8.4.13-azure' }, { secure_transport: 0 }, { active_roles: 'unexpected' }]) {
      await expect(check(change)).rejects.toThrow();
    }
    await expect(check({}, '')).rejects.toThrow();
  });
});
