import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { authorizeDatabaseOperation } from '../../server/_core/databaseAuthority/authorization';
import {
  createAuthoritySqlConnection,
  type AuthoritySqlConnection,
} from '../../server/_core/databaseAuthority/connectionAuthority';
import { resolveDatabaseAuthority } from '../../server/_core/databaseAuthority/context';
import { installSyntheticLegalRelease } from '../../server/test-utils/legalReleaseFixture';

const runId = randomUUID();
function browserPort(name: string, fallback: number): number {
  const configured = String(process.env[name] || '').trim();
  if (!configured) return fallback;
  const port = Number(configured);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be a TCP port between 1 and 65535.`);
  }
  return port;
}
const apiOrigin = `http://localhost:${browserPort('PROPERTY_LISTIFY_BROWSER_API_PORT', 5000)}`;
const appOrigin = `http://localhost:${browserPort('PROPERTY_LISTIFY_BROWSER_WEB_PORT', 5177)}`;
const emailCapture = '/tmp/property-listify-b05-agency-paid-mvp-email-capture.jsonl';
const reviewerEmail = 'ple-reviewer@listify.local';
const mobileViewport = Object.freeze({ width: 390, height: 844 });
const ownerEmail = `b05-owner-${runId}@invalid.example`;
const ownerPassword = `B05!${randomUUID()}9a`;
const firstMemberEmail = `b05-new-member-${runId}@invalid.example`;
const firstMemberPassword = `B05!${randomUUID()}9a`;
const secondMemberEmail = `b05-existing-member-${runId}@invalid.example`;
const secondMemberPassword = `B05!${randomUUID()}9a`;
const agencyName = `B05 Agency ${runId.slice(0, 8)}`;
const firstMemberName = `B05 New Member ${runId.slice(0, 8)}`;
const secondMemberName = `B05 Existing Member ${runId.slice(0, 8)}`;
const saleTitle = `B05 Agency Sale ${runId.slice(0, 8)}`;
const rentalTitle = `B05 Agency Rental ${runId.slice(0, 8)}`;
const onePixelPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL0uQAAAABJRU5ErkJggg==',
  'base64',
);

type Row = Record<string, unknown>;
type CapturedInvitation = {
  kind: 'agency_invitation';
  to: string;
  subject: string;
  invitationUrl: string;
  capturedAt: string;
};

let connection: AuthoritySqlConnection | undefined;
let legalFixture: Awaited<ReturnType<typeof installSyntheticLegalRelease>> | undefined;

function rowsFrom(result: unknown): Row[] {
  const first = Array.isArray(result) ? result[0] : undefined;
  return Array.isArray(first) ? (first as Row[]) : [];
}

async function query(statement: string, values: readonly unknown[] = []): Promise<Row[]> {
  if (!connection) throw new Error('B05 Database Authority connection is not initialized.');
  return rowsFrom(await connection.execute(statement, values));
}

function latestVerificationToken(): string | null {
  try {
    const messages = readFileSync(emailCapture, 'utf8').split('\n').filter(Boolean)
      .flatMap(line => {
        try {
          const value = JSON.parse(line) as { kind?: string; verificationUrl?: string };
          return value.kind === 'agency_verification' && value.verificationUrl ? [value] : [];
        } catch { return []; }
      });
    return new URL(messages.at(-1)?.verificationUrl || 'http://localhost').searchParams.get('token');
  } catch {
    return null;
  }
}

function capturedInvitations(): CapturedInvitation[] {
  try {
    return readFileSync(emailCapture, 'utf8')
      .split('\n')
      .filter(Boolean)
      .flatMap(line => {
        try {
          const value = JSON.parse(line) as CapturedInvitation;
          return value.kind === 'agency_invitation' ? [value] : [];
        } catch {
          // A concurrently appended final line may be incomplete briefly.
          return [];
        }
      });
  } catch {
    return [];
  }
}

async function waitForInvitationEmail(
  recipient: string,
  previousCount: number,
): Promise<CapturedInvitation> {
  let captured: CapturedInvitation | undefined;
  await expect
    .poll(
      () => {
        captured = capturedInvitations()
          .slice(previousCount)
          .filter(message => message.to.toLowerCase() === recipient.toLowerCase())
          .at(-1);
        return Boolean(captured);
      },
      { intervals: [250, 500, 1_000], timeout: 30_000 },
    )
    .toBe(true);
  if (!captured) throw new Error('The governed B05 transport did not capture the invitation email.');

  // Do not surface the token in a test report. The only link source is the
  // application-generated email captured in the private mode-0600 artifact.
  const parsed = new URL(captured.invitationUrl);
  expect(parsed.origin).toBe(appOrigin);
  expect(parsed.pathname).toBe('/accept-invitation');
  expect(parsed.searchParams.has('token')).toBe(true);
  return captured;
}

async function waitForVerificationToken(previous: string | null): Promise<string> {
  await expect
    .poll(() => latestVerificationToken(), { intervals: [250, 500, 1_000], timeout: 30_000 })
    .not.toBeNull();
  const token = latestVerificationToken();
  if (!token || token === previous) {
    throw new Error('The local verification transport did not produce a fresh application token.');
  }
  return token;
}

function reviewerPassword(): string {
  const password = process.env.LOCAL_PLE_REVIEWER_PASSWORD;
  if (!password) throw new Error('B05 needs the governed local finance/reviewer credential.');
  return password;
}

async function signIn(page: Page, input: { email: string; password: string; target: string }) {
  await page.goto(`/login?mode=signin&next=${encodeURIComponent(input.target)}`);
  const dialog = page.getByRole('dialog', { name: 'Welcome back' });
  await expect(dialog).toBeVisible();
  await dialog.getByPlaceholder('you@example.com').fill(input.email);
  await dialog.getByPlaceholder('Enter your password').fill(input.password);
  const response = page.waitForResponse(
    candidate => candidate.url().includes('/api/auth/login') && candidate.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  expect((await response).status()).toBe(200);
  await expect(page).toHaveURL(new RegExp(`${input.target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
}

async function signInAsReviewer(page: Page, target: string) {
  await signIn(page, { email: reviewerEmail, password: reviewerPassword(), target });
}

async function registerAndVerify(
  page: Page,
  input: {
    email: string;
    password: string;
    name: string;
    registrationPath: string;
    roleButton?: string;
    submitButton: string;
    expectedPath: RegExp;
  },
) {
  const previousToken = latestVerificationToken();
  await page.goto(input.registrationPath);
  if (input.roleButton) await page.getByRole('button', { name: input.roleButton }).click();
  const registration = page.getByRole('dialog');
  await expect(registration).toBeVisible();
  await registration.locator('input[name="name"]').fill(input.name);
  await registration.locator('input[name="email"]').fill(input.email);
  await registration.locator('input[name="password"]').fill(input.password);
  await registration.locator('input[name="confirmPassword"]').fill(input.password);
  await registration.locator('#registration-terms').click();
  const response = page.waitForResponse(
    candidate => candidate.url().includes('/api/auth/register') && candidate.request().method() === 'POST',
  );
  await registration.getByRole('button', { name: input.submitButton }).click();
  expect((await response).status()).toBe(201);

  const token = await waitForVerificationToken(previousToken);
  await page.goto(`${apiOrigin}/api/auth/verify-email?token=${encodeURIComponent(token)}`);
  await expect(page).toHaveURL(input.expectedPath);
}

async function selectSandtonLocation(page: Page, streetNumber: string, streetName: string) {
  const area = page.getByRole('combobox', { name: /Area \(suburb, locality, city or town\)/ });
  await area.fill('Sandton');
  await page.getByRole('listbox').getByRole('option', { name: /Sandton/ }).click();
  await page.locator('#location-street-number').fill(streetNumber);
  await page.locator('#location-street-name').fill(streetName);
  await page.getByRole('button', { name: 'Confirm location', exact: true }).click();
  await expect(page.getByText(/Ready to continue/)).toBeVisible();
}

async function next(page: Page) {
  const button = page.getByRole('button', { name: 'Next', exact: true });
  await expect(button).toBeEnabled();
  await button.click();
}

async function completeMemberProfile(
  page: Page,
  input: { name: string; phone: string; bio: string },
) {
  await page.goto('/agent/setup');
  await page.getByPlaceholder('Jane Doe').fill(input.name);
  await page.getByPlaceholder('+27 82 000 0000').first().fill(input.phone);
  await page.getByRole('button', { name: 'Save & Continue' }).click();
  await page.getByPlaceholder('Search suburb, city, or province').fill('Sandton');
  await page.locator('[cmdk-item]').filter({ hasText: 'Sandton' }).first().click();
  await page.getByRole('button', { name: 'Save & Continue' }).click();
  await page.getByPlaceholder('Residential Sales, Luxury').fill('Residential Sales, Agency');
  await page.getByPlaceholder('Apartment, House, Commercial').fill('House, Apartment');
  await page.getByRole('button', { name: 'Save & Continue' }).click();
  await page
    .getByPlaceholder('Tell clients about your experience and what you specialize in.')
    .fill(input.bio);
  await page.getByRole('button', { name: 'Save & Continue' }).click();
  await page.getByRole('button', { name: 'Complete Setup' }).click();
  await expect(page).toHaveURL(/\/agent\/dashboard/);
}

async function completeFirstMemberProfile(page: Page) {
  await expectMobileViewport(page);
  await completeMemberProfile(page, {
    name: firstMemberName,
    phone: '+27820000021',
    bio: 'A verified Agency member completing the paid B05 operating journey.',
  });
}

async function expectMobileViewport(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => ({
        width: window.innerWidth,
        touch: navigator.maxTouchPoints > 0,
      })),
    )
    .toMatchObject({ width: mobileViewport.width, touch: true });
}

async function createAndSubmitSaleListing(page: Page) {
  await page.goto('/listings/create');
  await expect(page.getByRole('heading', { name: 'How should this property be marketed?' })).toBeVisible();
  await page.getByRole('radio', { name: /For Sale/ }).click();
  await next(page);
  await page.getByRole('radio', { name: /House/ }).click();
  await next(page);
  await page.locator('#title').fill(saleTitle);
  await page
    .locator('#description')
    .fill('A complete Agency-owned sale listing for moderated B05 public discovery, buyer enquiry custody, and representative handover.');
  await page.locator('#core-bedrooms').fill('3');
  await page.locator('#core-bathrooms').fill('2');
  await page.locator('#core-internal-area').fill('145');
  await page.locator('#core-erf-area').fill('600');
  await next(page);
  await next(page);
  await page.getByLabel('Asking price in Rand').fill('2500000');
  await next(page);
  await selectSandtonLocation(page, '15', 'B05 Agency Avenue');
  await next(page);
  await page.locator('input[type=file]').setInputFiles(
    Array.from({ length: 5 }, (_, index) => ({
      name: `b05-sale-${index}.png`,
      mimeType: 'image/png',
      buffer: onePixelPng,
    })),
  );
  await expect(page.getByText('Uploaded Media (5)', { exact: true })).toBeVisible();
  await next(page);
  await expect(page.getByText('All readiness requirements are complete.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit Listing', exact: true })).toBeEnabled();
  const response = page.waitForResponse(
    candidate =>
      candidate.url().includes('listing.submitForReview') && candidate.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Submit Listing', exact: true }).click();
  expect((await response).status()).toBe(200);

  const [listing] = await query(
    `SELECT id, ownerId, agencyId, agentId, status, approvalStatus,
            canonical_place_id AS canonicalPlaceId
       FROM listings WHERE title = ? LIMIT 1`,
    [saleTitle],
  );
  expect(listing).toMatchObject({ status: 'pending_review', approvalStatus: 'pending' });
  expect(String(listing.canonicalPlaceId)).toMatch(/^pl-place-/);
  return {
    id: Number(listing.id),
    ownerId: Number(listing.ownerId),
    agencyId: Number(listing.agencyId),
    agentId: Number(listing.agentId),
    canonicalPlaceId: String(listing.canonicalPlaceId),
  };
}

async function createAndSubmitRentalListing(page: Page) {
  await page.goto('/listings/create');
  await expect(page.getByRole('heading', { name: 'How should this property be marketed?' })).toBeVisible();
  await page.getByRole('radio', { name: /To Rent/ }).click();
  await next(page);
  await page.getByRole('radio', { name: /House/ }).click();
  await next(page);
  await page.locator('#title').fill(rentalTitle);
  await page
    .locator('#description')
    .fill('A proportional rental Agency listing for B05 public discovery, representative enquiry custody, and rental decision coverage.');
  await page.locator('#core-bedrooms').fill('2');
  await page.locator('#core-bathrooms').fill('1');
  await page.locator('#core-internal-area').fill('85');
  await page.locator('#core-erf-area').fill('300');
  await next(page);
  await next(page);
  await page.getByLabel('Monthly rent in Rand').fill('18500');
  await page.getByLabel('Deposit status').selectOption('known');
  await page.getByLabel('Deposit amount in Rand').fill('18500');
  await page.getByLabel('Rental availability').selectOption('available_now');
  await page.getByLabel('Lease terms').selectOption('fixed_term');
  await page.getByLabel('Minimum lease months').fill('12');
  await page.getByLabel('Utilities responsibility').selectOption('not_included');
  await page.getByLabel('Rental furnishing').selectOption('unfurnished');
  await next(page);
  await selectSandtonLocation(page, '17', 'B05 Rental Road');
  await next(page);
  await page.locator('input[type=file]').setInputFiles(
    Array.from({ length: 5 }, (_, index) => ({
      name: `b05-rental-${index}.png`,
      mimeType: 'image/png',
      buffer: onePixelPng,
    })),
  );
  await next(page);
  const response = page.waitForResponse(
    candidate =>
      candidate.url().includes('listing.submitForReview') && candidate.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Submit Listing', exact: true }).click();
  expect((await response).status()).toBe(200);
  const [listing] = await query(
    `SELECT id, status, approvalStatus, canonical_place_id AS canonicalPlaceId
       FROM listings WHERE title = ? LIMIT 1`,
    [rentalTitle],
  );
  expect(listing).toMatchObject({ status: 'pending_review', approvalStatus: 'pending' });
  expect(String(listing.canonicalPlaceId)).toMatch(/^pl-place-/);
  return { id: Number(listing.id), canonicalPlaceId: String(listing.canonicalPlaceId) };
}

async function approveListing(reviewerPage: Page, listingId: number) {
  await reviewerPage.goto(`/admin/review/${listingId}`);
  await expect(reviewerPage.getByText('Listing review', { exact: true })).toBeVisible();
  await reviewerPage.getByRole('button', { name: 'Approve & publish', exact: true }).click();
  await expect(reviewerPage.getByText('Approve this listing for publication', { exact: true })).toBeVisible();
  await reviewerPage.getByRole('checkbox').check();
  await reviewerPage.getByPlaceholder('Any internal context about this approval…').fill(
    'B05 controlled Agency moderation approval.',
  );
  await reviewerPage.getByRole('button', { name: 'Confirm approval', exact: true }).click();
  await expect(
    reviewerPage.getByText('Property approved and published successfully', { exact: true }),
  ).toBeVisible();
  const [projection] = await query(
    `SELECT property.id AS propertyId, property.sourceListingId, listing.status, listing.approvalStatus
       FROM properties property INNER JOIN listings listing ON listing.id = property.sourceListingId
      WHERE listing.id = ? LIMIT 1`,
    [listingId],
  );
  expect(projection).toMatchObject({ sourceListingId: listingId, status: 'published', approvalStatus: 'approved' });
  return Number(projection.propertyId);
}

test.describe('B05 Agency paid MVP controlled acceptance', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    const authority = resolveDatabaseAuthority({
      operation: 'browser-verification',
      credentialClass: 'runtime',
    });
    if (
      authority.context.targetClass !== 'disposable-worktree' ||
      authority.context.targetFingerprintHash !== process.env.DATABASE_AUTHORITY_PARENT_FINGERPRINT
    ) {
      throw new Error('B05 requires the exact task-owned disposable Database Authority target.');
    }
    connection = await createAuthoritySqlConnection(
      authority,
      authorizeDatabaseOperation(authority, { root: process.cwd() }),
    );
    reviewerPassword();
    legalFixture = await installSyntheticLegalRelease({ reuseLocalBillingFixture: true });
    const [activeLegalRelease] = await query(
      'SELECT bundle_id AS bundleId FROM legal_active_release WHERE purpose = ?',
      ['account_registration'],
    );
    expect(activeLegalRelease?.bundleId).toBe(legalFixture.registrationChoice.bundleId);
  });

  test.afterAll(async () => {
    try {
      await connection?.end();
    } finally {
      await legalFixture?.cleanup();
    }
  });

  test('joins, pays, operates Agency inventory and leads, then retains Agency custody through revocation', async ({
    page: ownerPage,
    browser,
  }) => {
    const reviewerContext = await browser.newContext();
    const reviewerPage = await reviewerContext.newPage();
    const firstMemberContext = await browser.newContext({
      viewport: mobileViewport,
      screen: mobileViewport,
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const firstMemberPage = await firstMemberContext.newPage();
    const secondMemberContext = await browser.newContext();
    const secondMemberPage = await secondMemberContext.newPage();
    const draftIsolationContext = await browser.newContext();
    const draftIsolationPage = await draftIsolationContext.newPage();
    let subscriptionId = 0;
    let invoicePaymentReference = '';
    let billableAccountId = 0;
    let agencyId = 0;
    let salePropertyId = 0;
    let saleCanonicalPlaceId = '';
    let rentalCanonicalPlaceId = '';
    let leadId = 0;
    let saleListingId = 0;
    let firstMemberAgentId = 0;
    let secondMemberAgentId = 0;
    let firstMemberUserId = 0;
    let secondMemberUserId = 0;
    let prospectName = '';
    let contactSummary = '';
    let noteText = '';
    let followUpNote = '';

    try {
      await test.step('Agency-only product availability and owner registration', async () => {
        await ownerPage.goto('/advertise/sell/agencies');
        await expect(ownerPage.getByText(/R\s?999/).first()).toBeVisible();
        await expect(ownerPage.getByText(/once-off/i).first()).toBeVisible();
        await expect(ownerPage.getByText(/90 days/i).first()).toBeVisible();
        await expect(ownerPage.getByText(/no automatic renewal/i).first()).toBeVisible();
        await ownerPage.getByRole('link', { name: 'Create your Agency owner account' }).first().click();
        await expect(ownerPage).toHaveURL(/\/login\?mode=register/);
        const previousToken = latestVerificationToken();
        const registration = ownerPage.getByRole('dialog');
        await registration.locator('input[name="name"]').fill('B05 Agency Owner');
        await registration.locator('input[name="email"]').fill(ownerEmail);
        await registration.locator('input[name="password"]').fill(ownerPassword);
        await registration.locator('input[name="confirmPassword"]').fill(ownerPassword);
        await registration.locator('#registration-terms').click();
        const registered = ownerPage.waitForResponse(
          candidate => candidate.url().includes('/api/auth/register') && candidate.request().method() === 'POST',
        );
        await registration.getByRole('button', { name: 'Continue to agency setup' }).click();
        expect((await registered).status()).toBe(201);
        const verificationToken = await waitForVerificationToken(previousToken);
        await ownerPage.goto(`${apiOrigin}/api/auth/verify-email?token=${encodeURIComponent(verificationToken)}`);
        await expect(ownerPage).toHaveURL(/\/agency\/setup\?verified=true/);
      });

      await test.step('Agency setup creates the pending Agency-owned commercial principal', async () => {
        await ownerPage.locator('#name').fill(agencyName);
        await ownerPage.locator('#email').fill(ownerEmail);
        await ownerPage.locator('#phone').fill('+27820000020');
        await ownerPage.locator('#address').fill('20 B05 Agency Way');
        await ownerPage.locator('#city').fill('Johannesburg');
        await ownerPage.locator('#province').fill('Gauteng');
        await ownerPage
          .locator('#description')
          .fill('A controlled Agency business proving the paid member and operating value loop.');
        await ownerPage.getByRole('button', { name: 'Continue to Agency identity' }).click();
        await ownerPage.locator('#companyName').fill(`${agencyName} Realty`);
        await ownerPage.getByRole('button', { name: 'Continue to Team launch' }).click();
        await ownerPage.getByRole('button', { name: 'Continue to Launch Access' }).click();
        await expect(ownerPage.getByText(/does not issue an invoice, request payment, or activate publishing/i)).toBeVisible();
        await ownerPage.locator('label[for^="plan-"]').first().click();
        await ownerPage.locator('#authorityConfirmed').click();
        await ownerPage.getByRole('button', { name: 'Review onboarding' }).click();
        const onboarding = ownerPage.waitForResponse(
          candidate => candidate.url().includes('agency.createOnboarding') && candidate.request().method() === 'POST',
        );
        await ownerPage.getByRole('button', { name: 'Save and open workspace' }).click();
        expect((await onboarding).status()).toBe(200);
        await expect(ownerPage).toHaveURL(/\/agency\/overview/);

        const [record] = await query(
          `SELECT agency.id AS agencyId, owner.id AS ownerId, owner.emailVerified,
                  account.id AS billableAccountId, account.account_kind AS accountKind,
                  subscription.id AS subscriptionId, subscription.owner_type AS ownerType,
                  subscription.owner_id AS ownerIdOnSubscription, subscription.status,
                  plan.name AS planName
             FROM users owner
             INNER JOIN agencies agency ON agency.id = owner.agencyId
             INNER JOIN billable_accounts account ON account.agency_id = agency.id
             INNER JOIN subscriptions subscription ON subscription.billable_account_id = account.id
             INNER JOIN plans plan ON plan.id = subscription.plan_id
            WHERE owner.email = ? LIMIT 1`,
          [ownerEmail],
        );
        expect(record).toMatchObject({
          emailVerified: 1,
          accountKind: 'agency',
          ownerType: 'agency',
          status: 'pending_payment',
          planName: 'agency_launch_access',
        });
        agencyId = Number(record.agencyId);
        billableAccountId = Number(record.billableAccountId);
        subscriptionId = Number(record.subscriptionId);
        expect(Number(record.ownerIdOnSubscription)).toBe(agencyId);
      });

      await test.step('Privileged Agency approval and once-off invoice/proof path', async () => {
        await signInAsReviewer(reviewerPage, '/admin/agencies');
        await reviewerPage.getByPlaceholder('Search agencies by name, email, or city...').fill(agencyName);
        await reviewerPage.getByRole('button', { name: 'Verify', exact: true }).click();
        await expect(reviewerPage.getByText('Agency verification updated')).toBeVisible();

        await ownerPage.goto('/agency/billing');
        await expect(ownerPage.getByText(/R\s?999 once-off/).first()).toBeVisible();
        await expect(ownerPage.getByText('90 days of Agency Launch Access. No automatic renewal.')).toBeVisible();
        await expect(ownerPage.getByText('Monthly', { exact: true })).toHaveCount(0);
        await expect(ownerPage.getByText(/cancel at period end/i)).toHaveCount(0);
        await ownerPage.getByLabel(/I have reviewed the/).check();
        const issueInvoice = ownerPage.getByRole('button', { name: 'Request R999 invoice', exact: true });
        await expect(issueInvoice).toBeEnabled();
        const issued = ownerPage.waitForResponse(
          candidate => candidate.url().includes('billing.startManualEftCheckout') && candidate.request().method() === 'POST',
        );
        await issueInvoice.click();
        expect((await issued).status()).toBe(200);
        await expect(ownerPage.getByRole('button', { name: 'Continue to outstanding invoice', exact: true })).toBeVisible();
        const continued = ownerPage.waitForResponse(
          candidate => candidate.url().includes('billing.startManualEftCheckout') && candidate.request().method() === 'POST',
        );
        await ownerPage.getByRole('button', { name: 'Continue to outstanding invoice', exact: true }).click();
        expect((await continued).status()).toBe(200);

        const [invoice] = await query(
          `SELECT id, invoice_number AS invoiceNumber, amount_due AS amountDue, status, payment_reference AS paymentReference
             FROM billing_invoices WHERE billable_account_id = ? ORDER BY id DESC LIMIT 1`,
          [billableAccountId],
        );
        expect(invoice).toMatchObject({ amountDue: 99900, status: 'issued' });
        invoicePaymentReference = String(invoice.paymentReference || '');
        expect(invoicePaymentReference.length).toBeGreaterThan(0);
        const [invoiceCount] = await query(
          'SELECT COUNT(*) AS total FROM billing_invoices WHERE billable_account_id = ?',
          [billableAccountId],
        );
        expect(Number(invoiceCount.total)).toBe(1);

        await ownerPage
          .locator(`#eft-date-${invoice.id}`)
          .fill(new Date().toISOString().slice(0, 10));
        await ownerPage.locator(`#eft-payer-${invoice.id}`).fill(agencyName);
        const proof = ownerPage.waitForResponse(
          candidate => candidate.url().includes('billing.submitLaunchAccessPaymentNotice') && candidate.request().method() === 'POST',
        );
        await ownerPage.getByRole('button', { name: 'I’ve paid', exact: true }).click();
        expect((await proof).status()).toBe(200);
        await expect(ownerPage.getByText('Payment notification submitted. Bank verification is pending.')).toBeVisible();

        const [underReview] = await query(
          `SELECT subscription.status, payment.state, invoice.status AS invoiceStatus
             FROM subscriptions subscription
             INNER JOIN billing_invoices invoice ON invoice.subscription_id = subscription.id
             INNER JOIN billing_payments payment ON payment.invoice_id = invoice.id
            WHERE subscription.id = ? ORDER BY payment.id DESC LIMIT 1`,
          [subscriptionId],
        );
        expect(underReview).toMatchObject({
          status: 'payment_under_review',
          state: 'under_review',
          invoiceStatus: 'submitted',
        });
      });

      await test.step('Finance approval creates only the Agency-owned 90-day term', async () => {
        await signInAsReviewer(reviewerPage, '/admin/finance');
        await expect(reviewerPage.getByRole('heading', { name: 'Finance', exact: true })).toBeVisible();
        const financeRow = reviewerPage.getByRole('row').filter({ hasText: ownerEmail }).first();
        await expect(financeRow).toBeVisible();
        await financeRow.getByRole('button', { name: 'Approve', exact: true }).click();
        await expect(reviewerPage.getByRole('dialog', { name: 'Reconcile received EFT funds' })).toBeVisible();
        await reviewerPage.getByLabel('Verified amount received (R)').fill('999.00');
        await reviewerPage.getByLabel('Reference shown on the received bank transaction').fill(invoicePaymentReference);
        await reviewerPage.getByLabel('Finance reconciliation note').fill(
          'B05 controlled EFT reconciliation against the Agency-owned R999 invoice.',
        );
        await reviewerPage.getByRole('button', { name: 'Confirm finance approval', exact: true }).click();
        await expect(reviewerPage.getByText('Finance review recorded')).toBeVisible();

        const [term] = await query(
          `SELECT subscription.status,
                  TIMESTAMPDIFF(SECOND, subscription.current_period_start, subscription.current_period_end) AS termSeconds,
                  account.account_kind AS accountKind, account.agency_id AS accountAgencyId,
                  subscription.owner_type AS ownerType, subscription.owner_id AS ownerId,
                  plan.name AS planName
             FROM subscriptions subscription
             INNER JOIN billable_accounts account ON account.id = subscription.billable_account_id
             INNER JOIN plans plan ON plan.id = subscription.plan_id
            WHERE subscription.id = ?`,
          [subscriptionId],
        );
        expect(term).toMatchObject({
          status: 'active',
          accountKind: 'agency',
          accountAgencyId: agencyId,
          ownerType: 'agency',
          ownerId: agencyId,
          planName: 'agency_launch_access',
        });
        expect(Number(term.termSeconds)).toBe(90 * 24 * 60 * 60);
      });

      await test.step('New-user invitation uses the captured application URL and grants one canonical membership', async () => {
        const captureCount = capturedInvitations().length;
        await ownerPage.goto('/agency/team/invitations');
        await ownerPage.getByPlaceholder('agent@example.com').fill(firstMemberEmail);
        const invitationRequest = ownerPage.waitForResponse(
          candidate => candidate.url().includes('invitation.create') && candidate.request().method() === 'POST',
        );
        await ownerPage.getByRole('button', { name: 'Send invitation', exact: true }).click();
        expect((await invitationRequest).status()).toBe(200);
        const message = await waitForInvitationEmail(firstMemberEmail, captureCount);
        await expect(ownerPage.getByText(firstMemberEmail, { exact: true })).toBeVisible();

        await registerAndVerify(firstMemberPage, {
          email: firstMemberEmail,
          password: firstMemberPassword,
          name: firstMemberName,
          registrationPath: '/login?mode=register',
          roleButton: 'Buyer / User',
          submitButton: 'Create free account',
          expectedPath: /\/user\/dashboard\?verified=true/,
        });
        // This is the URL delivered by the real invitation email, never a
        // reconstructed link or SQL token extraction.
        await firstMemberPage.goto(message.invitationUrl);
        await expect(firstMemberPage.getByText(agencyName, { exact: true })).toBeVisible();
        const accepted = firstMemberPage.waitForResponse(
          candidate => candidate.url().includes('invitation.accept') && candidate.request().method() === 'POST',
        );
        await firstMemberPage.getByRole('button', { name: 'Accept Invitation', exact: true }).click();
        expect((await accepted).status()).toBe(200);
        await expect(firstMemberPage).toHaveURL(/\/agent\/(dashboard|setup)/);
        await completeFirstMemberProfile(firstMemberPage);

        const [membership] = await query(
          `SELECT user.id AS userId, agent.id AS agentId, membership.status, membership.effective_to AS effectiveTo,
                  invitation.status AS invitationStatus
             FROM users user
             INNER JOIN agents agent ON agent.userId = user.id
             INNER JOIN agency_agent_memberships membership ON membership.agent_id = agent.id
             INNER JOIN invitations invitation ON invitation.acceptedBy = user.id
            WHERE user.email = ? AND membership.agency_id = ? ORDER BY invitation.id DESC LIMIT 1`,
          [firstMemberEmail, agencyId],
        );
        expect(membership).toMatchObject({ status: 'active', effectiveTo: null, invitationStatus: 'accepted' });
        firstMemberUserId = Number(membership.userId);
        firstMemberAgentId = Number(membership.agentId);
        await firstMemberPage.goto('/agent/dashboard');
        await expect(firstMemberPage.getByText('Your agency manages Launch Access')).toBeVisible();
        await firstMemberPage.goto('/agent/select-package');
        await expect(firstMemberPage.getByTestId('agent-package-preparation')).toBeVisible();
        const [personalBilling] = await query(
          `SELECT COUNT(*) AS total
             FROM billable_accounts account
             INNER JOIN users user ON user.id = account.user_id
            WHERE account.account_kind = 'agent' AND user.email = ?`,
          [firstMemberEmail],
        );
        expect(Number(personalBilling.total)).toBe(0);
      });

      await test.step('Existing verified user accepts a second delivered invitation', async () => {
        await registerAndVerify(secondMemberPage, {
          email: secondMemberEmail,
          password: secondMemberPassword,
          name: secondMemberName,
          registrationPath: '/login?mode=register',
          roleButton: 'Buyer / User',
          submitButton: 'Create free account',
          expectedPath: /\/user\/dashboard\?verified=true/,
        });
        const captureCount = capturedInvitations().length;
        await ownerPage.goto('/agency/team/invitations');
        await ownerPage.getByPlaceholder('agent@example.com').fill(secondMemberEmail);
        const invitationRequest = ownerPage.waitForResponse(
          candidate => candidate.url().includes('invitation.create') && candidate.request().method() === 'POST',
        );
        await ownerPage.getByRole('button', { name: 'Send invitation', exact: true }).click();
        expect((await invitationRequest).status()).toBe(200);
        const message = await waitForInvitationEmail(secondMemberEmail, captureCount);
        await secondMemberPage.goto(message.invitationUrl);
        await secondMemberPage.getByRole('button', { name: 'Accept Invitation', exact: true }).click();
        await expect(secondMemberPage).toHaveURL(/\/agent\/(dashboard|setup)/);

        const [membership] = await query(
          `SELECT user.id AS userId, agent.id AS agentId, membership.status, membership.effective_to AS effectiveTo
             FROM users user
             INNER JOIN agents agent ON agent.userId = user.id
             INNER JOIN agency_agent_memberships membership ON membership.agent_id = agent.id
            WHERE user.email = ? AND membership.agency_id = ? LIMIT 1`,
          [secondMemberEmail, agencyId],
        );
        expect(membership).toMatchObject({ status: 'active', effectiveTo: null });
        secondMemberUserId = Number(membership.userId);
        secondMemberAgentId = Number(membership.agentId);
      });

      await test.step('A current member creates Agency inventory, custody-confirmed media, and moderated public projections', async () => {
        const sale = await createAndSubmitSaleListing(firstMemberPage);
        saleListingId = sale.id;
        expect(sale.ownerId).toBe(firstMemberUserId);
        expect(sale.agencyId).toBe(agencyId);
        expect(sale.agentId).toBe(firstMemberAgentId);
        const [media] = await query(
          `SELECT COUNT(*) AS total FROM listing_media
            WHERE listingId = ? AND mediaType = 'image' AND processingStatus = 'completed'`,
          [sale.id],
        );
        expect(Number(media.total)).toBe(5);
        saleCanonicalPlaceId = sale.canonicalPlaceId;
        salePropertyId = await approveListing(reviewerPage, sale.id);
        const rental = await createAndSubmitRentalListing(firstMemberPage);
        rentalCanonicalPlaceId = rental.canonicalPlaceId;
        const rentalPropertyId = await approveListing(reviewerPage, rental.id);
        const publicContext = await browser.newContext({
          viewport: mobileViewport,
          screen: mobileViewport,
          deviceScaleFactor: 2,
          isMobile: true,
          hasTouch: true,
        });
        const publicPage = await publicContext.newPage();
        try {
          await publicPage.goto(
            `/property-for-sale?canonicalPlaceId=${encodeURIComponent(saleCanonicalPlaceId)}`,
          );
          await publicPage.getByRole('link', { name: `View ${saleTitle}` }).click();
          await expect(publicPage).toHaveURL(new RegExp(`/property/${salePropertyId}(?:-|$)`));
          await expectMobileViewport(publicPage);
          await expect(publicPage.getByRole('heading', { name: saleTitle, exact: true })).toBeVisible();
          await expect(
            publicPage.getByLabel('Listing organization').getByText(agencyName, { exact: true }),
          ).toBeVisible();
          await expect(publicPage.getByRole('button', { name: `Open photo gallery for ${saleTitle}` })).toBeVisible();

          await publicPage.goto(
            `/property-to-rent?canonicalPlaceId=${encodeURIComponent(rentalCanonicalPlaceId)}`,
          );
          await publicPage.getByRole('link', { name: `View ${rentalTitle}` }).click();
          await expect(publicPage).toHaveURL(new RegExp(`/property/${rentalPropertyId}(?:-|$)`));
          await expect(
            publicPage.getByRole('complementary', { name: 'Rental decision summary' }),
          ).toBeVisible();
        } finally {
          await publicContext.close();
        }
      });

      await test.step('Buyer enquiry stays in Agency custody through replay, reassignment, and follow-up', async () => {
        const buyerContext = await browser.newContext({
          viewport: mobileViewport,
          screen: mobileViewport,
          deviceScaleFactor: 2,
          isMobile: true,
          hasTouch: true,
        });
        const buyerPage = await buyerContext.newPage();
        prospectName = `B05 Prospect ${runId.slice(0, 8)}`;
        const prospectEmail = `b05-prospect-${runId}@example.test`;
        const prospectMessage = `Please arrange a viewing for ${saleTitle}.`;
        try {
          await buyerPage.goto(`/property/${salePropertyId}`);
          await expectMobileViewport(buyerPage);
          await buyerPage.getByRole('button', { name: 'Request a viewing', exact: true }).first().click();
          const enquiry = buyerPage.getByRole('dialog', { name: 'Request a viewing' });
          await enquiry.getByLabel('Your Name').fill(prospectName);
          await enquiry.getByLabel('Email Address').fill(prospectEmail);
          await enquiry.getByLabel('Phone Number').fill('+27825550199');
          await enquiry.getByLabel('Message').fill(prospectMessage);
          await enquiry.getByLabel(/I agree to be contacted about this enquiry/).check();
          const sent = buyerPage.waitForRequest(
            candidate => candidate.url().includes('/api/trpc/leads.create') && candidate.method() === 'POST',
          );
          await enquiry.getByRole('button', { name: 'Submit viewing request', exact: true }).click();
          const request = await sent;
          await expect(buyerPage.getByRole('dialog', { name: 'Enquiry received' })).toBeVisible();
          const replay = await buyerPage.request.fetch(request.url(), {
            method: request.method(),
            headers: { 'content-type': (await request.headerValue('content-type')) || 'application/json' },
            data: request.postData() || undefined,
          });
          expect(replay.status()).toBe(200);
        } finally {
          await buyerContext.close();
        }

        const [lead] = await query(
          `SELECT id, agencyId, agentId, assigned_to AS assignedTo, capture_request_id AS captureRequestId
             FROM leads WHERE propertyId = ? AND email = ? ORDER BY id DESC LIMIT 1`,
          [salePropertyId, prospectEmail],
        );
        expect(lead).toMatchObject({ agencyId, agentId: firstMemberAgentId });
        leadId = Number(lead.id);
        const [replayCount] = await query(
          'SELECT COUNT(*) AS total FROM leads WHERE propertyId = ? AND capture_request_id = ?',
          [salePropertyId, lead.captureRequestId],
        );
        expect(Number(replayCount.total)).toBe(1);

        await ownerPage.goto('/agency/leads');
        await ownerPage.getByText(prospectName, { exact: true }).click();
        const detail = ownerPage.getByRole('dialog', { name: prospectName });
        await expect(detail).toBeVisible();
        await expect(detail.getByText(saleTitle, { exact: true })).toBeVisible();
        await detail.getByLabel('Lead assignee').selectOption(String(firstMemberAgentId));
        await expect
          .poll(async () => (await query('SELECT agentId, assigned_to AS assignedTo, agencyId FROM leads WHERE id = ?', [leadId]))[0])
          .toMatchObject({ agentId: firstMemberAgentId, agencyId });
        await detail.getByLabel('Lead assignee').selectOption(String(secondMemberAgentId));
        await expect
          .poll(async () => (await query('SELECT agentId, assigned_to AS assignedTo, agencyId FROM leads WHERE id = ?', [leadId]))[0])
          .toMatchObject({ agentId: secondMemberAgentId, agencyId });

        contactSummary = `Called ${prospectName}; confirmed interest and agreed next steps.`;
        noteText = `Owner note for ${prospectName}: confirm the property detail and representative.`;
        followUpNote = `Follow up with ${prospectName} after the Agency assignment handover.`;
        await detail.getByLabel('Buyer contact summary').fill(contactSummary);
        await detail.getByLabel('Buyer contact next action').fill('Confirm viewing availability');
        await detail.getByRole('button', { name: 'Record contact and next action', exact: true }).click();
        await expect(detail.getByText(contactSummary, { exact: true })).toBeVisible();
        await detail.getByPlaceholder('Add contact notes').fill(noteText);
        await detail.getByRole('button', { name: 'Save note', exact: true }).click();
        await expect(detail.getByText(noteText, { exact: true })).toBeVisible();
        const followUpAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
        await detail.getByLabel('Lead follow-up at').fill(followUpAt);
        await detail
          .getByPlaceholder('What happened, and what should happen next?')
          .fill(followUpNote);
        const scheduled = ownerPage.waitForResponse(
          candidate => candidate.url().includes('agency.setLeadFollowUp') && candidate.request().method() === 'POST',
        );
        await detail.getByRole('button', { name: 'Schedule', exact: true }).click();
        expect((await scheduled).status()).toBe(200);
        await expect(detail.getByText(followUpNote, { exact: true }).last()).toBeVisible();
        await ownerPage.reload();
        await ownerPage.getByText(prospectName, { exact: true }).click();
        const reloadedDetail = ownerPage.getByRole('dialog', { name: prospectName });
        await expect(reloadedDetail.getByText(contactSummary, { exact: true })).toBeVisible();
        await expect(reloadedDetail.getByText(noteText, { exact: true })).toBeVisible();
        await expect(reloadedDetail.getByText(followUpNote, { exact: true }).last()).toBeVisible();

        const [custody] = await query(
          `SELECT agencyId, agentId, assigned_to AS assignedTo, firstRespondedAt, lastContactedAt, nextFollowUp
             FROM leads WHERE id = ?`,
          [leadId],
        );
        expect(custody).toMatchObject({ agencyId, agentId: secondMemberAgentId });
        expect(custody.firstRespondedAt).toBeTruthy();
        expect(custody.lastContactedAt).toBeTruthy();
        expect(custody.nextFollowUp).toBeTruthy();
      });

      await test.step('Ordinary member administration remains closed and same-browser drafts remain owner-bound', async () => {
        await secondMemberPage.goto('/agency/leads');
        await expect(secondMemberPage).toHaveURL(/\/agent\/dashboard/);
        await secondMemberPage.goto('/agency/team/invitations');
        await expect(secondMemberPage).toHaveURL(/\/agent\/dashboard/);

        await signIn(draftIsolationPage, {
          email: firstMemberEmail,
          password: firstMemberPassword,
          target: '/agent/dashboard',
        });
        await draftIsolationPage.goto('/listings/create');
        await draftIsolationPage.getByRole('radio', { name: /For Sale/ }).click();
        await next(draftIsolationPage);
        await draftIsolationPage.getByRole('radio', { name: /House/ }).click();
        await next(draftIsolationPage);
        const privateDraftTitle = `B05 member-private-draft-${runId.slice(0, 8)}`;
        const privateDraftDescription =
          `A private B05 member draft description for ${runId.slice(0, 8)} owner-bound draft isolation.`;
        await draftIsolationPage.locator('#title').fill(privateDraftTitle);
        await draftIsolationPage.locator('#description').fill(privateDraftDescription);
        const saveDraft = draftIsolationPage.waitForResponse(
          candidate =>
            candidate.url().includes('listing.create') && candidate.request().method() === 'POST',
        );
        await draftIsolationPage.getByRole('button', { name: 'Save private draft', exact: true }).click();
        expect((await saveDraft).status()).toBe(200);
        await expect(
          draftIsolationPage.getByText('Private draft saved to your account', { exact: true }),
        ).toBeVisible();
        const [savedDraft] = await query(
          `SELECT id, ownerId, status FROM listings WHERE title = ? LIMIT 1`,
          [privateDraftTitle],
        );
        expect(savedDraft).toMatchObject({ ownerId: firstMemberUserId, status: 'draft' });

        await draftIsolationPage.goto('/agent/dashboard');
        const logout = draftIsolationPage.waitForResponse(
          candidate => candidate.url().includes('auth.logout') && candidate.request().method() === 'POST',
        );
        await draftIsolationPage.getByRole('button', { name: 'Logout', exact: true }).click();
        expect((await logout).status()).toBe(200);
        await expect(draftIsolationPage).toHaveURL(/\/login$/);
        await signIn(draftIsolationPage, {
          email: secondMemberEmail,
          password: secondMemberPassword,
          target: '/agent/dashboard',
        });
        await draftIsolationPage.goto('/agent/listings');
        await expect(draftIsolationPage.getByText(privateDraftTitle, { exact: true })).toHaveCount(0);
        await completeMemberProfile(draftIsolationPage, {
          name: secondMemberName,
          phone: '+27820000022',
          bio: 'A verified existing Agency member proving the same-browser draft ownership boundary.',
        });
        await draftIsolationPage.goto('/listings/create');
        await expect(draftIsolationPage.getByRole('dialog', { name: 'Resume Draft Listing?' })).toHaveCount(0);
        await expect(
          draftIsolationPage.getByRole('heading', { name: 'How should this property be marketed?' }),
        ).toBeVisible();
        await draftIsolationPage.getByRole('radio', { name: /For Sale/ }).click();
        await next(draftIsolationPage);
        await draftIsolationPage.getByRole('radio', { name: /House/ }).click();
        await next(draftIsolationPage);
        await expect(draftIsolationPage.locator('#title')).toHaveValue('');
        await expect(draftIsolationPage.locator('#title')).not.toHaveValue(privateDraftTitle);
      });

      await test.step('Agency owner revokes member access through the team workflow and retains Agency custody', async () => {
        const revokedMemberContext = await browser.newContext({
          viewport: mobileViewport,
          screen: mobileViewport,
          deviceScaleFactor: 2,
          isMobile: true,
          hasTouch: true,
        });
        const revokedMemberPage = await revokedMemberContext.newPage();
        try {
          await signIn(revokedMemberPage, {
            email: firstMemberEmail,
            password: firstMemberPassword,
            target: '/agent/dashboard',
          });

          await ownerPage.goto('/agency/team');
          await ownerPage.getByPlaceholder('Search members').fill(firstMemberEmail);
          await expect(
            ownerPage.getByRole('button', { name: new RegExp(firstMemberName) }),
          ).toBeVisible();
          const deactivate = ownerPage.getByRole('button', { name: 'Deactivate', exact: true });
          await expect(deactivate).toHaveCount(1);
          await deactivate.click();
          const deactivation = ownerPage.getByRole('dialog', { name: firstMemberName });
          await expect(deactivation.getByText('Deactivate member', { exact: true })).toBeVisible();
          const reassignment = deactivation.getByRole('combobox');
          await expect(reassignment).toHaveCount(1);
          await expect(reassignment).toHaveValue('');
          await reassignment.selectOption({ label: secondMemberName });
          const membershipUpdate = ownerPage.waitForResponse(
            response =>
              response.url().includes('agency.setAgentMembershipStatus') &&
              response.request().method() === 'POST',
          );
          await ownerPage.getByRole('button', { name: 'Confirm deactivation', exact: true }).click();
          expect((await membershipUpdate).status()).toBe(200);
          await expect(deactivation.getByText('suspended', { exact: true })).toBeVisible();
          await ownerPage.keyboard.press('Escape');
          await expect(deactivation).toHaveCount(0);
          await expect(
            ownerPage.getByRole('button', { name: new RegExp(firstMemberName) }),
          ).toContainText('suspended');

          await revokedMemberPage.goto('/agent/dashboard');
          await expect(revokedMemberPage).toHaveURL(/\/user\/dashboard$/);
          await expect(
            revokedMemberPage.getByText('Your agency manages Launch Access'),
          ).toHaveCount(0);

          const [revokedMembership] = await query(
            `SELECT user.role AS userRole, agent.status AS agentStatus,
                    membership.status AS membershipStatus, membership.effective_to AS effectiveTo
               FROM users user
               INNER JOIN agents agent ON agent.userId = user.id
               INNER JOIN agency_agent_memberships membership ON membership.agent_id = agent.id
              WHERE user.email = ? AND membership.agency_id = ?`,
            [firstMemberEmail, agencyId],
          );
          expect(revokedMembership).toMatchObject({
            userRole: 'visitor',
            agentStatus: 'suspended',
            membershipStatus: 'suspended',
          });
          expect(revokedMembership.effectiveTo).toBeTruthy();

          const [retainedListing] = await query(
            `SELECT ownerId, agencyId, agentId, status, approvalStatus
               FROM listings WHERE id = ?`,
            [saleListingId],
          );
          expect(retainedListing).toMatchObject({
            ownerId: firstMemberUserId,
            agencyId,
            agentId: secondMemberAgentId,
            status: 'published',
            approvalStatus: 'approved',
          });

          const [retainedLead] = await query(
            `SELECT agencyId, agentId, assigned_to AS assignedTo,
                    firstRespondedAt, lastContactedAt, nextFollowUp
               FROM leads WHERE id = ?`,
            [leadId],
          );
          expect(retainedLead).toMatchObject({
            agencyId,
            agentId: secondMemberAgentId,
            assignedTo: secondMemberUserId,
          });
          expect(retainedLead.firstRespondedAt).toBeTruthy();
          expect(retainedLead.lastContactedAt).toBeTruthy();
          expect(retainedLead.nextFollowUp).toBeTruthy();
          const [retainedActivities] = await query(
            'SELECT COUNT(*) AS total FROM lead_activities WHERE leadId = ?',
            [leadId],
          );
          expect(Number(retainedActivities.total)).toBeGreaterThanOrEqual(4);

          const [retainedTerm] = await query(
            `SELECT subscription.status, subscription.owner_type AS ownerType,
                    subscription.owner_id AS ownerId, account.account_kind AS accountKind,
                    account.agency_id AS accountAgencyId, plan.name AS planName
               FROM subscriptions subscription
               INNER JOIN billable_accounts account ON account.id = subscription.billable_account_id
               INNER JOIN plans plan ON plan.id = subscription.plan_id
              WHERE subscription.id = ?`,
            [subscriptionId],
          );
          expect(retainedTerm).toMatchObject({
            status: 'active',
            ownerType: 'agency',
            ownerId: agencyId,
            accountKind: 'agency',
            accountAgencyId: agencyId,
            planName: 'agency_launch_access',
          });

          await secondMemberPage.goto('/agent/dashboard');
          await expect(secondMemberPage.getByText('Your agency manages Launch Access')).toBeVisible();
          await secondMemberPage.goto('/agency/leads');
          await expect(secondMemberPage).toHaveURL(/\/agent\/dashboard/);

          const [personalAccess] = await query(
            `SELECT COUNT(*) AS total
               FROM billable_accounts account
               INNER JOIN users user ON user.id = account.user_id
              WHERE account.account_kind = 'agent'
                AND user.email IN (?, ?)`,
            [firstMemberEmail, secondMemberEmail],
          );
          expect(Number(personalAccess.total)).toBe(0);
        } finally {
          await revokedMemberContext.close();
        }
      });
    } finally {
      await Promise.allSettled([
        reviewerContext.close(),
        firstMemberContext.close(),
        secondMemberContext.close(),
        draftIsolationContext.close(),
      ]);
    }
  });
});
