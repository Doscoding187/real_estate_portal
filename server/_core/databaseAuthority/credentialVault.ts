import { randomUUID } from 'node:crypto';
import type { DatabaseCredentialHandle } from './types';

const credentialUrls = new WeakMap<DatabaseCredentialHandle, string>();
const credentialResolvers = new WeakMap<DatabaseCredentialHandle, () => string>();

export function storeDatabaseCredentialUrl(databaseUrl: string): DatabaseCredentialHandle {
  const handle = Object.freeze({ handleId: randomUUID() });
  credentialUrls.set(handle, databaseUrl);
  return handle;
}

/** Keep local secrets lazy: context resolution and diagnostics do not read or expose them. */
export function storeDatabaseCredentialResolver(resolver: () => string): DatabaseCredentialHandle {
  const handle = Object.freeze({ handleId: randomUUID() });
  credentialResolvers.set(handle, resolver);
  return handle;
}

/** Internal connection-authority boundary. Never log or serialize the returned value. */
export function readDatabaseCredentialUrl(handle: DatabaseCredentialHandle): string {
  const value = credentialUrls.get(handle);
  if (value) return value;
  const resolver = credentialResolvers.get(handle);
  if (resolver) return resolver();
  throw new Error('Database credential handle is unknown or expired.');
}
