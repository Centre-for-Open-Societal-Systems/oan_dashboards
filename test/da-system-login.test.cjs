/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS harness loads TypeScript server modules. */
// Verifies that the DA charts are read with the service account, never the viewer's
// token, and that only viewers with the dashboards' role, on a token signed by the realm,
// may open them.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { generateKeyPairSync } = require('node:crypto');
const { app } = require('./route-harness.cjs');
const { startRealm, part, VIEWER } = require('./staff-realm.cjs');

const otherKey = generateKeyPairSync('rsa', { modulusLength: 2048 });

test('DA charts use the service account and are offered only to the viewer role', async () => {
  const seen = [];
  const realm = await startRealm('dashboards-da-test', base => ({ DA_DASHBOARD_API_URL: base }), (request, response) => {
    seen.push({ url: request.url, auth: request.headers.authorization });
    response.end(JSON.stringify([{ planned: 10, completed: 7 }]));
  });
  const { jwt } = realm;

  try {
    const get = (url, token) => app.fetch(new Request(`http://review${url}`, { headers: { cookie: `X-Access-Token=${token}` } }));
    const offered = async token => (await (await get('/api/config', token)).json()).dashboards.includes('da');

    const allowed = jwt(VIEWER);
    const other = jwt({ sub: 'o', realm_access: { roles: ['other'] } });
    assert.ok(await offered(allowed));
    assert.ok(!(await offered(other)));
    assert.ok(!(await offered(jwt({ resource_access: { other: { roles: ['Dashboard Viewer'] } } }))), 'a role of another client');
    assert.ok(!(await offered(jwt({ realm_access: { roles: ['Dashboard Viewer'] } }))), 'a realm role of the same name');
    assert.ok(!(await offered(jwt(VIEWER, otherKey))), 'signed by another key');
    assert.ok(!(await offered(jwt({ ...VIEWER, iss: 'https://elsewhere' }))), 'another issuer');
    assert.ok(!(await offered(jwt({ ...VIEWER, exp: 1 }))), 'expired');
    const [head, , signature] = other.split('.');
    assert.ok(!(await offered(`${head}.${part({ ...VIEWER, iss: realm.issuer, exp: 9e9 })}.${signature}`)), 'edited claims');

    assert.equal((await get('/api/charts?charts=daKpis', other)).status, 403);
    const res = await get('/api/charts?charts=daKpis,daMonthlyTrend&region=ET04', allowed);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).summary.failed, 0);

    assert.equal(seen.length, 2);
    assert.ok(seen.every(entry => entry.auth === 'Bearer system-token'));
    assert.ok(seen.every(entry => entry.url.startsWith('/api/v1/da-services/charts/visits?')));
    assert.ok(seen.some(entry => entry.url.includes('groupBy=month')));
    assert.ok(seen.every(entry => entry.url.includes('region=ET04') && entry.url.includes('from=')));
    assert.equal(realm.logins.length, 1);
    assert.equal(realm.logins[0].grant_type, 'client_credentials');
    assert.equal(realm.logins[0].client_secret, 'client-secret');
  } finally {
    await realm.restore();
  }
});
