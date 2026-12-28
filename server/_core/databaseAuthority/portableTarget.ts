import { createHash } from 'node:crypto';
import type { ResolvedDatabaseContext } from './types';

// Identifies the reviewed private Compose endpoint only. It is never an approval.
// Connection authority still checks the operation, role, fingerprint and TLS.
export const PORTABLE_TARGET = 'mysql://mysql:3306/listify_property_sa';
const fingerprint = createHash('sha256').update(PORTABLE_TARGET).digest('hex');

export function isPortableProductionTarget(context: ResolvedDatabaseContext): boolean {
  return context.targetClass === 'production' && context.runtimeMode === 'production' &&
    context.provider === 'mysql' && !context.local && context.targetFingerprint === PORTABLE_TARGET &&
    context.targetFingerprintHash === fingerprint && context.tls.required &&
    context.tls.certificateVerificationRequired;
}

export const VM3_HOST_KEY = 'SHA256:qPvsG9Y8yl0UQzFQJMQUb4kIP+xukUt3O/kunIVxOWg';
export const VM3_USERS = {
  'read-only': 'propertylistify_vm3_inspector',
  migration: 'propertylistify_release_migrator',
  runtime: 'propertylistify_app_runtime',
  worker: 'propertylistify_job_worker',
  backup: 'propertylistify_vm3_backup',
} as const;

export function vm3Binding(uuid: string, ca: string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(uuid) ||
      /^0[-0]*$/.test(uuid) || !/^[a-f0-9]{64}$/.test(ca)) {
    throw new Error('VM3 requires a reviewed server UUID and CA SHA-256.');
  }
  const digest = createHash('sha256').update([
    'vm3-01.propertylistifysa.co.za', VM3_HOST_KEY, 'listify', 'listify_mysql_data',
    PORTABLE_TARGET, uuid, ca,
  ].join('\n')).digest('hex');
  return { uuid, ca, digest };
}

export function resolveVm3Binding(
  context: ResolvedDatabaseContext, env: NodeJS.ProcessEnv, target: string,
  credential: string | undefined, originMain: string | null | undefined,
) {
  const { operation, credentialClass: role, worktree } = context;
  const admin = ['vm3-bootstrap', 'vm3-serving-grants', 'vm3-reference-grants'].includes(operation);
  if (context.targetFingerprint !== PORTABLE_TARGET) {
    if (env.DATABASE_VM3_SERVER_UUID || env.DATABASE_VM3_CA_SHA256 ||
        env.DATABASE_AUTHORITY_APPROVED_VM3) throw new Error('VM3 target mismatch.');
    return undefined;
  }
  const expected: Partial<Record<ResolvedDatabaseContext['operation'], string[]>> = {
    'vm3-bootstrap': ['bootstrap-admin'], 'vm3-serving-grants': ['bootstrap-admin'],
    'vm3-reference-grants': ['bootstrap-admin'],
    'release-plan': ['read-only'], 'release-apply': ['migration'], diagnostics: ['read-only'],
    'release-reference-plan': ['read-only'], 'release-reference-verify': ['read-only'],
    'release-reference-apply': ['migration'], 'legal-release-plan': ['read-only'],
    'legal-release-verify': ['read-only'], 'legal-release-apply': ['migration'],
    'read-only-connect': ['read-only', 'runtime'], verification: ['read-only'],
    readiness: ['runtime', 'read-only'], 'runtime-connect': ['runtime'], 'worker-connect': ['worker'],
  };
  const operator = role !== 'runtime' && role !== 'worker';
  if (!['explicit-caller', 'explicit-process'].includes(context.environmentSource) ||
      !isPortableProductionTarget(context) || !expected[operation]?.includes(role) ||
      (env.DATABASE_CREDENTIAL_CLASS && env.DATABASE_CREDENTIAL_CLASS !== role) ||
      (operator && !(worktree.registered && worktree.clean && worktree.branch === 'main' &&
        originMain && context.repository.head === originMain))) {
    throw new Error('VM3 operation, identity or release checkout refused.');
  }
  if (env.DATABASE_ADMIN_URL || env.MYSQL_ROOT_PASSWORD || env.DATABASE_AUTHORITY_REHEARSAL_APPROVAL ||
      (!operator && (env.DATABASE_AUTHORITY_APPROVED_VM3_PLAN || env.DATABASE_AUTHORITY_APPROVED_VM3_OPERATION))) {
    throw new Error('VM3 mixed approval channels.');
  }
  const binding = vm3Binding(env.DATABASE_VM3_SERVER_UUID ?? '', env.DATABASE_VM3_CA_SHA256 ?? '');
  if (role !== 'migration' && env.DATABASE_MIGRATION_URL) throw new Error('VM3 mixed channels.');
  if (admin) {
    if (target !== PORTABLE_TARGET || env.DATABASE_URL) throw new Error('VM3 requires socket bootstrap only.');
    return { ...binding, account: 'root@localhost' };
  }
  const url = new URL(target);
  const selected = new URL(credential!);
  const login = VM3_USERS[role as keyof typeof VM3_USERS];
  if ([url, selected, ...(role === 'migration' ? [new URL(env.DATABASE_MIGRATION_URL!)] : [])]
        .some(u => u.hash || (u.search && u.search !== '?sslaccept=strict') || !u.password ||
          u.protocol !== 'mysql:' || u.host !== 'mysql:3306' || u.pathname !== '/listify_property_sa') ||
      url.username !== (role === 'migration' ? VM3_USERS['read-only'] : login) ||
      selected.username !== login || (role === 'migration' &&
        (context.credentialSource !== 'protected-migration-url' ||
          decodeURIComponent(url.password) === decodeURIComponent(selected.password)))) {
    throw new Error('VM3 credential or TLS channel refused.');
  }
  return { ...binding, account: login + '@%' };
}
