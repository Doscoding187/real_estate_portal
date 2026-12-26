// Run with node --import tsx. Uses a real built shopfront, Caddy on loopback,
// and synthetic upstream responses. Never starts the application or a database.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, readdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request, createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import express from 'express';
import { portableShopfront } from '../../server/_core/portableShopfront';

const root = resolve(process.argv[2] || 'dist/public');
const sha = process.argv[3];
assert.ok(sha, 'Pass the expected full commit after the web directory');
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const apex = 'propertylistifysa.co.za';
const www = 'www.propertylistifysa.co.za';
const api = 'api.propertylistifysa.co.za';
const app = express();
const upstream = createServer(app);
async function bind(server: ReturnType<typeof createServer>) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return addr.port;
}
const port = await bind(upstream);
const spare = createServer();
const publicPort = await bind(spare);
spare.close();
const dir = mkdtempSync(join(tmpdir(), 'listify-web-'));
const env = { HOME: dir, PATH: process.env.PATH, GOMAXPROCS: '1' };
const caddy = process.env.CADDY_BIN || 'caddy';
const config = join(dir, 'Caddyfile');
let proxy: ReturnType<typeof spawn> | undefined;
let ready = true;
const probes: typeof fetch = async input => {
  const url = new URL(String(input));
  assert.equal(url.origin, 'http://127.0.0.1:5000');
  if (url.pathname === '/api/readiness') {
    return Response.json({ kind: 'readiness', ok: ready }, { status: ready ? 200 : 503 });
  }
  return new Response(null, {
    status: 307,
    headers: {
      location: url.pathname === '/development/old' ? '/development/new' : '//other.test',
    },
  });
};
function get(host: string, path: string, options = { method: 'GET', source: '127.0.0.1' }) {
  return new Promise<{ status: number; body: string; headers: import('http').IncomingHttpHeaders }>(
    (accept, reject) => {
      const req = request(
        {
          hostname: '127.0.0.1',
          port: publicPort,
          path,
          localAddress: options.source,
          method: options.method,
          agent: false,
          timeout: 8000,
          headers: {
            host,
            accept: 'text/html',
            'X-Forwarded-For': '127.0.0.1',
            'X-Forwarded-Host': host === www ? api : www,
          },
        },
        res => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', chunk => {
            body += chunk;
          });
          res.on('end', () => accept({ status: res.statusCode!, body, headers: res.headers }));
        },
      );
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.end();
    },
  );
}

try {
  assert.throws(() => portableShopfront(root, 'invalid', probes));
  app.use(portableShopfront(root, sha, probes));
  app.use((req, res) => res.send('synthetic:' + req.path));
  // Adapt the actual rules. Change only listener/upstream ports and disable ACME.
  const original = readFileSync(join(import.meta.dirname, 'Caddyfile'), 'utf8');
  execFileSync(
    caddy,
    ['adapt', '--adapter', 'caddyfile', '--config', join(import.meta.dirname, 'Caddyfile')],
    { env },
  );
  const local = original
    .replace(
      /^(?:(?:www|api)\.)?propertylistifysa\.co\.za \{/gm,
      host => 'http://' + host.replace(' {', ':' + publicPort + ' {\n\tbind 127.0.0.1'),
    )
    .replaceAll('127.0.0.1:5000', '127.0.0.1:' + port);
  writeFileSync(config, '{\n admin off\n auto_https off\n}\n' + local);
  proxy = spawn(caddy, ['run', '--config', config], {
    env,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    assert.equal(proxy.exitCode, null);
    try {
      await get(www, '/');
      break;
    } catch {
      await wait(50);
    }
  }
  for (const [host, path] of [
    [apex, '/'],
    [www, '/agent/leads'],
    [www, '/sitemap.xml'],
    [api, '/api/trpc'],
  ]) {
    assert.equal((await get(host, path, { source: '127.0.0.2', method: 'GET' })).status, 403);
  }
  const apexRedirect = await get(apex, '/agent/leads?via=bookmark');
  assert.equal(apexRedirect.status, 307);
  assert.equal(apexRedirect.headers.location, 'https://' + www + '/agent/leads?via=bookmark');
  assert.equal((await get(api, '/api/health')).body, 'synthetic:/api/health');
  assert.equal((await get(www, '/api/health')).status, 404);
  assert.equal((await get(www, '/', { source: '127.0.0.1', method: 'POST' })).status, 405);
  for (const path of ['/robots.txt', '/sitemap.xml', '/sitemap-guides.xml']) {
    const metadata = await get(www, path);
    assert.equal(metadata.body, 'synthetic:' + path);
    assert.equal(metadata.headers['x-frame-options'], 'DENY');
  }
  for (const [path, file] of [
    ['/', 'index.html'],
    ['/south-africa', 'south-africa/index.html'],
    ['/south-africa/', 'south-africa/index.html'],
    ['/advertise/sell/agents', 'advertise/sell/agents/index.html'],
    ['/agent/leads', 'app-shell.html'],
    ['/version.json', 'version.json'],
  ]) {
    const page = await get(www, path);
    assert.equal(page.status, 200, path);
    assert.ok(page.body === read(file), 'wrong file for ' + path);
    assert.equal(page.headers['x-frame-options'], 'DENY');
    assert.equal(page.headers['x-maintenance-gate'], 'up');
  }
  const asset = readdirSync(join(root, 'assets')).find(f => f.endsWith('.js'));
  assert.ok(asset);
  assert.ok((await get(www, '/assets/' + asset)).body === read('assets/' + asset));
  assert.equal((await get(www, '/assets/missing.js')).status, 404);
  const redirect = await get(www, '/development/old');
  assert.equal(redirect.status, 307);
  assert.equal(redirect.headers.location, '/development/new');
  assert.equal((await get(www, '/development/outside')).status, 200);
  ready = false;
  await wait(3100);
  const down = await get(www, '/agent/leads');
  assert.equal(down.status, 503);
  assert.equal(down.headers['retry-after'], '120');
  assert.equal(down.headers['x-maintenance-gate'], 'down');
  const head = await get(www, '/', { source: '127.0.0.1', method: 'HEAD' });
  assert.equal(head.status, 503);
  assert.equal(head.body, '');
  upstream.close();
  upstream.closeAllConnections();
  assert.equal((await get(www, '/')).status, 503);
  console.log(
    'Paired shopfront, origin separation, admission, redirects and maintenance passed',
    sha,
  );
} finally {
  upstream.close();
  upstream.closeAllConnections();
  if (proxy?.pid && proxy.exitCode === null) {
    proxy.kill('SIGTERM');
    await once(proxy, 'exit');
  }
  rmSync(dir, { recursive: true, force: true });
}
