import { COUNTRY_DISCOVERY_PATH } from './shared/countryDiscovery';
import { injectSeoHead } from './server/_core/seoHead';
import { prerenderPagesPlugin } from './server/_core/prerenderPlugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import {
  probeDevelopmentSupersession,
  publicApiOrigin,
} from './shared/developmentSupersessionRouting';

function developmentSupersessionDevMiddleware(): Plugin {
  return {
    name: 'property-listify-development-supersession',
    configureServer(server) {
      server.middlewares.use(async (request, response, nextMiddleware) => {
        if (
          (request.method !== 'GET' && request.method !== 'HEAD') ||
          !request.url?.startsWith('/development/')
        ) {
          return nextMiddleware();
        }

        const requestUrl = new URL(request.url, 'http://localhost:3009');
        const target = await probeDevelopmentSupersession({
          requestUrl,
          apiOrigin: publicApiOrigin({
            ...process.env,
            VITE_API_URL: process.env.VITE_API_URL || 'http://localhost:5000',
          }),
          signal: AbortSignal.timeout(2_000),
        });
        if (!target) return nextMiddleware();

        response.statusCode = 307;
        response.setHeader('Location', target);
        response.setHeader('Cache-Control', 'no-store');
        response.end();
      });
    },
  };
}

const AGENCY_PREVIEW_ASSET_CONTENT_TYPES: Record<string, string> = {
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

/**
 * Serves isolated Agency Discovery design-review imagery from outside
 * `public/` in local development only. These temporary assets are therefore
 * never copied into a production build.
 */
function agencyPreviewAssetsDevOnly(): Plugin {
  const assetRoot = path.resolve(
    import.meta.dirname,
    'client',
    'preview-assets',
    'agency-discovery',
  );
  return {
    name: 'property-listify-agency-preview-assets-dev-only',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/preview/agency-discovery', (request, response, nextMiddleware) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') return nextMiddleware();
        const relative = decodeURIComponent((request.url || '/').split('?')[0]).replace(/^\/+/, '');
        const filePath = path.resolve(assetRoot, relative);
        if (!filePath.startsWith(`${assetRoot}${path.sep}`)) {
          response.statusCode = 400;
          response.end('Bad request');
          return;
        }
        const contentType =
          AGENCY_PREVIEW_ASSET_CONTENT_TYPES[path.extname(filePath).toLowerCase()];
        if (!contentType) return nextMiddleware();
        try {
          if (!fs.statSync(filePath).isFile()) return nextMiddleware();
        } catch {
          return nextMiddleware();
        }
        response.statusCode = 200;
        response.setHeader('Content-Type', contentType);
        response.setHeader('Cache-Control', 'no-cache');
        if (request.method === 'HEAD') {
          response.end();
          return;
        }
        fs.createReadStream(filePath)
          .on('error', () => {
            response.statusCode = 500;
            response.end();
          })
          .pipe(response);
      });
    },
  };
}

/** The national entry receives a static document; Place routes are resolved by canonical IDs. */
export function canonicalDiscoveryHtml(): Plugin {
  return {
    name: 'canonical-place-discovery-html',
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        const requestUrl = context.originalUrl || context.path;
        const pathname = new URL(requestUrl, 'http://localhost').pathname.replace(/\/$/, '') || '/';
        return pathname === COUNTRY_DISCOVERY_PATH ? injectSeoHead(html, requestUrl) : html;
      },
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const template = bundle['index.html'];
        if (!template || template.type !== 'asset')
          throw new Error('Guide HTML requires the built application shell');
        this.emitFile({
          type: 'asset',
          fileName: `${COUNTRY_DISCOVERY_PATH.slice(1)}/index.html`,
          source: injectSeoHead(String(template.source), COUNTRY_DISCOVERY_PATH),
        });
      },
    },
  };
}

const plugins = [
  canonicalDiscoveryHtml(),
  prerenderPagesPlugin(),
  developmentSupersessionDevMiddleware(),
  agencyPreviewAssetsDevOnly(),
  react(),
  tailwindcss(),
];
// Dev-server proxy target only (not used by production builds). The parity
// preview sets DEV_API_PROXY_TARGET to its own API port.
const devApiProxyTarget = process.env.DEV_API_PROXY_TARGET || 'http://localhost:5000';
const buildGitSha =
  process.env.BUILD_SHA ||
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.GITHUB_SHA ||
  process.env.COMMIT_SHA ||
  'local-dev';
const buildTime = new Date().toISOString();

export function hostedFrontendBuild(metadata = { gitSha: buildGitSha, buildTime }): Plugin {
  return {
    name: 'property-listify-hosted-frontend-contract',
    buildStart() {
      const deployEnv = process.env.VITE_DEPLOY_ENV || 'development';
      const vercelEnv = process.env.VERCEL_ENV;
      if (vercelEnv === 'production' && deployEnv !== 'production') {
        throw new Error('Vercel production requires VITE_DEPLOY_ENV=production.');
      }
      if (vercelEnv === 'preview' && !['staging', 'preview'].includes(deployEnv)) {
        throw new Error('Vercel preview requires explicit VITE_DEPLOY_ENV=staging or preview.');
      }
      if (
        vercelEnv === 'preview' &&
        deployEnv === 'preview' &&
        process.env.VITE_API_URL !== 'https://api-staging.propertylistifysa.co.za'
      ) {
        throw new Error('Unauthenticated previews may call only the staging API origin.');
      }
      if (deployEnv !== 'production' && deployEnv !== 'staging') return;
      if (process.env.VITE_USE_MOCK_EMAILS === 'true') {
        throw new Error('Hosted frontend must not enable mock email.');
      }
      const app =
        deployEnv === 'production'
          ? 'https://www.propertylistifysa.co.za'
          : 'https://staging.propertylistifysa.co.za';
      const api =
        deployEnv === 'production'
          ? 'https://api.propertylistifysa.co.za'
          : 'https://api-staging.propertylistifysa.co.za';
      if (process.env.VITE_APP_URL !== app || process.env.VITE_API_URL !== api) {
        throw new Error(
          `${deployEnv} frontend requires exact HTTPS VITE_APP_URL and VITE_API_URL.`,
        );
      }
      if (process.env.VITE_API_BASE_URL && process.env.VITE_API_BASE_URL !== api) {
        throw new Error('VITE_API_BASE_URL must equal VITE_API_URL.');
      }
      if (!/^[a-f\d]{40}$/i.test(metadata.gitSha)) {
        throw new Error('Hosted frontend requires a full 40-character build SHA.');
      }
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source:
          JSON.stringify({
            ...metadata,
            env: process.env.VITE_DEPLOY_ENV || 'development',
          }) + '\n',
      });
      if (process.env.VITE_DEPLOY_ENV !== 'production') {
        this.emitFile({
          type: 'asset',
          fileName: 'robots-staging.txt',
          source: 'User-agent: *\nDisallow: /\n',
        });
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap-staging.xml',
          source:
            '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>\n',
        });
      }
    },
  };
}

plugins.push(hostedFrontendBuild());

export default defineConfig({
  plugins,
  // Worktrees may share node_modules; generated dependency bundles must not.
  cacheDir: path.resolve(import.meta.dirname, '.cache/vite'),
  define: {
    __BUILD_GIT_SHA__: JSON.stringify(buildGitSha),
    __BUILD_TIME__: JSON.stringify(buildTime),
    __VERCEL_ENV__: JSON.stringify(process.env.VERCEL_ENV || 'local'),
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'client', 'src'),
      '@shared': path.resolve(import.meta.dirname, 'shared'),
      '@assets': path.resolve(import.meta.dirname, 'attached_assets'),
    },
  },
  envDir: path.resolve(import.meta.dirname),
  root: path.resolve(import.meta.dirname, 'client'),
  publicDir: path.resolve(import.meta.dirname, 'client', 'public'),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
    minify: 'terser',
    terserOptions: {
      keep_fnames: true,
      mangle: {
        keep_fnames: true,
      },
    },
    // Simplified chunking to avoid circular dependency issues (TDZ errors)
    // Aggressive splitting was causing 'Cannot access before initialization' errors
    rollupOptions: {
      output: {
        manualChunks: id => {
          if (id.includes('node_modules')) {
            // Single vendor chunk for all dependencies
            // Vite will handle internal code-splitting for app code
            return 'vendor';
          }
        },
      },
    },
  },
  server: {
    host: true,
    port: 3009,
    allowedHosts: ['localhost', '127.0.0.1'],
    fs: {
      strict: true,
      deny: ['**/.*'],
    },
    proxy: {
      '/api/trpc': {
        target: devApiProxyTarget,
        changeOrigin: true,
        secure: false,
      },
      '/api': {
        target: devApiProxyTarget,
        changeOrigin: true,
        secure: false,
      },
    },
  },
});
