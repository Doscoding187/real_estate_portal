// Vercel evaluates this at deployment time. Only the approved production
// target may proxy dynamic sitemap requests to the production API.
const production =
  process.env.VERCEL_ENV === 'production' && process.env.VITE_DEPLOY_ENV === 'production';

export const config = {
  // The production Git trigger is restored for the recorded frontend release step, so the
  // production deploy happens from the integration base at merge time.
  git: { deploymentEnabled: { main: true, 'infra/vm3-prepurchase-20261226': false } },
  buildCommand: 'pnpm build:frontend',
  outputDirectory: 'dist/public',
  framework: null,
  routes: [
    // Explicit routes compile before the top-level headers property. Apply
    // protection before any terminating asset, sitemap or SPA route.
    {
      src: '/(.*)',
      headers: {
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        ...(!production ? { 'X-Robots-Tag': 'noindex, nofollow' } : {}),
      },
      continue: true,
    },
    ...(production
      ? [
          { src: '/robots.txt', dest: 'https://api.propertylistifysa.co.za/robots.txt' },
          { src: '/sitemap.xml', dest: 'https://api.propertylistifysa.co.za/sitemap.xml' },
          {
            src: '/sitemap-(.*)\\.xml',
            dest: 'https://api.propertylistifysa.co.za/sitemap-$1.xml',
          },
        ]
      : [
          { src: '/robots.txt', dest: '/robots-staging.txt' },
          { src: '/sitemap(.*)\\.xml', dest: '/sitemap-staging.xml' },
        ]),
    { src: '/assets/(.*)', dest: '/assets/$1' },
    { src: '/version.json', dest: '/version.json' },
    // The national entry gets a static document. Every geographic path below it resolves
    // through the canonical Place URL projection in the application.
    { src: '/south-africa/?', dest: '/south-africa/index.html' },
    // Build-time HTML for the homepage, published place pages and fixed-content pages lives at
    // <path>/index.html (see docs/product/seo-prerender.md). Vercel's routes format runs every
    // route above this handler first and then checks the filesystem; only a path with no file
    // reaches the application shell below. Keep this handler directly before the catch-all.
    // The catch-all serves the UNTOUCHED shell (app-shell.html, emitted by the prerender plugin),
    // not index.html: index.html is now the prepared homepage, and its canonical/title must not be
    // sent for search, listing or unknown URLs.
    { handle: 'filesystem' },
    { src: '/(.*)', dest: '/app-shell.html' },
  ],
};
