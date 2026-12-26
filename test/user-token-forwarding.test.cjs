/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS harness loads TypeScript server modules. */
// Verifies that /api/charts and /api/charts/:chartId read dashboard services with the
// service account and never forward the viewer's IAM token to them.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { app } = require('./route-harness.cjs');
const { startRealm, VIEWER } = require('./staff-realm.cjs');

test('chart routes read with the service account and never forward the viewer bearer token', async () => {
  const seen = [];
  const env = base => ({ GRIEVANCE_DASHBOARD_API_URL: base, GRIEVANCE_DASHBOARD_API_KEY: 'gw-key', A2C_DASHBOARD_API_URL: undefined });
  const realm = await startRealm('dashboards-forwarding-test', env, (request, response) => {
    seen.push({ url: request.url, auth: request.headers.authorization, apikey: request.headers.apikey });
    response.end(JSON.stringify([{ grievances: 7 }]));
  });

  try {
    for (const [target, sub] of [['/api/charts?charts=grvKpis', 'a'], ['/api/charts?charts=grvKpis&region=ET04', 'b'], ['/api/charts/grvKpis', 'a']]) {
      const res = await app.fetch(new Request(`http://review${target}`, {
        headers: { cookie: `X-Access-Token=${realm.jwt({ ...VIEWER, sub })}` },
      }));
      assert.equal(res.status, 200, target);
    }

    assert.equal(seen.length, 3);
    assert.ok(seen.every(entry => entry.url.startsWith('/api/v1/charts/grvKpis')));
    assert.ok(seen.every(entry => entry.auth === 'Bearer system-token'));
    assert.ok(seen.every(entry => entry.apikey === 'gw-key'));
  } finally {
    await realm.restore();
  }
});
