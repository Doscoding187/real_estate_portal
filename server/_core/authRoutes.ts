import { COOKIE_NAME } from '@shared/const';
import type { Express, Request, Response } from 'express';
import { getSessionCookieOptions } from './cookies';
import { authService } from './auth';
import { ENV } from './env';
import { isTransactionalEmailDeliveryAvailable } from './transactionalEmailConfig';
import { getActiveDistributionIdentityFlags } from '../services/distributionIdentityProjection';

import {
  getCurrentRegistrationLegalRelease,
  RegistrationLegalError,
} from '../services/registrationLegalAcceptanceService';

const VERIFIED_SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Roles self-registration accepts at launch. Add a role here to release it. */
export const REGISTRATION_ALLOWED_ROLES: readonly string[] = [
  'visitor',
  'agent',
  'service_provider',
  'agency_admin',
  'property_developer',
];

/** Known professional roles that are rejected (HTTP 400) unless listed above. */
export const HELD_REGISTRATION_ROLES: readonly string[] = [
  'agency_admin',
  'property_developer',
  'service_provider',
].filter(role => !REGISTRATION_ALLOWED_ROLES.includes(role));

const getRequestId = (req: Request): string => {
  const requestId = (req as any).requestId;
  return typeof requestId === 'string' && requestId.trim().length > 0 ? requestId : 'unknown';
};

const getPostVerificationPath = (role: string | null | undefined): string => {
  switch (role) {
    case 'super_admin':
      return '/admin/overview?verified=true';
    case 'agent':
      return '/agent/setup?verified=true';
    case 'agency_admin':
      return '/agency/setup?verified=true';
    case 'property_developer':
      return '/developer/setup?verified=true';
    case 'service_provider':
      return '/service/profile?verified=true';
    default:
      return '/user/dashboard?verified=true';
  }
};

/**
 * Validate a caller-supplied post-verification destination. Mirrors the
 * client-side safe-next rules: internal absolute paths only, never the auth
 * surface itself, no protocol-relative or backslash tricks. Anything else
 * falls back to the canonical role destination.
 */
const getSafePostVerificationNext = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  if (value.includes('\\')) return null;
  if (Array.from(value).some(character => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  })) {
    return null;
  }
  if (value === '/login' || value.startsWith('/login?') || value.startsWith('/login#')) return null;
  try {
    const parsed = new URL(value, 'http://property-listify.local');
    return parsed.origin === 'http://property-listify.local' ? value : null;
  } catch {
    return null;
  }
};

const RECOVERY_EMAIL_PENDING_MESSAGE =
  'If an account with that email exists, check your inbox for password reset instructions. If no email arrives, try again later.';

const VERIFICATION_EMAIL_PENDING_MESSAGE =
  'If this account exists and is unverified, check your inbox for verification instructions. If no email arrives, try again later.';

/**
 * Register authentication routes
 * This replaces the Manus OAuth routes
 */
export function registerAuthRoutes(app: Express) {
  const legalLookupFailure = (req: Request, error: unknown) => {
    const failure = error as { code?: unknown; name?: unknown } | null;
    console.error('[Legal] Approved-copy lookup failed', {
      requestId: getRequestId(req),
      code: typeof failure?.code === 'string' ? failure.code : null,
      name: typeof failure?.name === 'string' ? failure.name : null,
    });
  };
  app.get('/api/legal/releases/:bundleId', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(req.params.bundleId))
        return res.status(404).json({ error: 'Document unavailable.' });
      return res.json(await getCurrentRegistrationLegalRelease(req.params.bundleId));
    } catch (error) {
      if (!(error instanceof RegistrationLegalError)) legalLookupFailure(req, error);
      return res.status(503).json({ error: 'Document unavailable.' });
    }
  });
  app.get('/api/auth/registration-legal', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      return res.json(await getCurrentRegistrationLegalRelease());
    } catch (error) {
      if (error instanceof RegistrationLegalError)
        return res.status(503).json({ code: error.code, error: error.message });
      legalLookupFailure(req, error);
      return res.status(503).json({
        code: 'LEGAL_RELEASE_STORAGE_UNAVAILABLE',
        error: 'Account registration is temporarily unavailable.',
      });
    }
  });
  /**
   * Register a new user
   * POST /api/auth/register
   * Body: { email: string, password: string, name?: string }
   */
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    try {
      const { email, password, name, role, agentProfile, legalAcceptance, next } = req.body;
      const normalizedAgentProfile =
        role === 'agent' && agentProfile
          ? {
              ...agentProfile,
              displayName:
                typeof agentProfile.displayName === 'string'
                  ? agentProfile.displayName.trim()
                  : agentProfile.displayName,
              phoneNumber: agentProfile.phoneNumber || agentProfile.phone,
              phone: agentProfile.phone || agentProfile.phoneNumber,
            }
          : undefined;

      // Validate input
      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
      }

      if (typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ error: 'Invalid input types' });
      }

      // Feature 3: Password Strength Requirements
      const passwordStrengthRegex =
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]).{8,}$/;
      if (!passwordStrengthRegex.test(password)) {
        return res.status(400).json({
          error:
            'Password must be at least 8 characters and contain at least one uppercase letter, one lowercase letter, one number, and one special character.',
        });
      }

      // Validate agent profile if role is agent
      if (role === 'agent') {
        if (
          !normalizedAgentProfile ||
          !normalizedAgentProfile.displayName ||
          !normalizedAgentProfile.phoneNumber
        ) {
          return res.status(400).json({
            error:
              'Agent profile with display name and phone number is required for agent registration',
          });
        }
      }

      // Register user (sends verification email)
      // Held roles are rejected outright; unknown strings default to 'visitor'.
      if (HELD_REGISTRATION_ROLES.includes(role)) {
        return res.status(400).json({ error: 'This account type is not available yet.' });
      }
      const requestedRole = REGISTRATION_ALLOWED_ROLES.includes(role) ? role : 'visitor';

      // Fail closed before creating an account when the deployed runtime has
      // no usable transactional-email configuration: an unverifiable account
      // would otherwise be stranded (created, but resend/forgot also 503).
      if (!isTransactionalEmailDeliveryAvailable()) {
        return res.status(503).json({
          code: 'EMAIL_UNAVAILABLE',
          error:
            'Registration is temporarily unavailable because verification email is not available. Please try again later.',
        });
      }

      const { verificationEmailSent, emailDelivery } = await authService.register(
        email,
        password,
        name,
        requestedRole as any,
        normalizedAgentProfile,
        legalAcceptance,
        getSafePostVerificationNext(next),
      );

      // Return success message - user must verify email before logging in
      const message =
        role === 'agent'
          ? 'Registration successful! Please check your email to verify your account. Your agent profile is pending review and will unlock after verification and approval.'
          : role === 'service_provider'
            ? 'Registration successful! Please verify your email, then complete your service provider profile. It will stay private until it is reviewed and approved. If you are approved, we expect providers to respond to customer requests within 1 business day.'
            : 'Registration successful. Please check your email to verify your account.';

      res.status(verificationEmailSent ? 201 : 202).json({
        success: true,
        verificationEmailSent,
        emailDelivery,
        message: verificationEmailSent
          ? message
          : 'Account created, but we could not send the verification email right now. Please use resend verification before logging in.',
      });
    } catch (error: any) {
      if (error instanceof RegistrationLegalError) {
        const status =
          error.code === 'LEGAL_RELEASE_UNAVAILABLE'
            ? 503
            : error.code === 'LEGAL_VERSION_STALE'
              ? 409
              : 400;
        return res.status(status).json({ code: error.code, error: error.message });
      }
      console.error('[Auth] Registration failed', {
        requestId: getRequestId(req),
        code: error?.code || null,
        name: error?.name || null,
      });

      if (
        error.message?.includes('already exists') ||
        error.message?.includes('Multiple accounts found for this email')
      ) {
        return res.status(409).json({ error: error.message });
      }

      res.status(500).json({ error: 'Registration failed' });
    }
  });

  /**
   * Login with email and password
   * POST /api/auth/login
   * Body: { email: string, password: string, rememberMe?: boolean }
   */
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const requestId = getRequestId(req);
    const emailFromBody = req.body?.email;
    const normalizedEmail =
      typeof emailFromBody === 'string' ? emailFromBody.trim().toLowerCase() : null;

    try {
      const { email, password, rememberMe } = req.body;

      // Validate input
      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
      }

      if (typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ error: 'Invalid input types' });
      }

      console.info('[Auth][Login] Attempt', { requestId });

      // Login user
      const { user, sessionToken } = await authService.login(email, password, rememberMe);
      console.info('[Auth][Login] Success', {
        requestId,
        userId: user.id,
      });

      let identityFlags = { hasReferrerIdentity: false, hasManagerIdentity: false };
      try {
        identityFlags = await getActiveDistributionIdentityFlags(user.id);
      } catch {
        // Authentication remains available if this optional projection is unavailable. The client
        // receives explicit false flags rather than stale or partially-resolved identity data.
        console.warn('[Auth] Distribution identity projection failed; returning false flags.', {
          requestId,
          userId: user.id,
        });
      }

      // Feature 4: "Remember Me" Functionality
      const maxAge = rememberMe
        ? 30 * 24 * 60 * 60 * 1000 // 30 days
        : 24 * 60 * 60 * 1000; // 24 hours

      // Set session cookie
      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, sessionToken, {
        ...cookieOptions,
        maxAge,
      });

      // Return success with user info
      res.json({
        success: true,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          ...identityFlags,
        },
      });
    } catch (error: any) {
      // Handle specific error cases with appropriate status codes
      const errorMessage = error?.message || 'Unknown error';

      console.error('[Auth][Login] Failure', {
        requestId,
        code: error?.code || null,
        name: error?.name || null,
      });

      if (
        errorMessage.includes('Invalid email or password') ||
        errorMessage.includes('verify your email')
      ) {
        return res.status(401).json({
          error: errorMessage,
          code: errorMessage.includes('verify your email') ? 'EMAIL_UNVERIFIED' : undefined,
          email: errorMessage.includes('verify your email') ? normalizedEmail : undefined,
        });
      }

      if (errorMessage.includes('OAuth login')) {
        return res.status(403).json({ error: errorMessage });
      }

      if (errorMessage.includes('Multiple accounts found for this email')) {
        return res.status(409).json({ error: errorMessage, requestId });
      }

      if (
        errorMessage.includes('pending review') ||
        errorMessage.includes('rejected') ||
        errorMessage.includes('suspended')
      ) {
        return res.status(403).json({ error: errorMessage });
      }

      if (errorMessage.includes('JWT_SECRET')) {
        return res
          .status(500)
          .json({ error: 'Server configuration error. Please contact support.', requestId });
      }

      // Database connection errors
      if (errorMessage.includes('connect') || errorMessage.includes('ECONNREFUSED')) {
        return res
          .status(503)
          .json({ error: 'Database service unavailable. Please try again later.', requestId });
      }

      res.status(500).json({
        error: 'Login failed',
        message: process.env.NODE_ENV === 'development' ? errorMessage : undefined,
        requestId,
      });
    }
  });

  /**
   * Logout (clear session cookie)
   * POST /api/auth/logout
   */
  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const cookieOptions = getSessionCookieOptions(req);
    try {
      await authService.revokeSessionFromCookieHeader(req.headers.cookie);
    } catch (error) {
      console.error('[Auth] Logout session revocation failed', {
        requestId: getRequestId(req),
        code: (error as any)?.code || null,
        name: (error as any)?.name || null,
      });
      return res.status(503).json({
        error: 'Secure logout is temporarily unavailable. Please retry shortly.',
        requestId: getRequestId(req),
      });
    }

    res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
    res.json({ success: true, message: 'Logged out successfully.' });
  });

  /**
   * Feature 1: Password Reset Functionality - Step 1
   * POST /api/auth/forgot-password
   * Body: { email: string }
   */
  app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
    try {
      const { email } = req.body;

      if (!email || typeof email !== 'string') {
        return res.status(400).json({ error: 'A valid email is required' });
      }

      // This is a deployment-wide state, so returning it before account lookup
      // does not disclose whether the submitted email belongs to a user.
      if (!isTransactionalEmailDeliveryAvailable()) {
        return res.status(503).json({
          error: 'Password reset email is unavailable right now. Please try again later.',
        });
      }

      await authService.forgotPassword(email);

      // Do not claim a message was delivered: an existing account can still
      // encounter a provider-side failure, and that detail must not reveal
      // account existence.
      res.json({
        success: true,
        message: RECOVERY_EMAIL_PENDING_MESSAGE,
      });
    } catch (error: any) {
      console.warn('[Auth] Forgot password failed', {
        requestId: getRequestId(req),
        code: error?.code || null,
        name: error?.name || null,
      });
      // Do not reveal a provider error for one account and not another.
      res.json({
        success: true,
        message: RECOVERY_EMAIL_PENDING_MESSAGE,
      });
    }
  });

  /**
   * Feature 1: Password Reset Functionality - Step 2
   * POST /api/auth/reset-password
   * Body: { token: string, newPassword: string }
   */
  app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
    try {
      const { token, newPassword } = req.body;

      if (!token || !newPassword || typeof token !== 'string' || typeof newPassword !== 'string') {
        return res.status(400).json({ error: 'A token and a new password are required' });
      }

      // Feature 3: Password Strength Requirements
      const passwordStrengthRegex =
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]).{8,}$/;
      if (!passwordStrengthRegex.test(newPassword)) {
        return res.status(400).json({
          error:
            'Password must be at least 8 characters and contain at least one uppercase letter, one lowercase letter, one number, and one special character.',
        });
      }

      await authService.resetPassword(token, newPassword);

      res.json({ success: true, message: 'Your password has been reset successfully.' });
    } catch (error: any) {
      console.warn('[Auth] Reset password failed', {
        requestId: getRequestId(req),
        code: error?.code || null,
        name: error?.name || null,
      });
      res.status(400).json({ error: 'The password reset token is invalid or has expired.' });
    }
  });

  /**
   * Feature 2: Email Verification for New Registrations
   * GET /api/auth/verify-email
   * Query: ?token=<verification_token>
   */
  app.get('/api/auth/verify-email', async (req: Request, res: Response) => {
    try {
      const { token } = req.query;

      if (!token || typeof token !== 'string') {
        return res.redirect(`${ENV.appUrl}/login?auth_error=verification_failed`);
      }

      const user = await authService.verifyEmail(token);
      const sessionToken = await authService.createSessionToken(
        user.id,
        user.email || '',
        user.name || user.email || 'User',
        user.sessionVersion,
        { expiresInMs: VERIFIED_SESSION_MAX_AGE_MS },
      );

      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, sessionToken, {
        ...cookieOptions,
        maxAge: VERIFIED_SESSION_MAX_AGE_MS,
      });

      const requestedNext = getSafePostVerificationNext(req.query.next);
      res.redirect(
        `${ENV.appUrl}${requestedNext ?? getPostVerificationPath(user.role)}`,
      );
    } catch (error: any) {
      console.warn('[Auth] Email verification failed', {
        requestId: getRequestId(req),
        code: error?.code || null,
        name: error?.name || null,
      });
      res.redirect(`${ENV.appUrl}/login?auth_error=verification_failed`);
    }
  });

  /**
   * Resend verification email for unverified accounts.
   * POST /api/auth/resend-verification
   * Body: { email: string }
   */
  app.post('/api/auth/resend-verification', async (req: Request, res: Response) => {
    try {
      const { email, next } = req.body;

      if (!email || typeof email !== 'string') {
        return res.status(400).json({ error: 'A valid email is required' });
      }

      // As above, fail uniformly before account lookup when the deployed
      // runtime has no usable transactional-email configuration.
      if (!isTransactionalEmailDeliveryAvailable()) {
        return res.status(503).json({
          error: 'Verification email is unavailable right now. Please try again later.',
        });
      }

      await authService.resendVerificationEmail(email, getSafePostVerificationNext(next));

      res.json({
        success: true,
        message: VERIFICATION_EMAIL_PENDING_MESSAGE,
      });
    } catch (error: any) {
      console.warn('[Auth] Resend verification failed', {
        requestId: getRequestId(req),
        code: error?.code || null,
        name: error?.name || null,
      });
      // Keep the response independent of account existence. A deployed
      // configuration outage was already handled before the lookup above.
      res.json({
        success: true,
        message: VERIFICATION_EMAIL_PENDING_MESSAGE,
      });
    }
  });
}
