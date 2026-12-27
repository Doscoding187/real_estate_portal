import express from 'express';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { evaluateMaintenanceGateForRequest } from '../maintenanceGate';
import { probeDevelopmentSupersession } from '../../shared/developmentSupersessionRouting';

const www = 'www.propertylistifysa.co.za';
const api = 'api.propertylistifysa.co.za';

// Caddy sets the upstream Host itself. Never select an origin from forwarded
// headers or let a missing frontend file fall through into the API router.
export function portableShopfront(root: string, sha: string, fetcher: typeof fetch = fetch) {
  const version = JSON.parse(readFileSync(path.join(root, 'version.json'), 'utf8'));
  if (!/^[0-9a-f]{40}$/.test(sha) || version.gitSha !== sha || version.env !== 'production') {
    throw new Error('Shopfront does not match the production API revision.');
  }
  for (const file of [
    'index.html',
    'app-shell.html',
    'south-africa/index.html',
    'advertise/sell/agents/index.html',
  ]) {
    const entry = statSync(path.join(root, file));
    if (!entry.isFile() || !entry.size) throw new Error('Incomplete shopfront artifact.');
  }

  const files = express.static(root, { redirect: false, index: false, cacheControl: false });
  const local = 'http://127.0.0.1:5000';
  const handler: express.RequestHandler = async (req, res, next) => {
    const host = req.headers.host?.toLowerCase();
    if (host === api || host === '127.0.0.1:5000') return next();
    if (host !== www) return res.sendStatus(421);
    res.set({
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
      'Cache-Control': 'no-store',
    });
    if (!['GET', 'HEAD'].includes(req.method)) return res.sendStatus(405);
    if (/^\/api(?:\/|$)/i.test(req.path)) return res.sendStatus(404);
    try {
      const url = new URL('https://' + www + req.originalUrl);
      if (url.hostname !== www) return res.sendStatus(400);
      const gate = await evaluateMaintenanceGateForRequest(
        new Request(url, { method: req.method, headers: { accept: req.get('accept') ?? '' } }),
        { environment: 'production', apiBaseUrl: local, fetcher },
      );
      res.set('X-Maintenance-Gate', gate.state);
      res.set('X-Maintenance-Probe-Status', String(gate.probeStatusCode ?? 'no-response'));
      if (gate.response) {
        gate.response.headers.forEach((value, key) => res.set(key, value));
        return res.status(gate.response.status).end(await gate.response.text());
      }
      const target = await probeDevelopmentSupersession({
        requestUrl: url,
        apiOrigin: local,
        fetchImpl: fetcher,
        signal: AbortSignal.timeout(2000),
      });
      if (target) return res.redirect(307, target);

      const decoded = decodeURIComponent(req.path);
      const asset = decoded.startsWith('/assets/');
      if (asset) res.set('Cache-Control', 'public, max-age=31536000, immutable');
      files(req, res, error => {
        if (error || asset || req.path === '/version.json') {
          res.set('Cache-Control', 'no-store');
          return res.sendStatus(404);
        }
        // Prepared directory documents must also work without a trailing slash.
        const prepared = decoded.replace(/\/$/, '') + '/index.html';
        res.sendFile(prepared, { root, cacheControl: false }, failure => {
          if (!failure || res.headersSent) return;
          if ((failure as NodeJS.ErrnoException).code !== 'ENOENT') return res.sendStatus(404);
          res.sendFile('app-shell.html', { root, cacheControl: false });
        });
      });
    } catch {
      res.sendStatus(503);
    }
  };
  return handler;
}
