import { createHash, randomBytes } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';

export const LOCAL_WORKTREE_CREDENTIAL_ROLES = ['runtime', 'migration', 'read-only'] as const;
export type LocalWorktreeCredentialRole = (typeof LOCAL_WORKTREE_CREDENTIAL_ROLES)[number];

export type LocalWorktreeCredentialBinding = {
  ownershipKey: string;
  worktreePath: string;
  gitCommonDirectoryFingerprint: string;
  databaseName: string;
  host: string;
  port: string;
  targetFingerprint: string;
  targetFingerprintHash: string;
};

type LocalWorktreeCredentialRecord = LocalWorktreeCredentialBinding & {
  recordVersion: 1 | 2;
  rolePlanDigest?: string;
  grantPlanDigest?: string;
  role: LocalWorktreeCredentialRole;
  accountName: string;
  accountHost: '127.0.0.1';
  credentialVersion: number;
  password: string;
  createdAt: string;
};

type ActiveCredentialPointer = {
  pointerVersion: 1;
  rolePlanDigest?: string;
  grantPlanDigest?: string;
  role: LocalWorktreeCredentialRole;
  credentialVersion: number;
  accountName: string;
  targetFingerprint: string;
  targetFingerprintHash: string;
  ownershipKey: string;
};

export type LocalCredentialMetadata = {
  role: LocalWorktreeCredentialRole;
  credentialVersion: number;
  accountName: string;
  active: boolean;
  targetFingerprintHash: string;
  rolePlanDigest?: string;
  grantPlanDigest?: string;
};

export type LocalWorktreeCredentialPlanBindingState = {
  role: LocalWorktreeCredentialRole;
  credentialVersion: number;
  accountName: string;
  accountHost: '127.0.0.1';
  recordVersion: 1 | 2;
  rolePlanDigest: string | null;
  grantPlanDigest: string | null;
  pointerRolePlanDigest: string | null;
  pointerGrantPlanDigest: string | null;
};

export type LocalWorktreeCredentialPlanReconciliation = {
  role: LocalWorktreeCredentialRole;
  credentialVersion: number;
  accountName: string;
  accountHost: '127.0.0.1';
  previousPlanDigest: string;
  currentPlanDigest: string;
  grantPlanDigest: string;
  changed: boolean;
  recovered: boolean;
};

export type LocalCredentialAccountReference = {
  ownershipKey: string;
  targetFingerprintHash: string;
  role: LocalWorktreeCredentialRole;
  version: number;
  active: boolean;
  rolePlanDigest?: string;
  grantPlanDigest?: string;
};

const ROLE_PREFIX: Record<LocalWorktreeCredentialRole, string> = {
  runtime: 'plrt_',
  migration: 'plmg_',
  'read-only': 'plro_',
};

const SHA256 = /^[a-f0-9]{64}$/;
const OWNERSHIP_KEY = /^[a-f0-9]{24}$/;
const DATABASE_NAME = /^(?:listify_wt_[a-z0-9_]+_[a-f0-9]{12}|listify_test_[a-f0-9]{12}|listify_local)$/;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function hasAsciiControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit <= 0x1f || codeUnit === 0x7f) return true;
  }
  return false;
}

function assertBinding(binding: LocalWorktreeCredentialBinding): void {
  if (
    !OWNERSHIP_KEY.test(binding.ownershipKey) ||
    !binding.worktreePath.startsWith('/') ||
    !SHA256.test(binding.gitCommonDirectoryFingerprint) ||
    !DATABASE_NAME.test(binding.databaseName) ||
    binding.host !== '127.0.0.1' ||
    binding.port !== '3307' ||
    binding.targetFingerprint !== `mysql://${binding.host}:${binding.port}/${binding.databaseName}` ||
    binding.targetFingerprintHash !== sha256(binding.targetFingerprint)
  ) {
    throw new Error('Local database identity refused: worktree ownership or exact target binding is invalid.');
  }
}

export function deriveLocalWorktreeAccountName(
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  version = 1,
): string {
  assertBinding(binding);
  if (!LOCAL_WORKTREE_CREDENTIAL_ROLES.includes(role) || !Number.isInteger(version) || version < 1 || version > 999) {
    throw new Error('Local database identity refused: role or credential version is invalid.');
  }
  if (binding.databaseName === 'listify_local' && role !== 'read-only') {
    throw new Error('Local credential refused: clean-main-local supports only a dedicated read-only identity.');
  }
  const digest = sha256(
    `property-listify-local-db-role:v1\0${binding.ownershipKey}\0${binding.targetFingerprint}\0${role}`,
  ).slice(0, 20);
  const account = `${ROLE_PREFIX[role]}${digest}_v${String(version).padStart(3, '0')}`;
  if (account.length > 32 || !/^[a-z0-9_]+$/.test(account)) {
    throw new Error('Local database identity refused: derived MySQL account name is invalid.');
  }
  return account;
}

export function localWorktreeCredentialRoot(home = homedir()): string {
  return join(home, '.config', 'property-listify', 'local-worktree-identities');
}

function assertNoSymlinkComponents(path: string): void {
  const absolute = resolve(path);
  const root = parse(absolute).root;
  let cursor = root;
  for (const part of relative(root, absolute).split(sep).filter(Boolean)) {
    cursor = join(cursor, part);
    if (!existsSync(cursor)) continue;
    let stat;
    try {
      stat = lstatSync(cursor);
    } catch {
      throw new Error('Local credential storage refused: storage path cannot be inspected safely.');
    }
    if (stat.isSymbolicLink()) {
      throw new Error('Local credential storage refused: symbolic links are not allowed in the storage path.');
    }
  }
}

function assertPrivateDirectory(path: string, create: boolean): void {
  if (!isAbsolute(path)) {
    throw new Error('Local credential storage refused: storage path must be absolute.');
  }
  assertNoSymlinkComponents(path);
  if (create && !existsSync(path)) mkdirSync(path, { recursive: true, mode: 0o700 });
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    throw new Error('Local credential storage refused: private storage directory is missing.');
  }
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    (stat.mode & 0o777) !== 0o700 ||
    process.getuid?.() === undefined ||
    stat.uid !== process.getuid()
  ) {
    throw new Error('Local credential storage refused: directory must be an owned, non-symlink 0700 directory.');
  }
}

function targetDirectory(binding: LocalWorktreeCredentialBinding, root?: string): string {
  assertBinding(binding);
  const base = root ?? localWorktreeCredentialRoot();
  if (!isAbsolute(base)) throw new Error('Local credential storage refused: storage root must be absolute.');
  return join(base, binding.ownershipKey, binding.targetFingerprintHash.slice(0, 20));
}

export function localWorktreeCredentialDirectoryExists(
  binding: LocalWorktreeCredentialBinding,
  root?: string,
): boolean {
  const directory = targetDirectory(binding, root);
  const base = root ?? localWorktreeCredentialRoot();
  assertNoSymlinkComponents(base);
  if (!existsSync(base)) return false;
  assertPrivateDirectory(base, false);
  if (!existsSync(directory)) return false;
  assertPrivateDirectory(dirname(directory), false);
  assertPrivateDirectory(directory, false);
  return true;
}

function ensureTargetDirectory(binding: LocalWorktreeCredentialBinding, root?: string): string {
  const directory = targetDirectory(binding, root);
  const base = root ?? localWorktreeCredentialRoot();
  assertPrivateDirectory(base, true);
  const parent = dirname(directory);
  assertPrivateDirectory(parent, true);
  assertPrivateDirectory(directory, true);
  return directory;
}

function credentialPath(
  directory: string,
  role: LocalWorktreeCredentialRole,
  version: number,
): string {
  if (
    !LOCAL_WORKTREE_CREDENTIAL_ROLES.includes(role) ||
    !Number.isInteger(version) || version < 1 || version > 999
  ) throw new Error('Local credential storage refused: credential role or version is invalid.');
  return join(directory, `${role}.v${String(version).padStart(3, '0')}.json`);
}

function activePath(directory: string, role: LocalWorktreeCredentialRole): string {
  if (!LOCAL_WORKTREE_CREDENTIAL_ROLES.includes(role)) {
    throw new Error('Local credential storage refused: credential role is invalid.');
  }
  return join(directory, `${role}.active.json`);
}

function writeExclusive(path: string, contents: string): void {
  assertNoSymlinkComponents(dirname(path));
  const descriptor = openSync(path, 'wx', 0o600);
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || (stat.mode & 0o777) !== 0o600 || stat.uid !== process.getuid?.()) {
      throw new Error('Local credential storage refused: new file permissions or ownership are unsafe.');
    }
    writeFileSync(descriptor, contents, 'utf8');
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

function syncDirectory(path: string): void {
  const descriptor = openSync(path, 'r');
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

function readPrivateJson<T>(path: string): T {
  assertNoSymlinkComponents(dirname(path));
  let descriptor: number;
  try {
    const noFollow = fsConstants.O_NOFOLLOW ?? 0;
    descriptor = openSync(path, fsConstants.O_RDONLY | noFollow);
  } catch {
    throw new Error('Local credential storage refused: required credential record is absent.');
  }
  try {
    const stat = fstatSync(descriptor);
    if (
      !stat.isFile() ||
      (stat.mode & 0o777) !== 0o600 ||
      process.getuid?.() === undefined ||
      stat.uid !== process.getuid()
    ) {
      throw new Error('Local credential storage refused: file must be an owned, non-symlink 0600 file.');
    }
    try {
      return JSON.parse(readFileSync(descriptor, 'utf8')) as T;
    } catch {
      throw new Error('Local credential storage refused: private credential record is malformed.');
    }
  } finally {
    closeSync(descriptor);
  }
}

function assertRecordMatches(
  record: LocalWorktreeCredentialRecord,
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  version: number,
): void {
  const expectedName = deriveLocalWorktreeAccountName(binding, role, version);
  const mismatchedBindingFields = Object.keys(binding).filter(
    key => record[key as keyof LocalWorktreeCredentialRecord] !== binding[key as keyof LocalWorktreeCredentialBinding],
  );
  if (
    ![1, 2].includes(record.recordVersion) ||
    record.role !== role ||
    record.credentialVersion !== version ||
    record.accountName !== expectedName ||
    record.accountHost !== '127.0.0.1' ||
    record.password.length < 16 ||
    (record.recordVersion === 2 &&
      (!SHA256.test(record.rolePlanDigest ?? '') || !SHA256.test(record.grantPlanDigest ?? ''))) ||
    (record.recordVersion === 1 && (record.rolePlanDigest !== undefined || record.grantPlanDigest !== undefined)) ||
    mismatchedBindingFields.length > 0
  ) {
    throw new Error('Local credential refused: record does not match the exact worktree, target, role, and account identity.');
  }
}

export function prepareLocalWorktreeCredentialDirectory(
  binding: LocalWorktreeCredentialBinding,
  root?: string,
): string {
  const directory = ensureTargetDirectory(binding, root);
  if (readdirSync(directory).length > 0) {
    throw new Error('Local credential preparation refused: existing role state requires inventory and reconciliation.');
  }
  return directory;
}

/** Store only the cleartext result returned by MySQL's RANDOM PASSWORD clause. */
export function storeProvisionedLocalWorktreeCredential(
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  version: number,
  generatedPassword: string,
  root?: string,
  planBinding?: { rolePlanDigest: string; grantPlanDigest: string },
): LocalCredentialMetadata {
  const directory = ensureTargetDirectory(binding, root);
  if (
    !LOCAL_WORKTREE_CREDENTIAL_ROLES.includes(role) ||
    !Number.isInteger(version) || version < 1 || version > 999 ||
    generatedPassword.length < 16 || generatedPassword.length > 255 ||
    hasAsciiControlCharacter(generatedPassword) ||
    (planBinding !== undefined &&
      (!SHA256.test(planBinding.rolePlanDigest) || !SHA256.test(planBinding.grantPlanDigest)))
  ) {
    throw new Error('Local credential storage refused: generated credential is invalid.');
  }
  const activeFile = activePath(directory, role);
  if (existsSync(activeFile)) {
    const active = readPrivateJson<ActiveCredentialPointer>(activeFile);
    if (
      active.pointerVersion !== 1 || active.role !== role ||
      active.ownershipKey !== binding.ownershipKey ||
      active.targetFingerprint !== binding.targetFingerprint ||
      active.targetFingerprintHash !== binding.targetFingerprintHash ||
      version !== active.credentialVersion + 1
    ) throw new Error('Local credential storage refused: rotation version is not the exact active successor.');
  } else if (version !== 1) {
    throw new Error('Local credential storage refused: initial role credential must be version 1.');
  }
  const record: LocalWorktreeCredentialRecord = {
    ...binding,
    recordVersion: planBinding ? 2 : 1,
    ...(planBinding ? planBinding : {}),
    role,
    accountName: deriveLocalWorktreeAccountName(binding, role, version),
    accountHost: '127.0.0.1',
    credentialVersion: version,
    password: generatedPassword,
    createdAt: new Date().toISOString(),
  };
  writeExclusive(credentialPath(directory, role, version), `${JSON.stringify(record)}\n`);
  syncDirectory(directory);
  return {
    role,
    credentialVersion: version,
    accountName: record.accountName,
    active: false,
    targetFingerprintHash: binding.targetFingerprintHash,
    ...(planBinding ?? {}),
  };
}

export function stageLocalWorktreeCredentialRotation(
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  nextVersion: number,
  root?: string,
): LocalCredentialMetadata {
  const directory = targetDirectory(binding, root);
  assertPrivateDirectory(dirname(directory), false);
  assertPrivateDirectory(directory, false);
  if (!Number.isInteger(nextVersion) || nextVersion < 2 || nextVersion > 999) {
    throw new Error('Credential rotation refused: next version is invalid.');
  }
  const pointer = readPrivateJson<ActiveCredentialPointer>(activePath(directory, role));
  if (
    pointer.pointerVersion !== 1 ||
    pointer.role !== role ||
    pointer.ownershipKey !== binding.ownershipKey ||
    pointer.targetFingerprint !== binding.targetFingerprint ||
    nextVersion !== pointer.credentialVersion + 1
  ) {
    throw new Error('Credential rotation refused: active version or target binding is uncertain.');
  }
  readActiveLocalWorktreeCredentialUrl(binding, role, root);
  if (existsSync(credentialPath(directory, role, nextVersion))) {
    throw new Error('Credential rotation refused: next credential version exists and requires reconciliation.');
  }
  return {
    role,
    credentialVersion: nextVersion,
    accountName: deriveLocalWorktreeAccountName(binding, role, nextVersion),
    active: false,
    targetFingerprintHash: binding.targetFingerprintHash,
    ...(pointer.rolePlanDigest && pointer.grantPlanDigest
      ? { rolePlanDigest: pointer.rolePlanDigest, grantPlanDigest: pointer.grantPlanDigest }
      : {}),
  };
}

function assertVerifiedCredentialEvidence(
  record: LocalWorktreeCredentialRecord,
  binding: LocalWorktreeCredentialBinding,
  evidence: {
    currentUser: string;
    selectedDatabase: string;
    grantPlanDigest: string;
    observedGrantDigest: string;
    rolePlanDigest?: string;
  },
  action: 'activation' | 'rollback',
): void {
  if (
    evidence.currentUser !== `${record.accountName}@127.0.0.1` ||
    evidence.selectedDatabase !== binding.databaseName ||
    !SHA256.test(evidence.grantPlanDigest) ||
    evidence.grantPlanDigest !== evidence.observedGrantDigest ||
    (record.recordVersion === 2 &&
      (evidence.rolePlanDigest !== record.rolePlanDigest || evidence.grantPlanDigest !== record.grantPlanDigest))
  ) {
    throw new Error(`Credential ${action} refused: identity, target, or exact grant verification differs.`);
  }
}

function persistActiveCredentialPointer(
  directory: string,
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  record: LocalWorktreeCredentialRecord,
): void {
  const pointer: ActiveCredentialPointer = {
    pointerVersion: 1,
    ...(record.recordVersion === 2
      ? { rolePlanDigest: record.rolePlanDigest, grantPlanDigest: record.grantPlanDigest }
      : {}),
    role,
    credentialVersion: record.credentialVersion,
    accountName: record.accountName,
    targetFingerprint: binding.targetFingerprint,
    targetFingerprintHash: binding.targetFingerprintHash,
    ownershipKey: binding.ownershipKey,
  };
  const currentPath = activePath(directory, role);
  const temporary = join(directory, `${role}.active.${randomBytes(12).toString('hex')}.tmp`);
  writeExclusive(temporary, `${JSON.stringify(pointer)}\n`);
  renameSync(temporary, currentPath);
  syncDirectory(directory);
}

export function activateLocalWorktreeCredentialVersion(
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  version: number,
  evidence: {
    currentUser: string;
    selectedDatabase: string;
    grantPlanDigest: string;
    observedGrantDigest: string;
    rolePlanDigest?: string;
  },
  root?: string,
): LocalCredentialMetadata {
  const directory = targetDirectory(binding, root);
  assertPrivateDirectory(dirname(directory), false);
  assertPrivateDirectory(directory, false);
  const record = readPrivateJson<LocalWorktreeCredentialRecord>(credentialPath(directory, role, version));
  assertRecordMatches(record, binding, role, version);
  assertVerifiedCredentialEvidence(record, binding, evidence, 'activation');
  const currentPath = activePath(directory, role);
  if (existsSync(currentPath)) {
    const current = readPrivateJson<ActiveCredentialPointer>(currentPath);
    if (
      current.pointerVersion !== 1 || current.role !== role ||
      current.ownershipKey !== binding.ownershipKey ||
      current.targetFingerprint !== binding.targetFingerprint ||
      current.targetFingerprintHash !== binding.targetFingerprintHash ||
      (version !== current.credentialVersion && version !== current.credentialVersion + 1)
    ) {
      throw new Error('Credential activation refused: existing active identity is not the exact predecessor.');
    }
    readActiveLocalWorktreeCredentialUrl(binding, role, root);
  } else if (version !== 1) {
    throw new Error('Credential activation refused: first active identity must be version 1.');
  }
  persistActiveCredentialPointer(directory, binding, role, record);
  return {
    role,
    credentialVersion: version,
    accountName: record.accountName,
    active: true,
    targetFingerprintHash: binding.targetFingerprintHash,
    ...(record.recordVersion === 2
      ? { rolePlanDigest: record.rolePlanDigest, grantPlanDigest: record.grantPlanDigest }
      : {}),
  };
}

/** Roll a staged rotation back one verified version without deleting either secret or account. */
export function rollbackLocalWorktreeCredentialVersion(
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  previousVersion: number,
  evidence: {
    currentUser: string;
    selectedDatabase: string;
    grantPlanDigest: string;
    observedGrantDigest: string;
    rolePlanDigest?: string;
  },
  root?: string,
): LocalCredentialMetadata {
  const directory = targetDirectory(binding, root);
  assertPrivateDirectory(dirname(directory), false);
  assertPrivateDirectory(directory, false);
  const pointer = readPrivateJson<ActiveCredentialPointer>(activePath(directory, role));
  if (
    pointer.pointerVersion !== 1 || pointer.role !== role ||
    pointer.ownershipKey !== binding.ownershipKey ||
    pointer.targetFingerprint !== binding.targetFingerprint ||
    pointer.targetFingerprintHash !== binding.targetFingerprintHash ||
    previousVersion !== pointer.credentialVersion - 1
  ) {
    throw new Error('Credential rollback refused: active identity or immediate predecessor is uncertain.');
  }
  readActiveLocalWorktreeCredentialUrl(binding, role, root);
  const record = readPrivateJson<LocalWorktreeCredentialRecord>(credentialPath(directory, role, previousVersion));
  assertRecordMatches(record, binding, role, previousVersion);
  assertVerifiedCredentialEvidence(record, binding, evidence, 'rollback');
  persistActiveCredentialPointer(directory, binding, role, record);
  return {
    role,
    credentialVersion: previousVersion,
    accountName: record.accountName,
    active: true,
    targetFingerprintHash: binding.targetFingerprintHash,
    ...(record.recordVersion === 2
      ? { rolePlanDigest: record.rolePlanDigest, grantPlanDigest: record.grantPlanDigest }
      : {}),
  };
}

function cleanupReconciliationTemporaryFiles(directory: string, role: LocalWorktreeCredentialRole): void {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory)) {
    const match = entry.match(/^(runtime|migration|read-only)\.reconcile\.([a-f0-9]{24})\.tmp$/);
    if (!match || match[1] !== role) continue;
    const path = join(directory, entry);
    assertNoSymlinkComponents(directory);
    let stat;
    try {
      stat = lstatSync(path);
    } catch {
      continue;
    }
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      (stat.mode & 0o777) !== 0o600 ||
      process.getuid?.() === undefined ||
      stat.uid !== process.getuid()
    ) {
      throw new Error('Credential reconciliation refused: stale temporary file has unsafe metadata.');
    }
    unlinkSync(path);
  }
}

function writePrivateJsonAtomically(path: string, value: unknown): void {
  const directory = dirname(path);
  assertNoSymlinkComponents(directory);
  const temporary = join(
    directory,
    `${value && typeof value === 'object' && 'role' in (value as Record<string, unknown>)
      ? String((value as Record<string, unknown>).role)
      : 'record'}.reconcile.${randomBytes(12).toString('hex')}.tmp`,
  );
  writeExclusive(temporary, `${JSON.stringify(value)}\n`);
  try {
    renameSync(temporary, path);
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // The stale temporary file is recoverable by the next reconciliation invocation.
    }
    throw error;
  }
  syncDirectory(directory);
}

/**
 * Read-only plan-binding metadata for one active role. No password is returned.
 * A record-updated/pointer-pending state is deliberately exposed for recovery by
 * the explicit reconciliation operation; normal credential readers fail closed.
 */
export function inspectActiveLocalWorktreeCredentialPlanBinding(
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  root?: string,
): LocalWorktreeCredentialPlanBindingState | null {
  if (!LOCAL_WORKTREE_CREDENTIAL_ROLES.includes(role)) {
    throw new Error('Local credential inspection refused: credential role is invalid.');
  }
  const directory = targetDirectory(binding, root);
  const base = root ?? localWorktreeCredentialRoot();
  assertNoSymlinkComponents(base);
  if (!existsSync(base)) return null;
  assertPrivateDirectory(base, false);
  const ownerDirectory = dirname(directory);
  if (!existsSync(ownerDirectory)) return null;
  assertPrivateDirectory(ownerDirectory, false);
  if (!existsSync(directory)) return null;
  assertPrivateDirectory(directory, false);
  const activeFile = activePath(directory, role);
  if (!existsSync(activeFile)) return null;
  const pointer = readPrivateJson<ActiveCredentialPointer>(activeFile);
  if (
    pointer.pointerVersion !== 1 ||
    pointer.role !== role ||
    pointer.ownershipKey !== binding.ownershipKey ||
    pointer.targetFingerprint !== binding.targetFingerprint ||
    pointer.targetFingerprintHash !== binding.targetFingerprintHash ||
    !Number.isInteger(pointer.credentialVersion) ||
    pointer.credentialVersion < 1 ||
    pointer.credentialVersion > 999 ||
    pointer.accountName !== deriveLocalWorktreeAccountName(binding, role, pointer.credentialVersion)
  ) {
    throw new Error('Local credential inspection refused: active pointer does not match the exact target, role, or account.');
  }
  const record = readPrivateJson<LocalWorktreeCredentialRecord>(
    credentialPath(directory, role, pointer.credentialVersion),
  );
  assertRecordMatches(record, binding, role, pointer.credentialVersion);
  if (record.accountName !== pointer.accountName) {
    throw new Error('Local credential inspection refused: active pointer account differs from its credential record.');
  }
  return {
    role,
    credentialVersion: record.credentialVersion,
    accountName: record.accountName,
    accountHost: record.accountHost,
    recordVersion: record.recordVersion,
    rolePlanDigest: record.recordVersion === 2 ? record.rolePlanDigest ?? null : null,
    grantPlanDigest: record.recordVersion === 2 ? record.grantPlanDigest ?? null : null,
    pointerRolePlanDigest: pointer.rolePlanDigest ?? null,
    pointerGrantPlanDigest: pointer.grantPlanDigest ?? null,
  };
}

/**
 * Reconcile a demonstrably equivalent active credential plan binding. The
 * previous digest is read from the private canonical credential record; the
 * current digest and grant digest are supplied by the canonical plan. The
 * password, account identity and database grants are never modified.
 */
export function reconcileActiveLocalWorktreeCredentialPlanBinding(
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  input: { currentPlanDigest: string; grantPlanDigest: string },
  root?: string,
): LocalWorktreeCredentialPlanReconciliation {
  if (!SHA256.test(input.currentPlanDigest) || !SHA256.test(input.grantPlanDigest)) {
    throw new Error('Credential plan reconciliation refused: current plan or grant digest is malformed.');
  }
  const state = inspectActiveLocalWorktreeCredentialPlanBinding(binding, role, root);
  if (!state) throw new Error('Credential plan reconciliation refused: active role credential is absent.');
  if (
    state.recordVersion !== 2 ||
    !state.rolePlanDigest ||
    !state.grantPlanDigest ||
    !state.pointerRolePlanDigest ||
    !state.pointerGrantPlanDigest ||
    !SHA256.test(state.rolePlanDigest) ||
    !SHA256.test(state.grantPlanDigest) ||
    !SHA256.test(state.pointerRolePlanDigest) ||
    !SHA256.test(state.pointerGrantPlanDigest)
  ) {
    throw new Error('Credential plan reconciliation refused: previous plan binding evidence is missing, incomplete, or malformed.');
  }
  if (
    state.grantPlanDigest !== input.grantPlanDigest ||
    state.pointerGrantPlanDigest !== input.grantPlanDigest
  ) {
    throw new Error('Credential plan reconciliation refused: effective grant plan digest differs from the current canonical plan.');
  }
  const directory = targetDirectory(binding, root);
  cleanupReconciliationTemporaryFiles(directory, role);
  const activeFile = activePath(directory, role);
  const record = readPrivateJson<LocalWorktreeCredentialRecord>(
    credentialPath(directory, role, state.credentialVersion),
  );
  const pointer = readPrivateJson<ActiveCredentialPointer>(activeFile);
  assertRecordMatches(record, binding, role, state.credentialVersion);
  if (
    pointer.accountName !== record.accountName ||
    pointer.credentialVersion !== record.credentialVersion ||
    pointer.ownershipKey !== binding.ownershipKey ||
    pointer.targetFingerprint !== binding.targetFingerprint ||
    pointer.targetFingerprintHash !== binding.targetFingerprintHash
  ) {
    throw new Error('Credential plan reconciliation refused: pointer identity differs from the credential record.');
  }

  const recordCurrent = record.rolePlanDigest === input.currentPlanDigest;
  const pointerCurrent = pointer.rolePlanDigest === input.currentPlanDigest;
  if (recordCurrent && pointerCurrent) {
    return {
      role,
      credentialVersion: record.credentialVersion,
      accountName: record.accountName,
      accountHost: record.accountHost,
      previousPlanDigest: input.currentPlanDigest,
      currentPlanDigest: input.currentPlanDigest,
      grantPlanDigest: input.grantPlanDigest,
      changed: false,
      recovered: false,
    };
  }

  if (recordCurrent && !pointerCurrent && pointer.rolePlanDigest && SHA256.test(pointer.rolePlanDigest)) {
    // A previous invocation atomically updated the record and stopped before
    // the pointer rename. Complete only that exact pending metadata update.
    const updatedPointer: ActiveCredentialPointer = {
      ...pointer,
      rolePlanDigest: input.currentPlanDigest,
      grantPlanDigest: input.grantPlanDigest,
    };
    writePrivateJsonAtomically(activeFile, updatedPointer);
    return {
      role,
      credentialVersion: record.credentialVersion,
      accountName: record.accountName,
      accountHost: record.accountHost,
      previousPlanDigest: pointer.rolePlanDigest,
      currentPlanDigest: input.currentPlanDigest,
      grantPlanDigest: input.grantPlanDigest,
      changed: true,
      recovered: true,
    };
  }

  if (
    !recordCurrent &&
    record.rolePlanDigest &&
    record.rolePlanDigest === pointer.rolePlanDigest &&
    SHA256.test(record.rolePlanDigest)
  ) {
    const previousPlanDigest = record.rolePlanDigest;
    const updatedRecord: LocalWorktreeCredentialRecord = {
      ...record,
      rolePlanDigest: input.currentPlanDigest,
      grantPlanDigest: input.grantPlanDigest,
    };
    const updatedPointer: ActiveCredentialPointer = {
      ...pointer,
      rolePlanDigest: input.currentPlanDigest,
      grantPlanDigest: input.grantPlanDigest,
    };
    writePrivateJsonAtomically(
      credentialPath(directory, role, record.credentialVersion),
      updatedRecord,
    );
    writePrivateJsonAtomically(activeFile, updatedPointer);
    return {
      role,
      credentialVersion: record.credentialVersion,
      accountName: record.accountName,
      accountHost: record.accountHost,
      previousPlanDigest,
      currentPlanDigest: input.currentPlanDigest,
      grantPlanDigest: input.grantPlanDigest,
      changed: true,
      recovered: false,
    };
  }

  throw new Error('Credential plan reconciliation refused: previous and current plan bindings are inconsistent or unrecognised.');
}

export function readActiveLocalWorktreeCredentialUrl(
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  root?: string,
): string {
  const directory = targetDirectory(binding, root);
  assertPrivateDirectory(dirname(directory), false);
  assertPrivateDirectory(directory, false);
  const pointer = readPrivateJson<ActiveCredentialPointer>(activePath(directory, role));
  if (
    pointer.pointerVersion !== 1 ||
    pointer.role !== role ||
    pointer.ownershipKey !== binding.ownershipKey ||
    pointer.targetFingerprint !== binding.targetFingerprint ||
    pointer.targetFingerprintHash !== binding.targetFingerprintHash ||
    !Number.isInteger(pointer.credentialVersion) || pointer.credentialVersion < 1 || pointer.credentialVersion > 999 ||
    pointer.accountName !== deriveLocalWorktreeAccountName(binding, role, pointer.credentialVersion)
  ) {
    throw new Error('Local credential refused: active role pointer does not match the exact target, account, or version.');
  }
  const record = readPrivateJson<LocalWorktreeCredentialRecord>(
    credentialPath(directory, role, pointer.credentialVersion),
  );
  assertRecordMatches(record, binding, role, pointer.credentialVersion);
  if (
    record.accountName !== pointer.accountName ||
    pointer.rolePlanDigest !== record.rolePlanDigest ||
    pointer.grantPlanDigest !== record.grantPlanDigest
  ) {
    throw new Error('Local credential refused: active pointer account differs from its credential record.');
  }
  const url = new URL(binding.targetFingerprint);
  url.username = record.accountName;
  // MySQL RANDOM PASSWORD values can contain '%', '@', '#', '/' etc. The
  // URL password setter preserves '%' sequences verbatim, so a literal
  // '%7D' or '%HR' in the secret corrupts (or crashes, URI malformed) the
  // mysql2 URI decode downstream. Fully percent-encode first so the URL
  // round-trips to the exact stored password.
  url.password = encodeURIComponent(record.password);
  return url.toString();
}

/**
 * Explicit credential reader for the plan-binding reconciliation workflow.
 * It preserves normal fail-closed reading while allowing a verified
 * record-updated/pointer-pending metadata state to complete login proof.
 */
export function readActiveLocalWorktreeCredentialUrlForPlanReconciliation(
  binding: LocalWorktreeCredentialBinding,
  role: LocalWorktreeCredentialRole,
  root?: string,
): string {
  if (!LOCAL_WORKTREE_CREDENTIAL_ROLES.includes(role)) {
    throw new Error('Local credential refused: credential role is invalid.');
  }
  const directory = targetDirectory(binding, root);
  assertPrivateDirectory(dirname(directory), false);
  assertPrivateDirectory(directory, false);
  const pointer = readPrivateJson<ActiveCredentialPointer>(activePath(directory, role));
  if (
    pointer.pointerVersion !== 1 ||
    pointer.role !== role ||
    pointer.ownershipKey !== binding.ownershipKey ||
    pointer.targetFingerprint !== binding.targetFingerprint ||
    pointer.targetFingerprintHash !== binding.targetFingerprintHash ||
    !Number.isInteger(pointer.credentialVersion) ||
    pointer.credentialVersion < 1 ||
    pointer.credentialVersion > 999 ||
    pointer.accountName !== deriveLocalWorktreeAccountName(binding, role, pointer.credentialVersion) ||
    !SHA256.test(pointer.rolePlanDigest ?? '') ||
    !SHA256.test(pointer.grantPlanDigest ?? '')
  ) {
    throw new Error('Local credential refused: active role pointer does not match the exact target, account, or plan binding.');
  }
  const record = readPrivateJson<LocalWorktreeCredentialRecord>(
    credentialPath(directory, role, pointer.credentialVersion),
  );
  assertRecordMatches(record, binding, role, pointer.credentialVersion);
  if (
    record.recordVersion !== 2 ||
    record.accountName !== pointer.accountName ||
    !SHA256.test(record.rolePlanDigest ?? '') ||
    record.grantPlanDigest !== pointer.grantPlanDigest
  ) {
    throw new Error('Local credential refused: reconciliation-ready credential record is incomplete or differs from its pointer.');
  }
  const url = new URL(binding.targetFingerprint);
  url.username = record.accountName;
  url.password = encodeURIComponent(record.password);
  return url.toString();
}

export function listLocalWorktreeCredentialMetadata(
  binding: LocalWorktreeCredentialBinding,
  root?: string,
): readonly LocalCredentialMetadata[] {
  const directory = targetDirectory(binding, root);
  assertPrivateDirectory(dirname(directory), false);
  assertPrivateDirectory(directory, false);
  const output: LocalCredentialMetadata[] = [];
  const entries = readdirSync(directory);
  const knownEntry = /^(?:runtime|migration|read-only)(?:\.v\d{3}\.json|\.active\.json)$/;
  if (entries.some(name => !knownEntry.test(name))) {
    throw new Error('Local credential inventory refused: unknown files require reconciliation.');
  }
  for (const role of LOCAL_WORKTREE_CREDENTIAL_ROLES) {
    const activeFile = activePath(directory, role);
    let activeVersion: number | undefined;
    if (existsSync(activeFile)) {
      const pointer = readPrivateJson<ActiveCredentialPointer>(activeFile);
      if (
        pointer.pointerVersion !== 1 ||
        pointer.role !== role ||
        pointer.ownershipKey !== binding.ownershipKey ||
        pointer.targetFingerprint !== binding.targetFingerprint ||
        pointer.targetFingerprintHash !== binding.targetFingerprintHash
      ) {
        throw new Error('Local credential inventory refused: active pointer has an unknown ownership or target.');
      }
      if (
        !Number.isInteger(pointer.credentialVersion) || pointer.credentialVersion < 1 || pointer.credentialVersion > 999 ||
        pointer.accountName !== deriveLocalWorktreeAccountName(binding, role, pointer.credentialVersion)
      ) throw new Error('Local credential inventory refused: active pointer account or version is invalid.');
      activeVersion = pointer.credentialVersion;
    }
    const versions = entries.flatMap(name => {
      const match = name.match(new RegExp(`^${role}\\.v(\\d{3})\\.json$`));
      return match ? [Number(match[1])] : [];
    }).sort((left, right) => left - right);
    if (versions.some((version, index) => version !== index + 1)) {
      throw new Error('Local credential inventory refused: role credential versions have a gap.');
    }
    if (activeVersion !== undefined && !versions.includes(activeVersion)) {
      throw new Error('Local credential inventory refused: active pointer references a missing version.');
    }
    for (const version of versions) {
      const path = credentialPath(directory, role, version);
      const record = readPrivateJson<LocalWorktreeCredentialRecord>(path);
      assertRecordMatches(record, binding, role, version);
      if (version === activeVersion) {
        const pointer = readPrivateJson<ActiveCredentialPointer>(activeFile);
        if (
          pointer.rolePlanDigest !== record.rolePlanDigest ||
          pointer.grantPlanDigest !== record.grantPlanDigest
        ) throw new Error('Local credential inventory refused: active plan digest differs from its credential record.');
      }
      output.push({
        role,
        credentialVersion: version,
        accountName: record.accountName,
        active: version === activeVersion,
        targetFingerprintHash: binding.targetFingerprintHash,
        ...(record.recordVersion === 2
          ? { rolePlanDigest: record.rolePlanDigest, grantPlanDigest: record.grantPlanDigest }
          : {}),
      });
    }
  }
  return Object.freeze(output);
}

export function inspectLocalCredentialAccountReferences(
  accountName: string,
  root = localWorktreeCredentialRoot(),
): { complete: boolean; references: readonly LocalCredentialAccountReference[] } {
  if (!/^[a-z0-9_]{1,32}$/.test(accountName)) return { complete: false, references: [] };
  try {
    assertNoSymlinkComponents(root);
    if (!existsSync(root)) return { complete: true, references: [] };
    assertPrivateDirectory(root, false);
    const references: LocalCredentialAccountReference[] = [];
    const activeReferences = new Set<string>();
    for (const ownershipKey of readdirSync(root)) {
      if (!OWNERSHIP_KEY.test(ownershipKey)) return { complete: false, references: [] };
      const ownerDirectory = join(root, ownershipKey);
      assertPrivateDirectory(ownerDirectory, false);
      for (const targetKey of readdirSync(ownerDirectory)) {
        if (!/^[a-f0-9]{20}$/.test(targetKey)) return { complete: false, references: [] };
        const directory = join(ownerDirectory, targetKey);
        assertPrivateDirectory(directory, false);
        const files = readdirSync(directory);
        const versionsByRole = new Map<LocalWorktreeCredentialRole, number[]>();
        for (const file of files) {
          const credential = file.match(/^(runtime|migration|read-only)\.v(\d{3})\.json$/);
          if (credential) {
            const role = credential[1] as LocalWorktreeCredentialRole;
            const version = Number(credential[2]);
            const record = readPrivateJson<LocalWorktreeCredentialRecord>(join(directory, file));
            assertBinding(record);
            assertRecordMatches(record, record, role, version);
            if (record.ownershipKey !== ownershipKey || record.targetFingerprintHash.slice(0, 20) !== targetKey) {
              return { complete: false, references: [] };
            }
            const versions = versionsByRole.get(role) ?? [];
            versions.push(version);
            versionsByRole.set(role, versions);
            if (record.accountName === accountName) {
              references.push({
                ownershipKey,
                targetFingerprintHash: record.targetFingerprintHash,
                role,
                version,
                active: false,
                ...(record.recordVersion === 2
                  ? { rolePlanDigest: record.rolePlanDigest, grantPlanDigest: record.grantPlanDigest }
                  : {}),
              });
            }
            continue;
          }
          const active = file.match(/^(runtime|migration|read-only)\.active\.json$/);
          if (active) {
            const pointer = readPrivateJson<ActiveCredentialPointer>(join(directory, file));
            const role = active[1] as LocalWorktreeCredentialRole;
            const version = pointer.credentialVersion;
            if (
              !Number.isInteger(version) || version < 1 || version > 999 ||
              !/^[a-z0-9_]{1,32}$/.test(pointer.accountName)
            ) return { complete: false, references: [] };
            const credentialRecord = readPrivateJson<LocalWorktreeCredentialRecord>(
              credentialPath(directory, role, version),
            );
            assertRecordMatches(credentialRecord, credentialRecord, role, version);
            if (
              pointer.pointerVersion !== 1 ||
              pointer.role !== role ||
              pointer.ownershipKey !== ownershipKey ||
              pointer.targetFingerprintHash.slice(0, 20) !== targetKey ||
              pointer.targetFingerprint !== credentialRecord.targetFingerprint ||
              pointer.targetFingerprintHash !== credentialRecord.targetFingerprintHash ||
              pointer.accountName !== credentialRecord.accountName ||
              pointer.rolePlanDigest !== credentialRecord.rolePlanDigest ||
              pointer.grantPlanDigest !== credentialRecord.grantPlanDigest
            ) return { complete: false, references: [] };
            activeReferences.add(`${ownershipKey}:${credentialRecord.targetFingerprintHash}:${role}:${version}`);
            continue;
          }
          return { complete: false, references: [] };
        }
        for (const versions of versionsByRole.values()) {
          versions.sort((left, right) => left - right);
          if (versions.some((version, index) => version !== index + 1)) {
            return { complete: false, references: [] };
          }
        }
      }
    }
    return {
      complete: true,
      references: Object.freeze(references.map(reference => ({
        ...reference,
        active: activeReferences.has(`${reference.ownershipKey}:${reference.targetFingerprintHash}:${reference.role}:${reference.version}`),
      }))),
    };
  } catch {
    return { complete: false, references: [] };
  }
}

export function redactLocalCredentialUrl(value: string): string {
  try {
    const url = new URL(value);
    if (url.username) url.username = '[redacted]';
    if (url.password) url.password = '[redacted]';
    return url.toString();
  } catch {
    return '[redacted database credential]';
  }
}
