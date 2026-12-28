import { createHash } from 'node:crypto';
import mysql from 'mysql2/promise';
import { deriveGitWorktreeIdentity } from '../worktreeIdentity';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveDatabaseAuthority } from '../context';
import { authorizeDatabaseOperation, expectedDatabaseAcknowledgement } from '../authorization';
import type { AuthoritySqlConnection } from '../connectionAuthority';
import { loadAndValidateMigrationManifest } from '../../../migrations/migrationManifest';
import { loadPlaceAdmissionTerritoryRegistry } from '../../../../shared/placeAdmissionTerritories';
import {
  buildPlaceReleaseBatches,
  loadPlaceReleaseCandidate,
  PLACE_RELEASE_TABLES,
  reconcilePlaceRelease,
  releaseCanonicalPlaces,
  previewCanonicalPlaceRelease,
  type PlaceReleaseRows,
} from '../dataAdapters/placeRelease';

const controls = vi.hoisted(() => ({
  connect: vi.fn(),
  sourceVersion: 'source-1',
  physicalDrift: false,
  heldParent: false,
}));
vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {
    ...fs,
    readFileSync: (path: string, ...args: []) =>
      path === '/run/secrets/mysql_ca' ? 'fixture-ca' : fs.readFileSync(path, ...args),
  };
});
vi.mock('../dataAdapters/canonicalPlaces', () => ({
  loadCanonicalPlacePackage: (root: string, ref: { territoryId: string }) => {
    const territoryIds = [
      'za-gp',
      'za-wc',
      'za-kzn',
      'za-ec',
      'za-fs',
      'za-mp',
      'za-li',
      'za-nw',
      'za-nc',
    ];
    const index = territoryIds.indexOf(ref.territoryId) + 1;
    const id = (n: number) => `pl-place-01-${String(index * 100 + n).padStart(24, '0')}`;
    const rootId = id(0),
      localId = id(1),
      heldId = id(2);
    const place = (place_id: string, province: boolean, held = false) => ({
      place_id,
      place_type: province ? 'province' : 'suburb',
      place_classification: 'residential',
      verification_status: 'provisional',
      lifecycle_status: 'active',
      publication_eligible: 0,
      search_eligible: 1,
      search_scope: province ? 'province' : 'locality',
      licensing_classification: held
        ? 'osm_only_odbl_provisional'
        : controls.sourceVersion === 'unlicensed'
          ? null
          : 'permissive_supported',
    });
    const places = [
      place(rootId, true, controls.heldParent),
      place(localId, false),
      ...(index === 1 ? [place(heldId, false, true)] : []),
    ];
    const names = places.map(p => ({
      place_id: p.place_id,
      name: p.place_id,
      normalized_name: p.place_id,
      name_role: 'preferred_public',
      name_state: 'active',
      is_searchable: 1,
      evidence_source: 'approved-source',
    }));
    const relationships = places
      .filter(p => p.place_id !== rootId)
      // The broken-parent case removes the edge, because the release policy no longer holds a
      // place for its licence. The guard protects against a missing parent whatever the
      // reason, so the guard is exercised against a missing parent.
      .filter(p => !(controls.heldParent && p.place_id === localId))
      .map(p => ({
        from_place_id: p.place_id,
        to_place_id: rootId,
        relationship_type: 'administratively_contains',
        search_scope_authorized: 0,
        evidence_source: 'approved-source',
      }));
    const evidence = places.map(p => ({
      place_id: p.place_id,
      evidence_kind: 'source_record',
      evidence_state: 'accepted',
      subject: 'source',
      provider: 'geonames',
      provider_record_id: p.place_id,
    }));
    const external_mappings = places.map(p => ({
      place_id: p.place_id,
      provider: 'geonames',
      provider_record_id: p.place_id,
    }));
    return {
      territory: { territoryId: ref.territoryId, admissionVersion: 'reviewed-v1' },
      verifiedDigest: controls.sourceVersion,
      rows: { places, names, relationships, evidence, external_mappings },
    };
  },
}));
vi.mock('../schemaCongruency', async importOriginal => {
  const original = await importOriginal<typeof import('../schemaCongruency')>();
  return {
    ...original,
    normalizedPhysicalSchema: async (_c: unknown, _p: unknown, desired: unknown) =>
      controls.physicalDrift ? { tables: [] } : desired,
  };
});

const tables = Object.keys(PLACE_RELEASE_TABLES) as (keyof PlaceReleaseRows)[];
const empty = (): PlaceReleaseRows =>
  Object.fromEntries(tables.map(t => [t, []])) as PlaceReleaseRows;
function authority(
  operation: 'release-reference-plan' | 'release-reference-apply' | 'release-reference-verify',
  host = 'propertylistify-mysql.mysql.database.azure.com',
  database = 'propertylistify_database',
) {
  const vm3 = host === 'mysql';
  const root = process.cwd();
  const authority = resolveDatabaseAuthority({
    operation,
    ...(vm3 ? { gitIdentity: deriveGitWorktreeIdentity({
      repositoryRoot: root, gitCommonDirectory: root, worktreePath: root,
      branch: 'main', head: 'a'.repeat(40), originMainHead: 'a'.repeat(40), clean: true, registered: true,
    }) } : {}),
    explicitDatabaseUrl: vm3 ? 'mysql://propertylistify_vm3_inspector:private@mysql:3306/listify_property_sa'
      : `mysql://reader:private@${host}/${database}`,
    credentialClass: operation === 'release-reference-apply' ? 'migration' : 'read-only',
    processEnv: {
      NODE_ENV: 'production',
      APP_ENV: 'production',
      ...(vm3 ? { DATABASE_VM3_SERVER_UUID: '11111111-aaaa-bbbb-cccc-111111111111',
        DATABASE_VM3_CA_SHA256: createHash('sha256').update('fixture-ca').digest('hex'),
        ...(operation === 'release-reference-apply' ? {
          DATABASE_MIGRATION_URL: 'mysql://propertylistify_release_migrator:separate@mysql:3306/listify_property_sa',
        } : {}) }
        : { DATABASE_MIGRATION_URL: `mysql://migrator:separate@${host}/${database}` }),
    },
  });
  const decision = authorizeDatabaseOperation(authority, {
    approval: {
      actor: 'test',
      reference: 'TEST-PLACE-RELEASE',
      ...(vm3 ? { vm3Operation: operation, vm3Binding: authority.context.vm3!.digest, credentialClass: authority.context.credentialClass } : {}),
      operation,
      targetFingerprintHash: authority.context.targetFingerprintHash,
    },
    acknowledgement: expectedDatabaseAcknowledgement(authority.context),
  });
  return { authority, decision };
}
function fixture() {
  let snapshot = empty(),
    before = empty();
  const statements: string[] = [];
  const settings = {
    headCount: loadAndValidateMigrationManifest().orderedMigrations.length,
    physicalCount: 5,
    wrongOwner: false,
    failInsert: false,
    failInsertAt: 0,
    rollbackThrows: false,
    driftAfterInsert: false,
    releaseResult: 1 as unknown,
    releaseThrows: false,
    commitThrows: false,
  };
  const connection: AuthoritySqlConnection = {
    async execute(sql, values = []) {
      statements.push(sql);
      if (sql.includes('information_schema.tables'))
        return [
          values.includes('sql_migration_history')
            ? [{ table_name: 'sql_migration_history' }, { table_name: 'sql_migration_attempts' }]
            : tables.slice(0, settings.physicalCount).map(table_name => ({ table_name })),
        ];
      if (sql.includes('sql_migration_history'))
        return [
          loadAndValidateMigrationManifest()
            .orderedMigrations.slice(0, settings.headCount)
            .map(m => ({ filename: m.filename, checksum: m.checksum })),
        ];
      if (sql.includes('sql_migration_attempts')) return [[]];
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1, owner: 77 }]];
      if (sql.includes('IS_USED_LOCK'))
        return [[{ owner: settings.wrongOwner ? 78 : 77, current_id: 77 }]];
      const read = /FROM `(place(?:_name|_relationship|_evidence|_external_mapping)?)`$/.exec(sql);
      if (read) return [structuredClone(snapshot[read[1] as keyof PlaceReleaseRows])];
      const insert = /^INSERT INTO `(.*?)` \((.*?)\) VALUES/.exec(sql);
      if (insert) {
        if (
          settings.failInsert ||
          statements.filter(s => s.startsWith('INSERT')).length === settings.failInsertAt
        )
          throw new Error('injected insert failure');
        const table = insert[1] as keyof PlaceReleaseRows;
        const columns = insert[2].replace(/`/g, '').split(', ');
        for (let offset = 0; offset < values.length; offset += columns.length) {
          const row = Object.fromEntries(columns.map((c, i) => [c, values[offset + i]]));
          if (settings.driftAfterInsert && table === 'place') row.search_eligible = 0;
          snapshot[table].push(row);
        }
        return [{ insertId: snapshot[table].length }];
      }
      throw new Error(`Unexpected SQL ${sql}`);
    },
    async query(sql) {
      statements.push(sql);
      if (sql.includes('RELEASE_LOCK')) {
        if (settings.releaseThrows) throw new Error('injected cleanup failure');
        return [[{ released: settings.releaseResult }]];
      }
      if (sql === 'COMMIT' && settings.commitThrows) throw new Error('injected commit failure');
      if (sql === 'START TRANSACTION') before = structuredClone(snapshot);
      else if (sql === 'ROLLBACK') {
        if (settings.rollbackThrows) throw new Error('injected rollback failure');
        snapshot = before;
      } else if (sql !== 'COMMIT' && !sql.includes('RELEASE_LOCK'))
        throw new Error('Unexpected control SQL');
      return [[]];
    },
    async end() {},
  };
  return {
    connection,
    statements,
    settings,
    get snapshot() {
      return snapshot;
    },
  };
}
beforeEach(() => {
  // Shared integration setup needs the real driver before the fixture takes over.
  controls.connect.mockReset().mockRejectedValue(new Error('Unexpected MySQL connection'));
  const connection = vi.spyOn(mysql, 'createConnection').mockImplementation(controls.connect);
  controls.sourceVersion = 'source-1';
  controls.physicalDrift = false;
  controls.heldParent = false;
  return () => connection.mockRestore();
});
describe('governed national production Place reference release', () => {
  it('refuses an admitted package with unregistered licensing before target data reads or writes', async () => {
    const f = fixture();
    controls.sourceVersion = 'unlicensed';
    await expect(
      releaseCanonicalPlaces({ ...authority('release-reference-plan'), connection: f.connection }),
    ).rejects.toThrow(/unregistered licensing/);
    expect(f.statements).toEqual([]);
  });
  it('pins all provinces, releases OSM-only places with their attribution, and refuses a place without a province parent', () => {
    const p = loadPlaceReleaseCandidate();
    expect(p.pins.map(p => p.territoryId)).toEqual(
      loadPlaceAdmissionTerritoryRegistry(process.cwd()).registry.territories.map(
        t => t.territoryId,
      ),
    );
    expect(p.provinceIds).toHaveLength(9);
    // The release policy admits a traceable OSM-only place for search, so nothing is held.
    expect(p.heldPlaceIds).toHaveLength(0);
    expect(p.heldRows).toEqual({
      place: 0,
      place_name: 0,
      place_relationship: 0,
      place_evidence: 0,
      place_external_mapping: 0,
    });
    // The OSM-only place is released, and its licence classification and its attribution
    // survive the release.
    const osmOnly = p.desired.place.filter(
      row => row.licensing_classification === 'osm_only_odbl_provisional',
    );
    expect(osmOnly).toHaveLength(1);
    expect(osmOnly[0].search_eligible).toBe(1);
    expect(p.desired.place.every(p => p.publication_eligible === 0)).toBe(true);
    // No relationship widens a search scope, whatever the licence.
    expect(p.desired.place_relationship.every(p => p.search_scope_authorized === 0)).toBe(true);
    controls.heldParent = true;
    expect(() => loadPlaceReleaseCandidate()).toThrow(/province roots|lacks a bounded province parent/);
  });
  it('plans only reads, atomically applies and verifies, then repeats with zero inserts', async () => {
    const f = fixture();
    const p = await releaseCanonicalPlaces({
      ...authority('release-reference-plan'),
      connection: f.connection,
    });
    expect(p.readyForDataRelease).toBe(true);
    expect(f.statements.every(s => s.startsWith('SELECT'))).toBe(true);
    const a = await releaseCanonicalPlaces({
      ...authority('release-reference-apply'),
      connection: f.connection,
      expectedPlanDigest: p.planDigest!,
    });
    expect(a.pendingRows).toBe(0);
    expect(f.snapshot.place).toHaveLength(19);
    const inserts = f.statements.filter(s => s.startsWith('INSERT')).length;
    const next = await releaseCanonicalPlaces({
      ...authority('release-reference-plan'),
      connection: f.connection,
    });
    await releaseCanonicalPlaces({
      ...authority('release-reference-apply'),
      connection: f.connection,
      expectedPlanDigest: next.planDigest!,
    });
    expect(f.statements.filter(s => s.startsWith('INSERT'))).toHaveLength(inserts);
    await expect(
      releaseCanonicalPlaces({
        ...authority('release-reference-verify'),
        connection: f.connection,
      }),
    ).resolves.toMatchObject({ pendingRows: 0 });
    expect(f.statements.some(s => /UPDATE|DELETE|ON DUPLICATE/.test(s))).toBe(false);
  });
  it('checks the complete schema with the pinned VM3 inspector before the writer takes its lock', async () => {
    const f = fixture();
    const vm3 = (op: 'release-reference-plan' | 'release-reference-apply') =>
      authority(op, 'mysql', 'listify_property_sa');
    const plan = await releaseCanonicalPlaces({ ...vm3('release-reference-plan'), connection: f.connection });
    expect(controls.connect).not.toHaveBeenCalled();
    const session = {
      uuid: '11111111-aaaa-bbbb-cccc-111111111111',
      account_name: 'propertylistify_vm3_inspector@%',
      active_roles: 'NONE', version_string: '8.4.13', secure_transport: 1,
      casing: 0, partial_revokes: 0, session_zone: '+00:00',
    };
    const end = vi.fn(async () => {
      expect(f.statements.some(sql => sql.includes('GET_LOCK'))).toBe(false);
    });
    controls.connect.mockResolvedValue({
      execute: async (sql: string) => {
        if (sql.startsWith('SHOW')) return [[{ Value: 'TLS_AES_256_GCM_SHA384' }]];
        if (sql.startsWith('SELECT DATABASE()')) return [[{ database_name: 'listify_property_sa' }]];
        if (sql.startsWith('SET time_zone')) return [[]];
        if (sql.startsWith('SELECT @@server_uuid')) return [[session]];
        throw new Error('Unexpected inspector statement');
      },
      end,
    });
    const apply = () => releaseCanonicalPlaces({
      ...vm3('release-reference-apply'), connection: f.connection, expectedPlanDigest: plan.planDigest!,
    });
    session.account_name = 'propertylistify_release_migrator@%';
    await expect(apply()).rejects.toThrow(/connection failed/);
    session.account_name = 'propertylistify_vm3_inspector@%';
    controls.physicalDrift = true;
    await expect(apply()).rejects.toThrow(/physical schema/);
    expect(f.statements.some(sql => /GET_LOCK|INSERT|START TRANSACTION/.test(sql))).toBe(false);
    controls.physicalDrift = false;
    await expect(apply()).resolves.toMatchObject({ pendingRows: 0 });
    expect(controls.connect).toHaveBeenCalledTimes(3);
    expect(controls.connect.mock.calls[2][0]).toMatchObject({
      uri: expect.stringContaining('propertylistify_vm3_inspector:'),
      ssl: { verifyIdentity: true, rejectUnauthorized: true, ca: 'fixture-ca' },
    });
    expect(end).toHaveBeenCalledTimes(3);
    expect(f.snapshot.place).toHaveLength(19);
  });
  it('requires the specific portable endpoint even for a production database name', async () => {
    const f = fixture();
    f.settings.headCount = 97;
    f.settings.physicalCount = 0;
    const request = (host: string) => releaseCanonicalPlaces({
      ...authority('release-reference-plan', host, 'listify_property_sa'), connection: f.connection,
    });
    await expect(request('other.example')).rejects.toThrow(/exact governed production target/);
    await expect(request('mysql')).resolves.toMatchObject({ readyForDataRelease: false });
  });

  it('returns a prerequisite plan without an applicable digest when production lacks Place schema', async () => {
    const f = fixture();
    f.settings.headCount = 97;
    f.settings.physicalCount = 0;
    await expect(
      releaseCanonicalPlaces({ ...authority('release-reference-plan'), connection: f.connection }),
    ).resolves.toMatchObject({
      readyForDataRelease: false,
      head: '0096_user_founder_authority_unique.sql',
      planDigest: null,
    });
    expect(f.statements.every(s => s.startsWith('SELECT'))).toBe(true);
    await expect(
      releaseCanonicalPlaces({
        ...authority('release-reference-apply'),
        connection: f.connection,
        expectedPlanDigest: 'a'.repeat(64),
      }),
    ).rejects.toThrow(/migrations pending/);
    f.settings.physicalCount = 1;
    await expect(
      releaseCanonicalPlaces({ ...authority('release-reference-plan'), connection: f.connection }),
    ).rejects.toThrow(/partially materialised/);
  });
  it('refuses forged authority, other protected targets and physical constraint drift before writing', async () => {
    const f = fixture(),
      real = authority('release-reference-plan');
    await expect(
      releaseCanonicalPlaces({ ...real, decision: { ...real.decision }, connection: f.connection }),
    ).rejects.toThrow();
    await expect(
      previewCanonicalPlaceRelease({ ...real, connection: f.connection }),
    ).rejects.toThrow();
    expect(() => authority('release-reference-plan', 'other.example')).toThrow(/shared-remote/);
    controls.physicalDrift = true;
    await expect(releaseCanonicalPlaces({ ...real, connection: f.connection })).rejects.toThrow(
      /physical schema/,
    );
    expect(f.statements.some(s => s.startsWith('INSERT'))).toBe(false);
  });
  it('binds source pins and observed state; changed plans and lost lock ownership refuse before insertion', async () => {
    const f = fixture(),
      p = await releaseCanonicalPlaces({
        ...authority('release-reference-plan'),
        connection: f.connection,
      });
    controls.sourceVersion = 'source-2';
    await expect(
      releaseCanonicalPlaces({
        ...authority('release-reference-apply'),
        connection: f.connection,
        expectedPlanDigest: p.planDigest!,
      }),
    ).rejects.toThrow(/plan changed/);
    controls.sourceVersion = 'source-1';
    f.settings.wrongOwner = true;
    await expect(
      releaseCanonicalPlaces({
        ...authority('release-reference-apply'),
        connection: f.connection,
        expectedPlanDigest: p.planDigest!,
      }),
    ).rejects.toThrow(/lock\/session/);
    expect(f.snapshot).toEqual(empty());
  });
  it.each(['insert', 'post-write'])('rolls back %s failure before commit', async failure => {
    const f = fixture(),
      p = await releaseCanonicalPlaces({
        ...authority('release-reference-plan'),
        connection: f.connection,
      });
    if (failure === 'insert') f.settings.failInsert = true;
    else f.settings.driftAfterInsert = true;
    await expect(
      releaseCanonicalPlaces({
        ...authority('release-reference-apply'),
        connection: f.connection,
        expectedPlanDigest: p.planDigest!,
      }),
    ).rejects.toThrow();
    expect(f.snapshot).toEqual(empty());
    expect(f.statements).toContain('ROLLBACK');
    expect(f.statements).not.toContain('COMMIT');
  });
  it('refuses same-count identity/value drift and foreign evidence; verify refuses partial data', async () => {
    const p = loadPlaceReleaseCandidate(),
      stored = structuredClone(p.desired);
    stored.place[0].search_eligible = 0;
    expect(() => reconcilePlaceRelease(p.desired, stored)).toThrow(/values drift/);
    const foreign = structuredClone(p.desired);
    foreign.place[0].place_id = 'pl-place-01-ffffffffffffffffffffffff';
    expect(() => reconcilePlaceRelease(p.desired, foreign)).toThrow(/foreign/);
    const evidence = structuredClone(p.desired);
    evidence.place_evidence[0].provider_record_id = 'unreviewed-provider-record';
    expect(() => reconcilePlaceRelease(p.desired, evidence)).toThrow(/foreign/);
    await expect(
      releaseCanonicalPlaces({
        ...authority('release-reference-verify'),
        connection: fixture().connection,
      }),
    ).rejects.toThrow(/incomplete/);
  });
});

describe('release review regressions', () => {
  const signal = (kind: string, priority = 0) => ({
    place_id: null,
    evidence_kind: kind,
    evidence_state: 'recorded',
    subject: 'missing locality',
    provider: 'property_listify_search',
    provider_record_id: null,
    research_priority: priority,
    note: `search_coverage_signal:${kind};no Place may be created from this signal; it is research-priority input only`,
  });
  it('verifies and replays with zero writes after unresolved, ambiguous and repeated coverage signals', async () => {
    const f = fixture();
    const plan = await releaseCanonicalPlaces({
      ...authority('release-reference-plan'),
      connection: f.connection,
    });
    await releaseCanonicalPlaces({
      ...authority('release-reference-apply'),
      connection: f.connection,
      expectedPlanDigest: plan.planDigest!,
    });
    const clean = await releaseCanonicalPlaces({
      ...authority('release-reference-plan'),
      connection: f.connection,
    });
    for (const row of [
      signal('unresolved_query'),
      signal('ambiguous_query'),
      signal('unresolved_query', 1),
    ]) {
      f.snapshot.place_evidence.push(row);
      const verified = await releaseCanonicalPlaces({
        ...authority('release-reference-verify'),
        connection: f.connection,
      });
      expect(verified.planDigest).toBe(clean.planDigest);
      const replay = await releaseCanonicalPlaces({
        ...authority('release-reference-apply'),
        connection: f.connection,
        expectedPlanDigest: clean.planDigest!,
      });
      expect(replay).toMatchObject({ writtenRows: 0, insertStatements: 0 });
    }
    expect(f.snapshot.place_evidence.filter(r => r.place_id === null)).toHaveLength(3);
    f.snapshot.place_evidence[0].note = 'unauthorised reference amendment';
    await expect(
      releaseCanonicalPlaces({
        ...authority('release-reference-verify'),
        connection: f.connection,
      }),
    ).rejects.toThrow(/drift/);
  });
  it.each([
    'place_id',
    'provider',
    'provider_record_id',
    'evidence_state',
    'subject',
    'research_priority',
    'note',
  ])('rejects malformed operational %s', field => {
    const desired = loadPlaceReleaseCandidate().desired;
    const stored = structuredClone(desired);
    stored.place_evidence.push({
      ...signal('unresolved_query'),
      [field]: field === 'subject' ? '' : 'unauthorised',
    });
    expect(() => reconcilePlaceRelease(desired, stored)).toThrow();
  });
  it.each([0, null, 'exception'])(
    'never reports success when lock release returns %s',
    async result => {
      const f = fixture();
      const plan = await releaseCanonicalPlaces({
        ...authority('release-reference-plan'),
        connection: f.connection,
      });
      f.settings.releaseResult = result;
      f.settings.releaseThrows = result === 'exception';
      await expect(
        releaseCanonicalPlaces({
          ...authority('release-reference-apply'),
          connection: f.connection,
          expectedPlanDigest: plan.planDigest!,
        }),
      ).rejects.toMatchObject({ outcome: 'committed-cleanup-failed' });
      expect(f.statements.filter(s => s === 'COMMIT')).toHaveLength(1);
    },
  );
  it('preserves the original insert failure when cleanup also fails', async () => {
    const f = fixture();
    const plan = await releaseCanonicalPlaces({
      ...authority('release-reference-plan'),
      connection: f.connection,
    });
    f.settings.failInsert = true;
    f.settings.releaseThrows = true;
    await expect(
      releaseCanonicalPlaces({
        ...authority('release-reference-apply'),
        connection: f.connection,
        expectedPlanDigest: plan.planDigest!,
      }),
    ).rejects.toMatchObject({
      outcome: 'not-committed',
      cause: { message: 'injected insert failure' },
      cleanupError: { message: 'injected cleanup failure' },
    });
    expect(f.snapshot).toEqual(empty());
  });
  it('marks a failed COMMIT response uncertain and never retries or claims rollback', async () => {
    const f = fixture();
    const plan = await releaseCanonicalPlaces({
      ...authority('release-reference-plan'),
      connection: f.connection,
    });
    f.settings.commitThrows = true;
    await expect(
      releaseCanonicalPlaces({
        ...authority('release-reference-apply'),
        connection: f.connection,
        expectedPlanDigest: plan.planDigest!,
      }),
    ).rejects.toMatchObject({ outcome: 'commit-uncertain' });
    expect(f.statements.filter(s => s === 'COMMIT')).toHaveLength(1);
    expect(f.statements).not.toContain('ROLLBACK');
  });
  it('bounds batches by rows, parameters and UTF-8 payload, including exact boundaries', () => {
    const row = loadPlaceReleaseCandidate().desired.place_evidence[0];
    const rows = Array(501).fill(row);
    expect([...buildPlaceReleaseBatches('place_evidence', rows)].map(b => b.rows)).toEqual([
      250, 250, 1,
    ]);
    expect(
      [
        ...buildPlaceReleaseBatches('place_evidence', rows.slice(0, 3), {
          rows: 250,
          parameters: 16,
          payloadBytes: 262144,
        }),
      ].map(b => b.rows),
    ).toEqual([2, 1]);
    const unicode = { ...row, note: '地'.repeat(100) };
    const one = [...buildPlaceReleaseBatches('place_evidence', [unicode])][0];
    expect(
      [
        ...buildPlaceReleaseBatches('place_evidence', [unicode, unicode], {
          rows: 250,
          parameters: 4096,
          payloadBytes: one.estimatedPayloadBytes,
        }),
      ].map(b => b.rows),
    ).toEqual([1, 1]);
    expect(() => [
      ...buildPlaceReleaseBatches('place_evidence', [unicode], {
        rows: 250,
        parameters: 4096,
        payloadBytes: one.estimatedPayloadBytes - 1,
      }),
    ]).toThrow(/single row/);
    expect([...buildPlaceReleaseBatches('place_evidence', [])]).toEqual([]);
  });
});

describe('multi-batch transactional failures', () => {
  it.each([false, true])(
    'retains rollback outcome after a later batch failure: rollback fails=%s',
    async rollbackThrows => {
      const f = fixture();
      const p = await releaseCanonicalPlaces({
        ...authority('release-reference-plan'),
        connection: f.connection,
      });
      f.settings.failInsertAt = 2;
      f.settings.rollbackThrows = rollbackThrows;
      f.settings.releaseResult = 0;
      await expect(
        releaseCanonicalPlaces({
          ...authority('release-reference-apply'),
          connection: f.connection,
          expectedPlanDigest: p.planDigest!,
        }),
      ).rejects.toMatchObject({
        outcome: rollbackThrows ? 'rollback-uncertain' : 'not-committed',
        cause: { message: 'injected insert failure' },
        cleanupError: { message: 'Place release lock cleanup unsuccessful.' },
      });
      expect(f.statements.filter(s => s.startsWith('INSERT'))).toHaveLength(2);
      expect(f.statements).not.toContain('COMMIT');
      if (!rollbackThrows) expect(f.snapshot).toEqual(empty());
    },
  );
});
