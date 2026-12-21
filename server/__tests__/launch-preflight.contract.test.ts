import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatLaunchPreflight, runLaunchPreflight } from '../_core/launchPreflight';

function readRepoFile(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
}

function productionEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'production',
    APP_ENV: 'production',
    DATABASE_URL: 'mysql://listify:secret@db.propertylistifysa.co.za:3306/listify_property_sa',
    JWT_SECRET: 'production-session-secret-with-more-than-32-characters',
    APP_URL: 'https://propertylistifysa.co.za',
    NEXT_PUBLIC_APP_URL: 'https://propertylistifysa.co.za',
    VITE_APP_URL: 'https://propertylistifysa.co.za',
    VITE_API_URL: 'https://api.propertylistifysa.co.za',
    TRUST_PROXY: '1',
    MEDIA_STORAGE_ADAPTER: 's3',
    MEDIA_UPLOAD_TOKEN_SECRET: 'strong-production-media-token-secret-with-unique-material',
    AWS_REGION: 'af-south-1',
    AWS_ACCESS_KEY_ID: 'AKIAPRODUCTIONKEY',
    AWS_SECRET_ACCESS_KEY: 'production-media-secret',
    S3_BUCKET_NAME: 'listify-public-media-prod',
    BILLING_EFT_ACCOUNT_NAME: 'Property Listify SA Pty Ltd',
    BILLING_EFT_BANK_NAME: 'Launch Bank',
    BILLING_EFT_BRANCH_CODE: '250655',
    BILLING_EFT_ACCOUNT_NUMBER: '1234567890',
    BILLING_EFT_ACCOUNT_TYPE: 'Business current account',
    BILLING_SUPPORT_EMAIL: 'billing@propertylistifysa.co.za',
    BILLING_PROOF_STORAGE_ADAPTER: 's3',
    BILLING_PROOF_S3_BUCKET: 'listify-private-billing-proofs-prod',
    BILLING_PROOF_S3_REGION: 'af-south-1',
    BILLING_PROOF_AWS_ACCESS_KEY_ID: 'AKIAPROOFKEY',
    BILLING_PROOF_AWS_SECRET_ACCESS_KEY: 'production-proof-secret',
    RESEND_API_KEY: 're_live_launch_ready',
    RESEND_FROM_EMAIL: 'Listify Billing <billing@propertylistifysa.co.za>',
    REDIS_URL: 'rediss://cache.propertylistifysa.co.za:6379',
    PAID_MVP_ENABLED_PRODUCT_KEYS:
      'agent_launch_access,agency_launch_access,developer_launch_access',
    PAID_MVP_RELEASE_ID: 'paid-mvp-rc-1',
    PAID_MVP_APPROVAL_REF: 'b16-approval-1',
    GOOGLE_MAPS_API_KEY: 'maps-server-key',
    VITE_GOOGLE_MAPS_API_KEY: 'maps-browser-key',
    SAVED_SEARCH_ACTION_TOKEN_SECRET: 'saved-search-action-token-secret',
    ...overrides,
  };
}

describe('launch preflight contract', () => {
  it('passes with production revenue-critical environment configured', () => {
    const result = runLaunchPreflight({
      runtimeEnv: 'production',
      env: productionEnv(),
    });

    expect(result.ok).toBe(true);
    expect(formatLaunchPreflight(result)).toContain('Launch preflight (production) passed');
  });

  it('fails unsafe production environment before launch', () => {
    const result = runLaunchPreflight({
      runtimeEnv: 'production',
      env: productionEnv({
        DATABASE_URL: 'mysql://listify:secret@127.0.0.1:3307/listify_local',
        JWT_SECRET: 'replace-with-local-random-32-byte-hex',
        APP_URL: 'http://localhost:3009',
        VITE_APP_URL: 'http://localhost:3009',
        VITE_API_URL: '',
        RESEND_API_KEY: '',
        RESEND_FROM_EMAIL: 'Listify Local <onboarding@resend.dev>',
        BILLING_EFT_ACCOUNT_NUMBER: '0000000000',
        BILLING_PROOF_STORAGE_ADAPTER: 'local',
        BILLING_PROOF_S3_BUCKET: '',
      }),
    });

    const failedIds = result.checks.filter(check => !check.ok).map(check => check.id);

    expect(result.ok).toBe(false);
    expect(failedIds).toContain('database-target');
    expect(failedIds).toContain('auth-secret');
    expect(failedIds).toContain('vite-api-url');
    expect(failedIds).toContain('manual-eft-billing');
    expect(failedIds).toContain('billing-proof-storage');
    expect(failedIds).toContain('transactional-email');
  });

  it('rejects the documented JWT example even though it exceeds the minimum length', () => {
    const result = runLaunchPreflight({
      runtimeEnv: 'production',
      env: productionEnv({ JWT_SECRET: 'your-super-secret-key-at-least-32-chars-long' }),
    });

    expect(result.ok).toBe(false);
    expect(result.checks.find(check => check.id === 'auth-secret')).toMatchObject({ ok: false });
    expect(result.checks.find(check => check.id === 'deployed-security-configuration')).toMatchObject({
      ok: false,
    });
  });

  it('rejects placeholder transactional-email credentials before a release', () => {
    const result = runLaunchPreflight({
      runtimeEnv: 'production',
      env: productionEnv({
        RESEND_API_KEY: 'replace-with-resend-api-key',
        RESEND_FROM_EMAIL: 'Listify Local <onboarding@resend.dev>',
      }),
    });

    expect(result.ok).toBe(false);
    expect(result.checks.find(check => check.id === 'transactional-email')).toMatchObject({
      ok: false,
      missing: ['RESEND_API_KEY (placeholder)', 'RESEND_FROM_EMAIL (invalid or placeholder)'],
    });
  });

  it('rejects proof storage sharing the public media credentials or bucket', () => {
    const result = runLaunchPreflight({
      runtimeEnv: 'production',
      env: productionEnv({
        BILLING_PROOF_AWS_ACCESS_KEY_ID: 'AKIAPRODUCTIONKEY',
        BILLING_PROOF_S3_BUCKET: 'listify-public-media-prod',
      }),
    });

    expect(result.checks.find(check => check.id === 'billing-proof-storage')).toMatchObject({
      ok: false,
      missing: [
        'BILLING_PROOF_AWS_ACCESS_KEY_ID (distinct from public media)',
        'BILLING_PROOF_S3_BUCKET (distinct from public media)',
      ],
    });
  });

  it('refuses a production browser boundary with a wildcard-like origin or missing proxy topology', () => {
    const result = runLaunchPreflight({
      runtimeEnv: 'production',
      env: productionEnv({
        CORS_ALLOWED_ORIGINS: 'https://*.vercel.app',
        TRUST_PROXY: 'false',
      }),
    });

    expect(result.ok).toBe(false);
    expect(result.checks.find(check => check.id === 'browser-origin-boundary')).toMatchObject({
      ok: false,
    });
    expect(result.checks.find(check => check.id === 'trusted-proxy-boundary')).toMatchObject({
      ok: false,
    });
  });

  it('refuses malformed Redis configuration or unsafe auth-limiter availability tuning', () => {
    const result = runLaunchPreflight({
      runtimeEnv: 'production',
      env: productionEnv({
        REDIS_URL: 'https://cache.propertylistifysa.co.za',
        AUTH_RATE_LIMIT_STORE_TIMEOUT_MS: '0',
        AUTH_RATE_LIMIT_STORE_COOLDOWN_MS: 'never',
      }),
    });

    expect(result.ok).toBe(false);
    expect(result.checks.find(check => check.id === 'distributed-auth-rate-limit')).toMatchObject({
      ok: false,
      missing: [
        'REDIS_URL (valid redis:// or rediss:// URL)',
        'AUTH_RATE_LIMIT_STORE_TIMEOUT_MS (integer 250-5000)',
        'AUTH_RATE_LIMIT_STORE_COOLDOWN_MS (integer 1000-60000)',
      ],
    });
  });

  it('blocks production launch until the exact paid product set and approval metadata are present', () => {
    const disabled = runLaunchPreflight({
      runtimeEnv: 'production',
      env: productionEnv({
        PAID_MVP_ENABLED_PRODUCT_KEYS: undefined,
        PAID_MVP_RELEASE_ID: undefined,
        PAID_MVP_APPROVAL_REF: undefined,
      }),
    });
    expect(disabled.ok).toBe(false);
    expect(disabled.checks.find(check => check.id === 'paid-mvp-commercial-activation')).toMatchObject({
      ok: false,
      missing: [
        'PAID_MVP_ENABLED_PRODUCT_KEYS=agent_launch_access',
        'PAID_MVP_RELEASE_ID',
        'PAID_MVP_APPROVAL_REF',
      ],
    });

    const agent = runLaunchPreflight({
      runtimeEnv: 'production',
      env: productionEnv({ PAID_MVP_ENABLED_PRODUCT_KEYS: 'agent_launch_access' }),
    });
    expect(agent.ok).toBe(true);
    const subset = runLaunchPreflight({
      runtimeEnv: 'production',
      env: productionEnv({ PAID_MVP_ENABLED_PRODUCT_KEYS: 'agent_launch_access,agency_launch_access' }),
    });
    expect(subset.checks.find(check => check.id === 'paid-mvp-commercial-activation')).toMatchObject({
      ok: false,
    });
  });

  it('rejects test capture selectors and deployed local media during preflight', () => {
    const result = runLaunchPreflight({
      runtimeEnv: 'production',
      env: productionEnv({
        PROPERTY_LISTIFY_GOVERNED_B05_EMAIL_CAPTURE_PATH: '/tmp/property-listify-b05-test.jsonl',
        MEDIA_STORAGE_ADAPTER: 'local',
      }),
    });
    expect(result.ok).toBe(false);
    expect(result.checks.find(check => check.id === 'deployed-security-configuration')).toMatchObject({
      ok: false,
    });
  });

  it('does not let production runtime or host naming classify an unknown database as production', () => {
    const result = runLaunchPreflight({
      runtimeEnv: 'production',
      env: productionEnv({
        DATABASE_URL: 'mysql://listify:secret@db.prod.example.com/unclassified_database',
      }),
    });
    expect(result.ok).toBe(false);
    expect(result.checks.find(check => check.id === 'database-target')).toMatchObject({
      ok: false,
    });
  });

  it('keeps production migration preflight explicit and outside startup', () => {
    const startProduction = readRepoFile('scripts/start-production.ts');
    const packageJson = readRepoFile('package.json');

    expect(startProduction).toContain('is retired');
    expect(startProduction).not.toContain('db:migrate');
    expect(startProduction).not.toContain('runSqlMigrations');
    expect(packageJson).toContain('"launch:preflight":');
    expect(packageJson).toContain(
      '"launch:preflight": "cross-env NODE_ENV=production APP_ENV=production tsx scripts/launch-preflight.ts"',
    );
    expect(packageJson).toContain(
      '"release:predeploy:production": "pnpm launch:preflight && cross-env NODE_ENV=production APP_ENV=production pnpm db:release:plan && cross-env NODE_ENV=production APP_ENV=production pnpm db:release:reference:plan && cross-env NODE_ENV=production APP_ENV=production pnpm db:release:reference:verify"',
    );
    expect(packageJson).toContain('"db:release:apply":');
  });
});
