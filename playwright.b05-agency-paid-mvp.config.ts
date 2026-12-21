import { defineConfig, devices } from '@playwright/test';

/**
 * B05 runs only through an authority-wrapped disposable target. The backend
 * receives the exact Agency product selector and a private local mail capture
 * sink; the capture is deliberately under /tmp and never a committed artifact.
 */
const runtimeLog = '/tmp/property-listify-b05-agency-paid-mvp-browser-runtime.log';
const emailCapture = '/tmp/property-listify-b05-agency-paid-mvp-email-capture.jsonl';

function browserPort(name: string, fallback: number): number {
  const configured = String(process.env[name] || '').trim();
  if (!configured) return fallback;
  const port = Number(configured);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be a TCP port between 1 and 65535.`);
  }
  return port;
}

const apiPort = browserPort('PROPERTY_LISTIFY_BROWSER_API_PORT', 5000);
const webPort = browserPort('PROPERTY_LISTIFY_BROWSER_WEB_PORT', 5177);
const apiOrigin = `http://localhost:${apiPort}`;
const webOrigin = `http://localhost:${webPort}`;

export default defineConfig({
  testDir: './e2e/b05',
  outputDir: '/tmp/property-listify-b05-agency-paid-mvp-browser-results',
  // This is one deliberately joined paid/member/business journey. Keep the
  // timeout above the sum of its real browser and local-transport boundaries.
  timeout: 12 * 60_000,
  expect: { timeout: 25_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [
    ['html', { outputFolder: '/tmp/property-listify-b05-agency-paid-mvp-browser-report' }],
    ['list'],
  ],
  use: {
    baseURL: webOrigin,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'Desktop Chrome',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: [
    {
      command: `sh -c 'umask 077; : > ${runtimeLog}; : > ${emailCapture}; chmod 600 ${emailCapture}; exec pnpm exec tsx scripts/mvp-local-runtime.mts >> ${runtimeLog} 2>&1'`,
      env: {
        PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_FIXTURE: 'true',
        PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_PRODUCT_KEYS: 'agency_launch_access',
        PROPERTY_LISTIFY_GOVERNED_B05_EMAIL_CAPTURE_PATH: emailCapture,
        PROPERTY_LISTIFY_BROWSER_API_PORT: String(apiPort),
        PROPERTY_LISTIFY_BROWSER_WEB_PORT: String(webPort),
      },
      url: `${apiOrigin}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `cross-env VITE_API_URL=${apiOrigin} DEV_API_PROXY_TARGET=${apiOrigin} VITE_DEPLOY_ENV=development pnpm exec vite --host localhost --port ${webPort} --strictPort`,
      url: webOrigin,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
