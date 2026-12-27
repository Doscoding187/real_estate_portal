import {
  resolveDatabaseAuthority,
  databaseAuthorityChildEnvironment,
} from '../server/_core/databaseAuthority/context';
import { authorizeDatabaseOperation } from '../server/_core/databaseAuthority/authorization';
import dotenv from 'dotenv';
import { appendFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';

const authority = resolveDatabaseAuthority({ operation: 'runtime-connect' });
// Only the B04 synthetic browser job can use the existing GitHub service binding.
const isolatedB04 =
  authority.context.targetClass === 'disposable-test' &&
  authority.context.credentialSource === 'isolated-ci-role-url' &&
  process.env.PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_PRODUCT_KEYS === 'agent_launch_access' &&
  process.env.PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_FIXTURE === 'true' &&
  Boolean(process.env.PROPERTY_LISTIFY_GOVERNED_B04_EMAIL_CAPTURE_PATH);
if (
  (!isolatedB04 && authority.context.targetClass !== 'disposable-worktree') ||
  authority.context.targetFingerprintHash !==
    process.env.DATABASE_AUTHORITY_PARENT_FINGERPRINT
) {
  throw new Error('MVP verification requires the exact task-owned target.');
}
// The authorized browser wrapper pins its child to this worktree's exact
// target; never substitute the database belonging to a previous review branch.
authorizeDatabaseOperation(authority);
const central = isolatedB04 ? process.env : dotenv.config({
  path: `${homedir()}/.config/property-listify/local.env`,
  quiet: true,
}).parsed;
function localBrowserPort(name: string, fallback: number): number {
  const configured = String(process.env[name] || '').trim();
  if (!configured) return fallback;
  const port = Number(configured);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be a TCP port between 1 and 65535.`);
  }
  return port;
}

const apiPort = localBrowserPort('PROPERTY_LISTIFY_BROWSER_API_PORT', 5000);
const webPort = localBrowserPort('PROPERTY_LISTIFY_BROWSER_WEB_PORT', 5177);
const apiOrigin = `http://localhost:${apiPort}`;
const webOrigin = `http://localhost:${webPort}`;

Object.assign(process.env, databaseAuthorityChildEnvironment(authority), {
  JWT_SECRET: central?.JWT_SECRET,
  PORT: String(apiPort),
  SKIP_FRONTEND: 'true',
  APP_URL: webOrigin,
  FRONTEND_URL: webOrigin,
  VITE_API_URL: apiOrigin,
  RESEND_API_KEY: '',
  // Founder Google proof requires a valid Redis URL at startup; pass the
  // central local Redis through instead of blanking it.
  REDIS_URL: central?.REDIS_URL ?? '',
  SAVED_SEARCH_SCHEDULER_ENABLED: 'false',
});

/**
 * The B05 browser proof needs the real application-generated invitation URL,
 * but test mail must stay inside a private disposable artifact. This transport
 * boundary is available only to the authority-wrapped Agency-only browser
 * fixture; it has no production or public API path and never logs a token.
 */
function governedB05EmailCapturePath(): string | null {
  const capturePath = String(
    process.env.PROPERTY_LISTIFY_GOVERNED_B05_EMAIL_CAPTURE_PATH || '',
  ).trim();
  if (!capturePath) return null;

  const authorized =
    process.env.NODE_ENV === 'test' &&
    process.env.APP_ENV === 'test' &&
    process.env.PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_FIXTURE === 'true' &&
    process.env.PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_PRODUCT_KEYS === 'agency_launch_access' &&
    Boolean(process.env.DATABASE_AUTHORITY_PARENT_FINGERPRINT) &&
    Boolean(process.env.DATABASE_AUTHORITY_CORRELATION_ID);
  if (!authorized) {
    throw new Error('B05 local email capture requires the governed Agency-only browser fixture.');
  }
  if (!/^\/tmp\/property-listify-b05-[a-z0-9._-]+\.jsonl$/i.test(capturePath)) {
    throw new Error('B05 local email capture path must be a private /tmp/property-listify-b05-*.jsonl artifact.');
  }

  // The Playwright config creates the file with umask 077; preserve that
  // protection if the local filesystem supports mode changes.
  chmodSync(capturePath, 0o600);
  return capturePath;
}

const b05EmailCapturePath = governedB05EmailCapturePath();

/**
 * B06 has its own Developer-only capture mode. The actual verification
 * message is written by the email boundary, but validate this configuration
 * at runtime startup so it cannot be accidentally enabled with B05's Agency
 * fixture or a normal application process.
 */
function governedB06EmailCapturePath(): string | null {
  const capturePath = String(
    process.env.PROPERTY_LISTIFY_GOVERNED_B06_EMAIL_CAPTURE_PATH || '',
  ).trim();
  if (!capturePath) return null;

  const authorized =
    process.env.NODE_ENV === 'test' &&
    process.env.APP_ENV === 'test' &&
    process.env.PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_FIXTURE === 'true' &&
    process.env.PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_PRODUCT_KEYS === 'developer_launch_access' &&
    Boolean(process.env.DATABASE_AUTHORITY_PARENT_FINGERPRINT) &&
    Boolean(process.env.DATABASE_AUTHORITY_CORRELATION_ID);
  if (!authorized) {
    throw new Error('B06 local email capture requires the governed Developer-only browser fixture.');
  }
  if (!/^\/tmp\/property-listify-b06-[a-z0-9._-]+\.jsonl$/i.test(capturePath)) {
    throw new Error('B06 local email capture path must be a private /tmp/property-listify-b06-*.jsonl artifact.');
  }

  chmodSync(capturePath, 0o600);
  return capturePath;
}

const b06EmailCapturePath = governedB06EmailCapturePath();
if (b05EmailCapturePath && b06EmailCapturePath) {
  throw new Error('A governed browser runtime may enable exactly one product-specific email capture mode.');
}

function captureB05AgencyInvitation(options: {
  to: string;
  subject: string;
  html: string;
  text?: string;
}) {
  if (!b05EmailCapturePath) return;
  const source = `${options.html}\n${options.text || ''}`;
  const invitationUrl = source.match(
    /https?:\/\/[^\s"'<>]+\/accept-invitation\?token=[a-f0-9]{64}/i,
  )?.[0];
  if (!invitationUrl) return;

  appendFileSync(
    b05EmailCapturePath,
    `${JSON.stringify({
      kind: 'agency_invitation',
      to: options.to,
      subject: options.subject,
      invitationUrl,
      capturedAt: new Date().toISOString(),
    })}\n`,
    { encoding: 'utf8', mode: 0o600 },
  );
}

// Local email transport capture only: retain real auth/token/session logic.
// Run with stdout redirected to the private mode-0600 task log.
const { EmailService } = await import('../server/_core/emailService');
EmailService.sendEmail = async options => {
  captureB05AgencyInvitation(options);
  return true;
};
await import('../server/_core/start');
