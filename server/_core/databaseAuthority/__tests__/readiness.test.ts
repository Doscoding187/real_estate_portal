import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { authorizeDatabaseOperation } from '../authorization';
import type { AuthoritySqlConnection } from '../connectionAuthority';
import { resolveDatabaseAuthority } from '../context';
import {
  assessAuthorizedDatabaseReadiness,
  assessRuntimeDatabaseReadiness,
  schemaCongruencyReadinessLayer,
} from '../readiness';
import type { SchemaCongruencyReport } from '../schemaCongruency';
import { deriveGitWorktreeIdentity } from '../worktreeIdentity';
import { loadAndValidateMigrationManifest } from '../../../migrations/migrationManifest';

const roots: string[] = [];

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'listify-readiness-'));
  roots.push(root);
  const common = join(root, '.git-common');
  const worktree = join(root, 'worktree');
  const migrations = join(worktree, 'server', 'migrations');
  const schema = join(worktree, 'drizzle', 'schema');
  mkdirSync(common);
  mkdirSync(migrations, { recursive: true });
  mkdirSync(schema, { recursive: true });
  const identity = deriveGitWorktreeIdentity({
    repositoryRoot: worktree,
    gitCommonDirectory: common,
    worktreePath: worktree,
    branch: 'fix/readiness',
    head: 'a'.repeat(40),
    originMainHead: 'b'.repeat(40),
    registered: true,
    clean: true,
  });
  const baselineSql = 'CREATE TABLE widgets (id int);';
  const checksum = createHash('sha256').update(baselineSql).digest('hex');
  const filename = '0000_canonical_launch_baseline.sql';
  writeFileSync(join(migrations, filename), baselineSql);
  writeFileSync(
    join(migrations, 'manifest.json'),
    `${JSON.stringify(
      {
        manifestVersion: 1,
        dialect: 'mysql',
        historyTable: 'sql_migration_history',
        attemptTable: 'sql_migration_attempts',
        lockName: 'readiness_fixture',
        expectedHead: filename,
        migrations: [
          {
            sequence: 0,
            filename,
            checksum,
            parent: null,
            parentChecksum: null,
            kind: 'establishment',
            statementPolicy: 'immutable-baseline',
            requiredReferenceDataVersion: null,
          },
        ],
      },
      null,
      2,
    )}\n`,
  );
  writeFileSync(
    join(schema, 'canonical-model-inventory.json'),
    `${JSON.stringify({ tables: ['widgets'] }, null, 2)}\n`,
  );
  const authority = resolveDatabaseAuthority({
    operation: 'readiness',
    cwd: worktree,
    gitIdentity: identity,
    explicitDatabaseUrl: `mysql://user:private@127.0.0.1:3307/${identity.expectedWorktreeDatabase}`,
    processEnv: { NODE_ENV: 'development', APP_ENV: 'development' },
  });
  const authorization = authorizeDatabaseOperation(authority, { root: process.cwd() });
  const manifest = loadAndValidateMigrationManifest({ migrationsDirectory: migrations });
  return { root: worktree, identity, authority, authorization, manifest, checksum, filename };
}

class ReadinessConnection implements AuthoritySqlConnection {
  selected: string;
  tables = new Set<string>();
  history: Array<{ filename: string; checksum: string }> = [];
  attempts: Array<{ attempt_id: string; migration_filename: string; state: string }> = [];
  throwOnQuery = false;
  lowerCaseTableNames = 1;

  constructor(selected: string) {
    this.selected = selected;
  }

  async execute(statement: string): Promise<unknown> {
    if (this.throwOnQuery) throw new Error('unreachable with private connection detail');
    if (statement.startsWith('SELECT DATABASE()')) return [[{ database_name: this.selected }]];
    if (statement.includes('lower_case_table_names')) {
      return [[{ lower_case_table_names: this.lowerCaseTableNames }]];
    }
    if (statement.includes('information_schema.tables')) {
      return [[...this.tables].map(table_name => ({ table_name }))];
    }
    if (statement.startsWith('SELECT filename, checksum')) return [this.history];
    if (statement.startsWith('SELECT attempt_id')) return [this.attempts];
    return [[]];
  }

  async query(statement: string): Promise<unknown> {
    return this.execute(statement);
  }

  async end(): Promise<void> {}
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
});

describe('truthful layered readiness', () => {
  it('fails readiness when the physical schema differs from the canonical model', () => {
    const report: SchemaCongruencyReport = {
      congruent: false,
      desiredDigest: 'd'.repeat(64),
      actualDigest: 'a'.repeat(64),
      differences: [
        {
          category: 'check',
          path: 'fixture_parents.fixture_parents_positive_id',
          expected: {
            name: 'fixture_parents_positive_id',
            expression: '`id` > 0',
            enforced: true,
          },
          actual: {
            name: 'fixture_parents_positive_id',
            expression: '`id` > 0',
            enforced: false,
          },
        },
      ],
    };

    expect(schemaCongruencyReadinessLayer(report)).toMatchObject({
      state: 'not-ready',
      code: 'schema-not-congruent',
    });
  });

  it('keeps process liveness green while an unreachable database is red', async () => {
    const value = fixture();
    const report = await assessRuntimeDatabaseReadiness({
      authority: value.authority,
      authorization: value.authorization,
      root: value.root,
      connectionFactory: async () => {
        throw new Error('database unavailable with hidden URL');
      },
    });
    expect(report.layers.processLiveness.state).toBe('ready');
    expect(report.layers.targetConnectivity.code).toBe('database-unreachable');
    expect(report.applicationReady).toBe(false);
    expect(JSON.stringify(report)).not.toContain('hidden URL');
  });

  it('does not treat a configured client object as connectivity proof', async () => {
    const value = fixture();
    const connection = new ReadinessConnection(value.authority.context.databaseName);
    connection.throwOnQuery = true;
    const report = await assessRuntimeDatabaseReadiness({
      authority: value.authority,
      authorization: value.authorization,
      root: value.root,
      connectionFactory: async () => connection,
    });
    expect(report.layers.targetConnectivity.state).toBe('not-ready');
    expect(report.applicationReady).toBe(false);
  });

  it('returns structured red readiness when target authority is unresolved or denied', async () => {
    const value = fixture();
    const unresolved = await assessRuntimeDatabaseReadiness({ root: value.root });
    expect(unresolved.layers.processLiveness.state).toBe('ready');
    expect(unresolved.layers.targetConnectivity.code).toBe('authority-unresolved');
    expect(unresolved.applicationReady).toBe(false);

    const deniedAuthority = resolveDatabaseAuthority({
      operation: 'readiness',
      cwd: value.root,
      gitIdentity: value.identity,
      explicitDatabaseUrl: 'mysql://user:private@shared.example.com/listify_preview',
      credentialClass: 'read-only',
      processEnv: { NODE_ENV: 'development', APP_ENV: 'development' },
    });
    const denied = await assessRuntimeDatabaseReadiness({
      authority: deniedAuthority,
      root: process.cwd(),
    });
    expect(denied.layers.targetConnectivity.code).toBe('authority-denied');
    expect(denied.applicationReady).toBe(false);
    expect(JSON.stringify(denied)).not.toContain('private');
  });

  it('distinguishes a wrong selected database from an unreachable database', async () => {
    const value = fixture();
    const connection = new ReadinessConnection('wrong_database');
    const report = await assessAuthorizedDatabaseReadiness({
      authority: value.authority,
      connection,
      manifest: value.manifest,
      root: value.root,
    });
    expect(report.layers.targetConnectivity.code).toBe('wrong-database');
    expect(report.layers.targetConnectivity.detail).toContain('wrong_database');
    expect(report.applicationReady).toBe(false);
  });

  it('fails wrong manifest head, incomplete attempts, and required schema independently', async () => {
    const value = fixture();
    const connection = new ReadinessConnection(value.authority.context.databaseName);
    connection.tables.add('sql_migration_history');
    connection.tables.add('sql_migration_attempts');
    connection.attempts.push({
      attempt_id: 'failed-attempt',
      migration_filename: value.filename,
      state: 'failed',
    });

    const report = await assessAuthorizedDatabaseReadiness({
      authority: value.authority,
      connection,
      manifest: value.manifest,
      root: value.root,
    });
    expect(report.layers.migrationHead.code).toBe('manifest-head-behind');
    expect(report.layers.incompleteAttemptState.code).toBe('incomplete-migration-attempt');
    expect(report.layers.structuralSchema.code).toBe('required-schema-missing');
    expect(report.applicationReady).toBe(false);
  });

  it('fails closed when attempt-state authority is missing despite exact head and schema', async () => {
    const value = fixture();
    const connection = new ReadinessConnection(value.authority.context.databaseName);
    connection.tables = new Set(['widgets', 'sql_migration_history']);
    connection.history.push({ filename: value.filename, checksum: value.checksum });

    const report = await assessAuthorizedDatabaseReadiness({
      authority: value.authority,
      connection,
      manifest: value.manifest,
      root: value.root,
    });
    expect(report.layers.processLiveness.state).toBe('ready');
    expect(report.layers.targetConnectivity.state).toBe('ready');
    expect(report.layers.migrationHead.code).toBe('manifest-head-ready');
    expect(report.layers.structuralSchema.state).toBe('ready');
    expect(report.layers.incompleteAttemptState).toMatchObject({
      state: 'not-ready',
      code: 'migration-attempt-authority-missing',
    });
    expect(report.layers.incompleteAttemptState.detail).toContain('sql_migration_attempts');
    expect(report.layers.incompleteAttemptState.detail).not.toContain(
      'No running, failed, or blocked migration attempt exists',
    );
    expect(report.layers.release).toMatchObject({
      state: 'not-ready',
      code: 'release-blocked-by-migration-attempt-authority',
    });
    expect(report.applicationReady).toBe(false);
  });

  it('reports attempt history without successful history as incoherent authority', async () => {
    const value = fixture();
    const connection = new ReadinessConnection(value.authority.context.databaseName);
    connection.tables = new Set(['widgets', 'sql_migration_attempts']);

    const report = await assessAuthorizedDatabaseReadiness({
      authority: value.authority,
      connection,
      manifest: value.manifest,
      root: value.root,
    });
    expect(report.layers.migrationHead.code).toBe('migration-ledger-missing');
    expect(report.layers.incompleteAttemptState).toMatchObject({
      state: 'not-ready',
      code: 'migration-control-authority-incoherent',
    });
    expect(report.layers.incompleteAttemptState.detail).toContain('sql_migration_history');
    expect(report.applicationReady).toBe(false);
  });

  it('does not claim application readiness without exact target ownership and schema congruency evidence', async () => {
    const value = fixture();
    const connection = new ReadinessConnection(value.authority.context.databaseName);
    connection.tables = new Set(['widgets', 'sql_migration_history', 'sql_migration_attempts']);
    connection.history.push({ filename: value.filename, checksum: value.checksum });

    const report = await assessAuthorizedDatabaseReadiness({
      authority: value.authority,
      connection,
      manifest: value.manifest,
      root: value.root,
    });
    expect(report.applicationReady).toBe(false);
    expect(report.layers.serviceAvailable.state).toBe('ready');
    expect(report.layers.targetOwned.state).toBe('not-ready');
    expect(report.layers.schemaMigrated.state).toBe('ready');
    expect(report.layers.schemaCongruent.state).toBe('not-evaluated');
    expect(report.layers.canonicalReferenceData.state).toBe('not-evaluated');
    expect(report.layers.acceptanceScenario.state).toBe('not-evaluated');
    expect(report.layers.application.state).toBe('not-ready');
    expect(report.layers.migrationHead.code).toBe('manifest-head-ready');
    expect(report.layers.incompleteAttemptState.state).toBe('ready');
    expect(report.layers.structuralSchema.state).toBe('ready');
    expect(report.layers.requiredData.state).toBe('not-required');
    expect(report.layers.consumerApi.state).toBe('not-evaluated');
    expect(report.layers.browserJourney.state).toBe('not-evaluated');
    expect(report.layers.release.state).toBe('not-evaluated');
    expect(report.layers.fullDiagnostics.state).toBe('not-evaluated');
  });

  it('recognizes an authorized disposable-test target without requiring a worktree profile', async () => {
    const value = fixture();
    const testAuthority = resolveDatabaseAuthority({
      operation: 'readiness',
      cwd: value.root,
      gitIdentity: value.identity,
      explicitDatabaseUrl: `mysql://test-owner:private@127.0.0.1:3307/listify_test_${value.identity.ownershipKey.slice(0, 12)}`,
      credentialClass: 'test-owner',
      processEnv: { CI: 'true', NODE_ENV: 'test', APP_ENV: 'test' },
    });
    const testAuthorization = authorizeDatabaseOperation(testAuthority, { root: process.cwd() });
    const report = await assessAuthorizedDatabaseReadiness({
      authority: testAuthority,
      authorization: testAuthorization,
      connection: new ReadinessConnection(testAuthority.context.databaseName),
      manifest: value.manifest,
      root: value.root,
    });

    expect(testAuthority.context.targetClass).toBe('disposable-test');
    expect(report.layers.targetOwned).toMatchObject({
      state: 'ready',
      code: 'authorized-disposable-test',
    });
  });

  it('admits the authorized portable production target with native table casing', async () => {
    const value = fixture();
    const authority = resolveDatabaseAuthority({
      operation: 'readiness', cwd: value.root, gitIdentity: value.identity,
      explicitDatabaseUrl: 'mysql://propertylistify_app_runtime:private@mysql:3306/listify_property_sa',
      credentialClass: 'runtime',
      processEnv: { DATABASE_VM3_SERVER_UUID: '12345678-1234-1234-1234-123456789abc', DATABASE_VM3_CA_SHA256: 'a'.repeat(64), NODE_ENV: 'production', APP_ENV: 'production' },
    });
    const authorization = authorizeDatabaseOperation(authority, {
      root: process.cwd(), approval: {
        vm3Binding: authority.context.vm3!.digest, reference: 'VM3-READINESS-TEST', actor: 'test-reviewer', operation: 'readiness',
        targetFingerprintHash: authority.context.targetFingerprintHash, credentialClass: 'runtime',
      },
    });
    const connection = new ReadinessConnection('listify_property_sa');
    connection.tables = new Set(['widgets', 'sql_migration_history', 'sql_migration_attempts']);
    connection.history = [{ filename: value.filename, checksum: value.checksum }];
    const report = await assessAuthorizedDatabaseReadiness({
      authority, authorization, connection, manifest: value.manifest, root: value.root,
    });
    expect(report.layers.targetOwned.code).toBe('approved-protected-target');
    expect(report.layers.structuralSchema.state).toBe('ready');
  });

  it('admits only the exact protected Azure target and reconciles mode-1 table casing', async () => {
    const value = fixture();
    const authority = resolveDatabaseAuthority({
      operation: 'readiness', cwd: value.root, gitIdentity: value.identity,
      explicitDatabaseUrl: 'mysql://propertylistify_app_runtime:private@propertylistify-mysql.mysql.database.azure.com:3306/propertylistify_database',
      credentialClass: 'runtime',
      processEnv: { NODE_ENV: 'production', APP_ENV: 'production' },
    });
    const authorization = authorizeDatabaseOperation(authority, {
      root: process.cwd(), approval: {
        reference: 'B08-READINESS-TEST', actor: 'test-reviewer', operation: 'readiness',
        targetFingerprintHash: authority.context.targetFingerprintHash, credentialClass: 'runtime',
      },
    });
    const connection = new ReadinessConnection('propertylistify_database');
    connection.tables = new Set(['WIDGETS', 'sql_migration_history', 'sql_migration_attempts']);
    connection.history = [{ filename: value.filename, checksum: value.checksum }];
    const report = await assessAuthorizedDatabaseReadiness({
      authority, authorization, connection, manifest: value.manifest, root: value.root,
    });
    expect(report.layers.targetOwned.code).toBe('approved-protected-target');
    expect(report.layers.structuralSchema.state).toBe('ready');
    connection.lowerCaseTableNames = 0;
    await expect(
      assessAuthorizedDatabaseReadiness({
        authority,
        authorization,
        connection,
        manifest: value.manifest,
        root: value.root,
      }),
    ).rejects.toThrow('lower_case_table_names is not 1');
  });
});

describe('readiness assessment probe (diagnostic, behavior-preserving)', () => {
  const now = new Date('2026-10-08T00:00:00.000Z');
  function recorder() {
    const rec = {
      targets: [] as Array<string | null>,
      events: [] as string[],
      verdicts: [] as Array<{
        applicationReady: boolean;
        notReadyLayers: Array<{ layer: string; code: string }>;
      }>,
    };
    const probe = {
      target: (hash: string | null) => rec.targets.push(hash),
      begin: (stage: string) => rec.events.push(`begin:${stage}`),
      end: (stage: string, outcome: string) => rec.events.push(`end:${stage}:${outcome}`),
      verdict: (verdict: (typeof rec.verdicts)[number]) => rec.verdicts.push(verdict),
    };
    return { rec, probe };
  }

  it('records the authority identity and ordered stages without changing the verdict', async () => {
    const value = fixture();
    const connection = new ReadinessConnection(value.authority.context.databaseName);
    const base = {
      authority: value.authority,
      authorization: value.authorization,
      root: value.root,
      now,
      connectionFactory: async () => connection,
    };
    const plain = await assessRuntimeDatabaseReadiness(base);
    const { rec, probe } = recorder();
    const observed = await assessRuntimeDatabaseReadiness({ ...base, probe });
    expect(observed).toEqual(plain);
    expect(rec.targets).toEqual([value.authority.context.targetFingerprintHash]);
    expect(rec.events).toEqual([
      'begin:authorize',
      'end:authorize:ok',
      'begin:connect',
      'end:connect:ok',
      'begin:verify',
      'end:verify:ok',
      'begin:cleanup',
      'end:cleanup:ok',
    ]);
    expect(rec.verdicts).toEqual([
      {
        applicationReady: plain.applicationReady,
        notReadyLayers: Object.entries(plain.layers)
          .filter(([, layer]) => layer.state === 'not-ready')
          .map(([layer, detail]) => ({ layer, code: detail.code })),
      },
    ]);
  });

  it('isolates a connection failure to the connect stage with a bounded code only', async () => {
    const value = fixture();
    const { rec, probe } = recorder();
    const report = await assessRuntimeDatabaseReadiness({
      authority: value.authority,
      authorization: value.authorization,
      root: value.root,
      probe,
      connectionFactory: async () => {
        throw new Error('unreachable with private connection detail');
      },
    });
    expect(report.layers.targetConnectivity.code).toBe('database-unreachable');
    expect(rec.events).toEqual([
      'begin:authorize',
      'end:authorize:ok',
      'begin:connect',
      'end:connect:threw',
    ]);
    expect(rec.verdicts[0].notReadyLayers).toContainEqual({
      layer: 'targetConnectivity',
      code: 'database-unreachable',
    });
    expect(JSON.stringify(rec)).not.toContain('private connection detail');
  });

  it('isolates a verification failure to the verify stage and keeps cleanup separate', async () => {
    const value = fixture();
    const connection = new ReadinessConnection(value.authority.context.databaseName);
    connection.throwOnQuery = true;
    const { rec, probe } = recorder();
    const report = await assessRuntimeDatabaseReadiness({
      authority: value.authority,
      authorization: value.authorization,
      root: value.root,
      probe,
      connectionFactory: async () => connection,
    });
    expect(report.layers.targetConnectivity.code).toBe('readiness-check-failed');
    expect(rec.events).toEqual([
      'begin:authorize',
      'end:authorize:ok',
      'begin:connect',
      'end:connect:ok',
      'begin:verify',
      'end:verify:threw',
      'begin:cleanup',
      'end:cleanup:ok',
    ]);
  });

  it('records the assessment verdict before a cleanup failure, which still propagates unchanged', async () => {
    const value = fixture();
    const connection = new ReadinessConnection(value.authority.context.databaseName);
    connection.end = async () => {
      throw new Error('driver close failed');
    };
    const { rec, probe } = recorder();
    await expect(
      assessRuntimeDatabaseReadiness({
        authority: value.authority,
        authorization: value.authorization,
        root: value.root,
        probe,
        connectionFactory: async () => connection,
      }),
    ).rejects.toThrow('driver close failed');
    expect(rec.events.slice(-2)).toEqual(['begin:cleanup', 'end:cleanup:threw']);
    expect(rec.events).toContain('end:verify:ok');
    expect(rec.verdicts).toHaveLength(1);
    expect(JSON.stringify(rec)).not.toContain('driver close failed');
  });

  it('records unresolved authority as an explicit unresolved identity with no stages', async () => {
    const value = fixture();
    const { rec, probe } = recorder();
    const report = await assessRuntimeDatabaseReadiness({ root: value.root, probe });
    expect(report.layers.targetConnectivity.code).toBe('authority-unresolved');
    expect(rec.targets).toEqual([null]);
    expect(rec.events).toEqual([]);
    expect(rec.verdicts[0]).toMatchObject({ applicationReady: false });
  });

  it('a probe that throws on every call changes neither the report nor the cleanup outcome', async () => {
    const value = fixture();
    const connection = new ReadinessConnection(value.authority.context.databaseName);
    const base = {
      authority: value.authority,
      authorization: value.authorization,
      root: value.root,
      now,
      connectionFactory: async () => connection,
    };
    const plain = await assessRuntimeDatabaseReadiness(base);
    const hostile = {
      target: () => {
        throw new Error('probe target failed');
      },
      begin: () => {
        throw new Error('probe begin failed');
      },
      end: () => {
        throw new Error('probe end failed');
      },
      verdict: () => {
        throw new Error('probe verdict failed');
      },
    };
    expect(await assessRuntimeDatabaseReadiness({ ...base, probe: hostile })).toEqual(plain);
    connection.end = async () => {
      throw new Error('driver close failed');
    };
    await expect(assessRuntimeDatabaseReadiness({ ...base, probe: hostile })).rejects.toThrow(
      'driver close failed',
    );
  });
});
