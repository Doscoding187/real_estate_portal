import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as schema from '../../drizzle/schema';
import { normalizedDesiredSchema } from '../_core/databaseAuthority/schemaCongruency';

const approved = {
  '0091_transactional_email_deliveries.sql':
    'f449f6485d7bc3bdbf53b83988cc9d92b1fa844a7f3079cc12dee5bdabcef813',
  '0092_transactional_email_attempts.sql':
    '74217052481a7ad26dfddf4ac0f66e9b0c93e4c9dfdf9e20818b2ce45b2cc927',
  '0093_user_onboarding_state_primary_key.sql':
    'fec12311f637e143f36d540e1faf07155c2035fdfeaa159466b14817dc990882',
  '0094_content_topics_primary_key.sql':
    '0645a178f556e24fa170d41b07a8ac73cff4e9404beedf1660a2bf54e72b4124',
};

describe('B08 integration preserves established objects without granting rehearsal release authority', () => {
  it('keeps the registration revoked while binding the declared 0111-to-0197 window', () => {
    const registration = JSON.parse(
      readFileSync('docs/database-authority/disposable-rehearsal-authorization.json', 'utf8'),
    );
    expect(registration.status).toBe('revoked');
    expect(registration.authorizationLive).toBe(false);
    expect(registration.acceptedOldHead).toBe('0111_properties_canonical_place_reference_fk.sql');
    expect(registration.expectedHead).toBe('0197_drop_seller_prospects_province.sql');
    expect(registration.manifestDigest).toBe(
      '4995e36715e60856bb87d925dd0eff03bcdccfcc50e1180648684c3bd2787e41',
    );
    expect(registration.modelDigest).toBe(
      'a8ca8cf34bb3627594eab1b722b85115c6460225a0165db7992228a8547798e9',
    );
    // The closed 0197 head is still tied to the frozen 0197-release manifest.
    const frozenManifestSource = readFileSync(
      'docs/database-authority/evidence/rehearsal-source-20261105/server/migrations/manifest.json',
      'utf8',
    );
    expect(JSON.parse(frozenManifestSource).expectedHead).toBe(registration.expectedHead);
    expect(createHash('sha256').update(frozenManifestSource).digest('hex')).toBe(
      registration.manifestDigest,
    );
  });
  it('keeps the current registration revoked and pending while binding the declared 0205-to-0218 window', () => {
    const registration = JSON.parse(
      readFileSync('docs/database-authority/disposable-rehearsal-authorization-20261212.json', 'utf8'),
    );
    const manifest = JSON.parse(readFileSync('server/migrations/manifest.json', 'utf8'));
    expect(registration.status).toBe('revoked');
    expect(registration.authorizationLive).toBe(false);
    expect(registration.acceptedOldHead).toBe('0205_location_billboard_campaign_destination.sql');
    expect(registration.expectedHead).toBe('0218_sl_place_publication_lifecycle.sql');
    expect(manifest.expectedHead).toBe(registration.expectedHead);
    expect(registration.manifestDigest).toBe(
      '6a08b783f489a683b2274ac68c83e81c220d4cd8ac9803130e4f76edcde02ac8',
    );
    expect(registration.modelDigest).toBe(
      '981d468cae334e4a1635c414a9e407c0fd03fcb0ad75de799412a035d82859fc',
    );
  });
  it('preserves the four established migration byte identities and lineage', () => {
    const manifest = JSON.parse(readFileSync('server/migrations/manifest.json', 'utf8'));
    expect(
      manifest.migrations.find(
        (entry: { filename: string }) => entry.filename === '0095_user_founder_authority.sql',
      ).parent,
    ).toBe('0094_content_topics_primary_key.sql');
    let parent = '0090_retire_disconnected_boost_campaigns.sql';
    for (const [filename, checksum] of Object.entries(approved)) {
      expect(
        createHash('sha256')
          .update(readFileSync(`server/migrations/${filename}`))
          .digest('hex'),
      ).toBe(checksum);
      const entry = manifest.migrations.find(
        (item: { filename: string }) => item.filename === filename,
      );
      expect(entry).toMatchObject({ checksum, parent });
      expect(entry.parentChecksum).toBe(
        manifest.migrations.find((item: { filename: string }) => item.filename === parent).checksum,
      );
      parent = filename;
    }
  });

  it('integrates email identity, lease indexes and restrictive relationships without sending', () => {
    const desired = normalizedDesiredSchema(schema);
    const deliveries = desired.tables.find(t => t.name === 'transactional_email_deliveries')!;
    const attempts = desired.tables.find(t => t.name === 'transactional_email_attempts')!;
    expect(deliveries.indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ unique: true, columns: ['delivery_key'] }),
        expect.objectContaining({ columns: ['state', 'next_attempt_at'] }),
        expect.objectContaining({ columns: ['state', 'claim_expires_at'] }),
      ]),
    );
    expect(attempts.indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ unique: true, columns: ['delivery_id', 'attempt_number'] }),
        expect.objectContaining({ unique: true, columns: ['claim_token'] }),
      ]),
    );
    expect(attempts.foreignKeys).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          referencedTable: 'transactional_email_deliveries',
          onDelete: 'restrict',
        }),
      ]),
    );
    expect(deliveries.foreignKeys).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ referencedTable: 'users', onDelete: 'restrict' }),
      ]),
    );
    for (const table of [deliveries, attempts]) {
      expect(
        table.columns.find(c => c.name === (table === deliveries ? 'created_at' : 'claimed_at'))
          ?.type,
      ).toBe('timestamp(6)');
    }
    expect(desired.tables.find(t => t.name === 'user_onboarding_state')?.indexes).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'PRIMARY', columns: ['user_id'] })]),
    );
    expect(desired.tables.find(t => t.name === 'content_topics')?.indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'PRIMARY', columns: ['content_id', 'topic_id'] }),
      ]),
    );
  });
});
