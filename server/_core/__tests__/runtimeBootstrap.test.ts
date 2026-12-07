import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  assertDeployedTrustProxyConfiguration,
  loadAppRuntimeEnv,
  resolveAppRuntimeEnv,
  resolveHttpListenHost,
} from '../runtimeBootstrap';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function createTempEnvDir(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-bootstrap-'));
  tempDirs.push(dir);

  for (const [name, contents] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), contents, 'utf8');
  }

  return dir;
}

describe('resolveAppRuntimeEnv', () => {
  it('prefers deployment environment hints over NODE_ENV', () => {
    expect(
      resolveAppRuntimeEnv({
        NODE_ENV: 'development',
        RAILWAY_ENVIRONMENT: 'production',
      } as NodeJS.ProcessEnv),
    ).toBe('production');
  });

  it('normalizes APP_ENV aliases and capitalization', () => {
    expect(
      resolveAppRuntimeEnv({
        APP_ENV: 'prod',
        NODE_ENV: 'development',
      } as NodeJS.ProcessEnv),
    ).toBe('production');

    expect(
      resolveAppRuntimeEnv({
        APP_ENV: 'stage',
        NODE_ENV: 'development',
      } as NodeJS.ProcessEnv),
    ).toBe('staging');

    expect(
      resolveAppRuntimeEnv({
        APP_ENV: 'Production',
        NODE_ENV: 'development',
      } as NodeJS.ProcessEnv),
    ).toBe('production');
  });
});

describe('assertDeployedTrustProxyConfiguration', () => {
  it('requires an explicit positive hop count in production', () => {
    expect(() =>
      assertDeployedTrustProxyConfiguration({ APP_ENV: 'production', TRUST_PROXY: 'false' }),
    ).toThrow('TRUST_PROXY must be the exact positive number');

    expect(() =>
      assertDeployedTrustProxyConfiguration({ APP_ENV: 'production', TRUST_PROXY: '1' }),
    ).not.toThrow();
  });
});

describe('loadAppRuntimeEnv', () => {
  it('loads .env.local over .env when no explicit caller value exists', () => {
    const cwd = createTempEnvDir({
      '.env': 'DATABASE_URL=mysql://user:pass@host/base\nSHARED=from-env\n',
      '.env.local': 'DATABASE_URL=mysql://user:pass@host/local\n',
    });
    const env = {} as NodeJS.ProcessEnv;

    const result = loadAppRuntimeEnv({ cwd, env });

    expect(result.runtimeEnv).toBe('development');
    expect(result.loadedFiles).toEqual(['.env', '.env.local']);
    expect(env.DATABASE_URL).toBe('mysql://user:pass@host/local');
    expect(env.DATABASE_AUTHORITY_DATABASE_URL_SOURCE).toBe('runtime-bootstrap-file');
    expect(env.SHARED).toBe('from-env');
  });

  it('preserves an explicit caller target instead of overwriting it from files', () => {
    const cwd = createTempEnvDir({
      '.env': 'DATABASE_URL=mysql://user:pass@host/base\n',
      '.env.local': 'DATABASE_URL=mysql://user:pass@host/local\n',
    });
    const env = {
      DATABASE_URL: 'mysql://user:pass@host/explicit',
    } as NodeJS.ProcessEnv;

    loadAppRuntimeEnv({ cwd, env });

    expect(env.DATABASE_URL).toBe('mysql://user:pass@host/explicit');
    expect(env.DATABASE_AUTHORITY_DATABASE_URL_SOURCE).toBe('explicit-process');
  });

  it('loads .env.production in production instead of .env.local', () => {
    const cwd = createTempEnvDir({
      '.env': 'DATABASE_URL=mysql://user:pass@host/base\n',
      '.env.local': 'DATABASE_URL=mysql://user:pass@host/local\n',
      '.env.production': 'DATABASE_URL=mysql://user:pass@host/prod\n',
    });
    const env = { NODE_ENV: 'production' } as NodeJS.ProcessEnv;

    const result = loadAppRuntimeEnv({ cwd, env });

    expect(result.runtimeEnv).toBe('production');
    expect(result.loadedFiles).toEqual(['.env', '.env.production']);
    expect(env.DATABASE_URL).toBe('mysql://user:pass@host/prod');
  });

  it('never promotes a migration credential from a runtime environment file', () => {
    const cwd = createTempEnvDir({
      '.env.production':
        'DATABASE_URL=mysql://user:pass@host/prod\nDATABASE_MIGRATION_URL=mysql://migration:secret@host/prod\n',
    });
    const env = { NODE_ENV: 'production' } as NodeJS.ProcessEnv;

    loadAppRuntimeEnv({ cwd, env });

    expect(env.DATABASE_URL).toBe('mysql://user:pass@host/prod');
    expect(env.DATABASE_MIGRATION_URL).toBeUndefined();
  });
});

describe('local visual journey listener', () => {
  const local = {
    PROPERTY_LISTIFY_LOCAL_VISUAL_JOURNEY: 'true',
    NODE_ENV: 'test',
    APP_ENV: 'test',
    DATABASE_AUTHORITY_PARENT_FINGERPRINT: 'owned-target',
    DATABASE_AUTHORITY_CORRELATION_ID: 'local-run',
  };
  it('binds the governed demo exclusively to loopback', () => {
    expect(resolveHttpListenHost(local)).toBe('127.0.0.1');
    expect(resolveHttpListenHost({ NODE_ENV: 'production' })).toBe('0.0.0.0');
  });
  it.each([
    { APP_ENV: 'production' },
    { NODE_ENV: 'development' },
    { DATABASE_AUTHORITY_PARENT_FINGERPRINT: '' },
    { DATABASE_AUTHORITY_CORRELATION_ID: '' },
    { RAILWAY_ENVIRONMENT_NAME: 'production' },
    { VERCEL_ENV: 'preview' },
  ])('rejects an unwrapped or deployed demo %j', override => {
    expect(() => resolveHttpListenHost({ ...local, ...override })).toThrow('authority-wrapped');
  });
});

describe('local parity listener', () => {
  const local = {
    PROPERTY_LISTIFY_LOCAL_PARITY_PREVIEW: '1',
    NODE_ENV: 'development',
    APP_ENV: 'development',
  };

  it('binds the local parity API to IPv4 loopback', () => {
    expect(resolveHttpListenHost(local)).toBe('127.0.0.1');
  });

  it.each([
    { NODE_ENV: 'production' },
    { APP_ENV: 'production' },
    { RAILWAY_ENVIRONMENT: 'production' },
    { VERCEL_ENV: 'production' },
    { CONTAINER_APP_NAME: 'hosted-api' },
  ])('refuses hosted or non-development parity mode: %j', override => {
    expect(() => resolveHttpListenHost({ ...local, ...override })).toThrow('undeployed development');
  });
});
