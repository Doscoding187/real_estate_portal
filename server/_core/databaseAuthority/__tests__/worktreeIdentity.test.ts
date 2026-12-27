import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { authorizeDatabaseOperation } from '../authorization';
import { resolveDatabaseAuthority } from '../context';
import { readRuntimeWorktreeIdentity } from '../worktreeIdentity';

const temporaryRoots: string[] = [];

function temporaryArtifact() {
  const root = mkdtempSync(join(tmpdir(), 'property-listify-railway-artifact-'));
  temporaryRoots.push(root);
  return root;
}

afterEach(() => {
  while (temporaryRoots.length) {
    rmSync(temporaryRoots.pop()!, { recursive: true, force: true });
  }
});

describe('runtime worktree identity', () => {
  it('derives a non-local identity for a Railway artifact without Git metadata', () => {
    const artifact = temporaryArtifact();
    const identity = readRuntimeWorktreeIdentity(artifact, {
      env: {
        RAILWAY_ENVIRONMENT: 'production',
        RAILWAY_GIT_COMMIT_SHA: 'a'.repeat(40),
      },
    });

    expect(identity).toMatchObject({
      repositoryRoot: resolve(artifact),
      gitCommonDirectory: resolve(artifact),
      worktreePath: resolve(artifact),
      branch: 'railway/production',
      head: 'a'.repeat(40),
      registered: false,
      clean: false,
    });
  });

  it('derives a non-local identity for an Azure Container Apps artifact without Git metadata', () => {
    const artifact = temporaryArtifact();
    const identity = readRuntimeWorktreeIdentity(artifact, {
      env: {
        CONTAINER_APP_NAME: 'ca-property-listify-prod',
        CONTAINER_APP_REVISION: 'ca-property-listify-prod--abc1234',
        BUILD_SHA: 'c'.repeat(40),
      },
    });

    expect(identity).toMatchObject({
      repositoryRoot: resolve(artifact),
      gitCommonDirectory: resolve(artifact),
      worktreePath: resolve(artifact),
      branch: 'azure-container-apps/ca-property-listify-prod',
      head: 'c'.repeat(40),
      registered: false,
      clean: false,
    });
  });

  it('continues to fail closed outside hosted deployment identity when Git metadata is unavailable', () => {
    const artifact = temporaryArtifact();

    expect(() => readRuntimeWorktreeIdentity(artifact, { env: {} })).toThrow();
  });

  it('keeps Railway production runtime connection authorization protected', () => {
    const artifact = temporaryArtifact();
    const centralPath = join(artifact, 'absent-central.env');
    const authority = resolveDatabaseAuthority({
      operation: 'runtime-connect',
      cwd: artifact,
      centralPath,
      processEnv: {
        APP_ENV: 'production',
        NODE_ENV: 'production',
        RAILWAY_ENVIRONMENT: 'production',
        RAILWAY_GIT_COMMIT_SHA: 'b'.repeat(40),
        DATABASE_CREDENTIAL_CLASS: 'runtime',
        DATABASE_URL:
          'mysql://runtime:secret@remote.mysql.example.test:4000/listify_property_sa?sslaccept=strict',
      },
    });

    expect(authority.context).toMatchObject({
      targetClass: 'production',
      credentialClass: 'runtime',
      worktree: {
        registered: false,
        clean: false,
        branch: 'railway/production',
      },
    });

    expect(() => authorizeDatabaseOperation(authority, { root: process.cwd() })).toThrow(
      'protected target requires an exact operation and fingerprint approval',
    );
  });
});

describe('portable production artifact', () => {
  const runtime = (role: 'api' | 'worker') => ({
    NODE_ENV: 'production', APP_ENV: 'production', BUILD_SHA: 'd'.repeat(40),
    LISTIFY_PROCESS_ROLE: role,
    DATABASE_CREDENTIAL_CLASS: role === 'api' ? 'runtime' : 'worker',
    DATABASE_VM3_SERVER_UUID: '12345678-1234-1234-1234-123456789abc', DATABASE_VM3_CA_SHA256: 'a'.repeat(64),
    DATABASE_URL: `mysql://${role === 'api' ? 'propertylistify_app_runtime' : 'propertylistify_job_worker'}:dummy@mysql:3306/listify_property_sa?sslaccept=strict`,
  });

  it.each(['api', 'worker'] as const)('preserves protected approval for %s without Git', role => {
    const cwd = temporaryArtifact();
    const operation = role === 'api' ? 'runtime-connect' : 'worker-connect';
    const authority = resolveDatabaseAuthority({ cwd, operation, processEnv: runtime(role) });
    expect(authority.context.targetClass).toBe('production');
    expect(authority.context.worktree).toMatchObject({ registered: false, clean: false });
    expect(authority.context.tls).toMatchObject({ required: true, certificateVerificationRequired: true });
    expect(() => authorizeDatabaseOperation(authority, { root: process.cwd() })).toThrow(/approval/);
    expect(() => authorizeDatabaseOperation(authority, {
      root: process.cwd(),
      approval: { operation, actor: 'test', reference: 'fixture',
        vm3Binding: authority.context.vm3!.digest, credentialClass: authority.context.credentialClass,
        targetFingerprintHash: authority.context.targetFingerprintHash },
    })).not.toThrow();
  });

  it('refuses foreign targets, privileged inputs, conflicting roles and incomplete builds', () => {
    const cwd = temporaryArtifact();
    const env = runtime('api');
    for (const change of [
      { BUILD_SHA: 'abc' }, { DATABASE_CREDENTIAL_CLASS: 'worker' },
      { DATABASE_URL: env.DATABASE_URL.replace('@mysql:', '@other:') },
      { DATABASE_MIGRATION_URL: env.DATABASE_URL }, { RAILWAY_ENVIRONMENT: 'production' },
    ]) {
      expect(() => resolveDatabaseAuthority({
        cwd, operation: 'runtime-connect', processEnv: { ...env, ...change },
      })).toThrow(/Portable/);
    }
    expect(() => resolveDatabaseAuthority({
      cwd, operation: 'worker-connect', processEnv: env,
    })).toThrow(/Portable/);
  });
});
