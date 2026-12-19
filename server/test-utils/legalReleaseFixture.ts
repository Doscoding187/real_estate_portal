import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/mysql2';
import * as schema from '../../drizzle/schema';
import { legalReleaseContentDigest } from '../services/legalAcceptancePolicy';
import { resolveDatabaseAuthority } from '../_core/databaseAuthority/context';
import { authorizeDatabaseOperation } from '../_core/databaseAuthority/authorization';
import { createAuthoritySqlConnection } from '../_core/databaseAuthority/connectionAuthority';

/** Synthetic fixture for an already-authorized isolated test database only. */
export async function installSyntheticLegalRelease(options?: { reuseLocalBillingFixture: true }) {
  const isVitest = process.env.VITEST === 'true';
  const isPlaywrightWorker =
    process.env.NODE_ENV === 'test' &&
    process.env.APP_ENV === 'test' &&
    typeof process.env.TEST_WORKER_INDEX === 'string' &&
    /^\d+$/.test(process.env.TEST_WORKER_INDEX);
  if (!isVitest && !isPlaywrightWorker)
    throw new Error('Synthetic legal releases are isolated test fixtures only');
  const authority = resolveDatabaseAuthority({ operation: 'test-fixture' });
  const decision = authorizeDatabaseOperation(authority);
  if (!['disposable-worktree', 'disposable-test'].includes(authority.context.targetClass))
    throw new Error('Synthetic legal releases require an owned disposable test target');
  // CI runtime credentials intentionally cannot write approved-copy tables.
  // Fixture creation uses the separate, authorized test-fixture channel.
  const connection = await createAuthoritySqlConnection(authority, decision);
  const db = drizzle(connection as never, { schema, mode: 'default' });
  try {
    // Local legal evidence is append-only. Never replace a real release or
    // request DELETE privileges to clean up a disposable billing fixture.
    const reuse =
      options?.reuseLocalBillingFixture && authority.context.targetClass === 'disposable-worktree';
    const [original] = await db
      .select()
      .from(schema.legalActiveRelease)
      .where(eq(schema.legalActiveRelease.purpose, 'account_registration'));
    const bundleId = (reuse && original?.bundleId) || `synthetic-test-${randomUUID()}`;
    const content = {
      formatVersion: 1 as const,
      bundleId,
      effectiveAt: '2026-01-01T00:00:00.000Z',
      terms: {
        version: 'test-terms',
        content: 'Synthetic purchase Terms for isolated tests only.',
      },
      privacy: { version: 'test-privacy', content: 'Synthetic notice for isolated tests only.' },
    };
    const release = {
      bundleId,
      formatVersion: 1,
      effectiveAt: content.effectiveAt,
      termsVersion: content.terms.version,
      termsContent: content.terms.content,
      privacyVersion: content.privacy.version,
      privacyContent: content.privacy.content,
      approvalReference: 'SYNTHETIC-TEST-ONLY',
      approvalActor: 'Test fixture',
      approvedAt: content.effectiveAt,
      contentSha256: legalReleaseContentDigest(content),
    };
    if (reuse && original) {
      const [stored] = await db
        .select()
        .from(schema.legalReleases)
        .where(eq(schema.legalReleases.bundleId, bundleId));
      if (
        !bundleId.startsWith('synthetic-test-') ||
        !stored ||
        Object.entries(release).some(([key, value]) => stored[key as keyof typeof stored] !== value)
      ) {
        throw new Error('Billing tests require an empty or matching synthetic legal release.');
      }
    } else {
      await db.transaction(async tx => {
        await tx.insert(schema.legalReleases).values(release);
        const pointer = tx
          .insert(schema.legalActiveRelease)
          .values({ purpose: 'account_registration', bundleId });
        if (reuse) await pointer;
        else await pointer.onDuplicateKeyUpdate({ set: { bundleId } });
      });
    }
    return {
      registrationChoice: { bundleId, termsAccepted: true as const },
      choice: { bundleId, termsAccepted: true as const, purchaseAccepted: true as const },
      cleanup: async () => {
        try {
          if (reuse) return;
          await db.transaction(async tx => {
            await tx
              .delete(schema.userLegalAcceptances)
              .where(eq(schema.userLegalAcceptances.bundleId, bundleId));
            if (original)
              await tx
                .update(schema.legalActiveRelease)
                .set({ bundleId: original.bundleId })
                .where(eq(schema.legalActiveRelease.bundleId, bundleId));
            else
              await tx
                .delete(schema.legalActiveRelease)
                .where(eq(schema.legalActiveRelease.bundleId, bundleId));
            await tx
              .delete(schema.legalReleases)
              .where(eq(schema.legalReleases.bundleId, bundleId));
          });
        } finally {
          await connection.end();
        }
      },
    };
  } catch (error) {
    await connection.end();
    throw error;
  }
}
