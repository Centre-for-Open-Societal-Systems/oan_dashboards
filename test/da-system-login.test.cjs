/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS harness loads TypeScript server modules. */
// Verifies that the DA charts are read with the service account, never the viewer's
// token, and that only viewers with a listed role, on a token signed by the realm, may open them.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createServer } = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { generateKeyPairSync, sign } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...args) {
  return originalResolve.call(this, name.startsWith('@/') ? path.join(root, name.slice(2)) : name, parent, ...args);
};
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  fileName: filename,
}).outputText, filename);

const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const realmKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const REALM = '/realms/staff';
let base = '';
const jwt = (claims, key = realmKey) => {
  const body = `${part({ alg: 'RS256', kid: 'k1' })}.${part({ iss: base + REALM, exp: Math.floor(Date.now() / 1000) + 300, ...claims })}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), key.privateKey).toString('base64url')}`;
};
const viewer = roles => jwt({ sub: 'v', realm_access: { roles } });

const ENV = {
  DA_DASHBOARD_API_URL: '',
  DA_DASHBOARD_TOKEN_URL: '',
  DA_DASHBOARD_CLIENT_ID: 'oan-dashboards',
  DA_DASHBOARD_CLIENT_SECRET: 'client-secret',
  DA_DASHBOARD_VIEWER_ROLES: 'da-viewer, dashboards:da',
};

test('DA charts use the service account and are offered only to listed viewer roles', async () => {
  const seen = [];
  let logins = 0;
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json');
    if (request.url === `${REALM}/protocol/openid-connect/certs`) {
      response.end(JSON.stringify({ keys: [{ ...realmKey.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }));
      return;
    }
    if (request.url === `${REALM}/protocol/openid-connect/token`) {
      logins += 1;
      let body = '';
      request.on('data', chunk => { body += chunk; });
      request.on('end', () => {
        const form = new URLSearchParams(body);
        assert.equal(form.get('grant_type'), 'client_credentials');
        assert.equal(form.get('client_secret'), 'client-secret');
        response.end(JSON.stringify({ access_token: 'system-token', expires_in: 300 }));
      });
      return;
    }
    seen.push({ url: request.url, auth: request.headers.authorization });
    response.end(JSON.stringify([{ planned: 10, completed: 7 }]));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const previous = Object.fromEntries(Object.keys(ENV).map(name => [name, process.env[name]]));
  Object.assign(process.env, ENV, { DA_DASHBOARD_API_URL: base, DA_DASHBOARD_TOKEN_URL: `${base}${REALM}/protocol/openid-connect/token` });

  try {
    const { createElysiaApp } = require('../server/elysia-app.ts');
    const app = createElysiaApp('/api');
    const get = (url, token) => app.fetch(new Request(`http://review${url}`, { headers: { cookie: `X-Access-Token=${token}` } }));

    const allowed = viewer(['da-viewer']);
    assert.ok((await (await get('/api/config', allowed)).json()).dashboards.includes('da'));
    assert.ok(!(await (await get('/api/config', viewer(['other']))).json()).dashboards.includes('da'));
    const offered = async token => (await (await get('/api/config', token)).json()).dashboards.includes('da');
    assert.ok(await offered(jwt({ resource_access: { dashboards: { roles: ['da'] } } })), 'client:role entry');
    assert.ok(!(await offered(jwt({ resource_access: { other: { roles: ['da-viewer'] } } }))), 'a role of another client');
    assert.ok(!(await offered(jwt({ realm_access: { roles: ['da-viewer'] } }, otherKey))), 'signed by another key');
    assert.ok(!(await offered(jwt({ realm_access: { roles: ['da-viewer'] }, iss: 'https://elsewhere' }))), 'another issuer');
    assert.ok(!(await offered(jwt({ realm_access: { roles: ['da-viewer'] }, exp: 1 }))), 'expired');
    const [head, , signature] = viewer(['other']).split('.');
    assert.ok(!(await offered(`${head}.${part({ iss: base + REALM, exp: 9e9, realm_access: { roles: ['da-viewer'] } })}.${signature}`)), 'edited claims');

    assert.equal((await get('/api/charts?charts=daKpis', viewer(['other']))).status, 403);
    const res = await get('/api/charts?charts=daKpis,daMonthlyTrend&region=ET04', allowed);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).summary.failed, 0);

    assert.equal(seen.length, 2);
    assert.ok(seen.every(entry => entry.auth === 'Bearer system-token'));
    assert.ok(seen.every(entry => entry.url.startsWith('/api/v1/da-services/charts/visits?')));
    assert.ok(seen.some(entry => entry.url.includes('groupBy=month')));
    assert.ok(seen.every(entry => entry.url.includes('region=ET04') && entry.url.includes('from=')));
    assert.equal(logins, 1);
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await new Promise(resolve => server.close(resolve));
  }
});
