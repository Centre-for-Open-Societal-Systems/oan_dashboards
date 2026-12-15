/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS harness loads TypeScript server modules. */
// Regression boundary: no configured registry URL may re-enable a public registry route.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...args) {
  return originalResolve.call(this, name.startsWith('@/') ? path.join(root, name.slice(2)) : name, parent, ...args);
};
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }, fileName: filename,
}).outputText, filename);

const realFetch = globalThis.fetch;
let calls;
let handler;
function mock() {
  calls = [];
  handler = () => new Response('{}');
  globalThis.fetch = async (input, init) => { const url = String(input); calls.push({ url, init }); return handler(url, init); };
}
function reset() {
  globalThis.fetch = realFetch;
  for (const k of ['DASHBOARD_API_AUTH', 'OIDC_TOKEN_URL', 'DASHBOARD_CLIENT_ID', 'DASHBOARD_CLIENT_SECRET']) delete process.env[k];
  delete globalThis.__serviceTokens;
}
const tokenResponse = (token, expiresIn = 300) => Response.json({ access_token: token, expires_in: expiresIn });
const enableAuth = () => Object.assign(process.env, { DASHBOARD_API_AUTH: 'client-credentials', OIDC_TOKEN_URL: 'http://iam/token', DASHBOARD_CLIENT_ID: 'gw', DASHBOARD_CLIENT_SECRET: 'x' });
const nonToken = () => calls.filter(c => c.url !== 'http://iam/token');

test('token is requested with client_secret_basic and cached until shortly before expiry', async () => {
  mock();
  try {
    const { ClientCredentialsToken } = require('../server/service-token.ts');
    let now = 1_000_000, n = 0;
    handler = () => tokenResponse(`t${++n}`, 300);
    const source = new ClientCredentialsToken('http://iam/token', 'gw', 's e/cret', () => now);
    assert.equal(await source.token(), 't1');
    assert.equal(await source.token(), 't1');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.headers.Authorization, `Basic ${Buffer.from('gw:s%20e%2Fcret').toString('base64')}`);
    assert.equal(String(calls[0].init.body), 'grant_type=client_credentials');
    now += 269_000;
    assert.equal(await source.token(), 't1');
    now += 2_000;
    assert.equal(await source.token(), 't2');
  } finally { reset(); }
});

test('concurrent callers share one token request; failures are not cached and never leak the secret', async () => {
  mock();
  try {
    const { ClientCredentialsToken } = require('../server/service-token.ts');
    handler = async () => { await new Promise(r => setTimeout(r, 10)); return tokenResponse('shared'); };
    const shared = new ClientCredentialsToken('http://iam/token', 'gw', 'x');
    assert.deepEqual(await Promise.all([shared.token(), shared.token(), shared.token()]), ['shared', 'shared', 'shared']);
    assert.equal(calls.length, 1);
    let n = 0;
    handler = () => (n++ === 0 ? Response.json({ error: 'invalid_client' }, { status: 401 }) : tokenResponse(`t${n}`));
    const source = new ClientCredentialsToken('http://iam/token', 'gw', 'topsecret');
    const error = await source.token().catch(e => e);
    assert.match(error.message, /HTTP 401: invalid_client/);
    assert.ok(!error.message.includes('topsecret'));
    assert.equal(await source.token(), 't2');
    source.invalidate();
    assert.equal(await source.token(), 't3');
  } finally { reset(); }
});

test('serviceAuthConfig is off by default and validates its variables', () => {
  const { serviceAuthConfig } = require('../server/service-token.ts');
  assert.equal(serviceAuthConfig({}), undefined);
  assert.equal(serviceAuthConfig({ DASHBOARD_API_AUTH: 'none' }), undefined);
  assert.throws(() => serviceAuthConfig({ DASHBOARD_API_AUTH: 'client-credentials' }), /OIDC_TOKEN_URL, DASHBOARD_CLIENT_ID, DASHBOARD_CLIENT_SECRET/);
  assert.throws(() => serviceAuthConfig({ DASHBOARD_API_AUTH: 'basic' }), /Unknown DASHBOARD_API_AUTH/);
  assert.deepEqual(serviceAuthConfig({ DASHBOARD_API_AUTH: 'client-credentials', OIDC_TOKEN_URL: 'u', DASHBOARD_CLIENT_ID: 'i', DASHBOARD_CLIENT_SECRET: 's' }), { tokenUrl: 'u', clientId: 'i', clientSecret: 's' });
});

test('fetchChart: no Authorization without auth; API key still sent', async () => {
  mock();
  try {
    const { fetchChart } = require('../server/dashboard-services.ts');
    process.env.K_TEST = 'key1';
    const service = { id: 'svc', urlEnv: 'X', apiKeyEnv: 'K_TEST', filters: [], charts: [] };
    assert.equal((await fetchChart(service, 'http://api/charts/a')).status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.headers.Authorization, undefined);
    assert.equal(calls[0].init.headers.apikey, 'key1');
  } finally { delete process.env.K_TEST; reset(); }
});

test('fetchChart sends a Bearer token, retries once on 401 with a fresh token, and does not loop', async () => {
  mock();
  try {
    const { fetchChart } = require('../server/dashboard-services.ts');
    const service = { id: 'svc', urlEnv: 'X', filters: [], charts: [] };
    enableAuth();
    let issued = 0;
    handler = (url, init) => {
      if (url === 'http://iam/token') return tokenResponse(`tok${++issued}`);
      return init.headers.Authorization === 'Bearer tok2' ? Response.json([{ ok: 1 }]) : new Response('no', { status: 401 });
    };
    assert.equal((await fetchChart(service, 'http://api/charts/a')).status, 200);
    assert.equal(issued, 2);
    assert.equal(nonToken().length, 2);
    await fetchChart(service, 'http://api/charts/b');
    assert.equal(issued, 2, 'token reused');
    reset(); mock(); enableAuth();
    handler = url => (url === 'http://iam/token' ? tokenResponse('t') : new Response('no', { status: 401 }));
    assert.equal((await fetchChart(service, 'http://api/charts/a')).status, 401);
    assert.equal(nonToken().length, 2);
  } finally { reset(); }
});

test('maps: GeoJSON from Master Data with admin properties; gaps and outages give an empty collection', async () => {
  mock();
  try {
    process.env.MASTER_DATA_URL = 'http://md';
    const { mapLevelResponse } = require('../server/maps-handler.ts');
    const feat = (pcode, name) => ({ type: 'Feature', properties: { pcode, area_name: name }, geometry: { type: 'Polygon', coordinates: [] } });
    handler = url => {
      if (url.includes('/geography/units')) {
        const level = new URL(url).searchParams.get('level');
        const units = level === 'zone' ? [{ unit_id: 'ET0401', name: 'Z', parent_unit_id: 'ET04' }] : [];
        return Response.json({ total: units.length, units });
      }
      if (url.endsWith('/levels/zone/boundaries.geojson')) return Response.json({ type: 'FeatureCollection', features: [feat('ET0401', 'Z')] });
      if (url.endsWith('/levels/woreda/boundaries.geojson')) return new Response('nf', { status: 404 });
      return new Response('down', { status: 503 });
    };
    const zones = await mapLevelResponse('zones');
    assert.equal(zones.status, 200);
    assert.deepEqual((await zones.json()).features[0].properties, { admin1Pcod: 'ET04', admin2Pcod: 'ET0401', admin2Name: 'Z' });
    const woredas = await mapLevelResponse('woredas');
    assert.equal(woredas.status, 200);
    assert.deepEqual((await woredas.json()).features, []);
    const regions = await mapLevelResponse('regions');
    assert.equal(regions.status, 200);
    assert.deepEqual((await regions.json()).features, []);
    assert.equal(regions.headers.get('Cache-Control'), 'no-store');
    const bad = await mapLevelResponse('kebeles');
    assert.equal(bad.status, 404);
  } finally { delete process.env.MASTER_DATA_URL; delete globalThis.__masterData; reset(); }
});
