import { authorizeDatabaseOperation } from '../server/_core/databaseAuthority/authorization';
import { createLocalAccountInventoryConnection } from '../server/_core/databaseAuthority/connectionAuthority';
import { resolveDatabaseAuthority } from '../server/_core/databaseAuthority/context';
import {
  assertLocalWorktreeIdentityPreflightBinding,
  deriveLocalWorktreeIdentityPreflightTarget,
  inspectLocalWorktreeIdentityPreflight,
  type IdentityPreflightExpectation,
} from '../server/_core/databaseAuthority/localWorktreeIdentityPreflight';
import { readRuntimeWorktreeIdentity } from '../server/_core/databaseAuthority/worktreeIdentity';

function option(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv
    .slice(2)
    .find(value => value.startsWith(prefix))
    ?.slice(prefix.length);
}

function assertOnlyApprovedOptions(): void {
  const allowed = new Set([
    '--database=',
    '--ownership-key=',
    '--target-fingerprint=',
    '--target-fingerprint-hash=',
  ]);
  const seen = new Set<string>();
  for (const argument of process.argv.slice(2)) {
    const prefix = [...allowed].find(candidate => argument.startsWith(candidate));
    if (!prefix || seen.has(prefix)) {
      throw new Error(
        'Identity preflight refused: options are outside its fixed read-only interface.',
      );
    }
    seen.add(prefix);
  }
  if (seen.size !== allowed.size) {
    throw new Error('Identity preflight requires exact target, owner, and fingerprint assertions.');
  }
}

function requiredOption(name: string): string {
  const value = option(name)?.trim();
  if (!value) throw new Error(`Identity preflight requires --${name}=... .`);
  return value;
}

function expectedTarget(): IdentityPreflightExpectation {
  return {
    databaseName: requiredOption('database'),
    ownershipKey: requiredOption('ownership-key'),
    targetFingerprint: requiredOption('target-fingerprint'),
    targetFingerprintHash: requiredOption('target-fingerprint-hash'),
  };
}

async function main(): Promise<void> {
  assertOnlyApprovedOptions();
  const expected = expectedTarget();
  const identity = readRuntimeWorktreeIdentity(process.cwd());
  const databaseUrl = deriveLocalWorktreeIdentityPreflightTarget({ identity, expected });
  const authority = resolveDatabaseAuthority({
    operation: 'database-identity-inventory',
    credentialClass: 'lifecycle-admin',
    explicitDatabaseUrl: databaseUrl,
  });

  // Check the exact expected binding and private ownership profile before a
  // socket connection can be opened. These flags assert the current target;
  // they do not select or override it.
  assertLocalWorktreeIdentityPreflightBinding({ authority, expected });
  const decision = authorizeDatabaseOperation(authority);
  const connection = await createLocalAccountInventoryConnection(authority, decision);
  try {
    const report = await inspectLocalWorktreeIdentityPreflight({
      authority,
      decision,
      connection,
      expected,
    });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } finally {
    await connection.end();
  }
}

if (process.argv[1]?.endsWith('databaseAuthorityIdentityPreflight.ts')) {
  main().catch(error => {
    const message = error instanceof Error ? error.message : 'Identity preflight failed.';
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
