/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS harness loads TypeScript server modules. */
// Regression boundary: without the dashboards' role no chart is served, and no configured
// URL may re-enable a former public route.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { app } = require('./route-harness.cjs');
const { startRealm, VIEWER } = require('./staff-realm.cjs');

test('BFF refuses charts without the viewer role and former entrypoints before upstream access', async () => {
  const calls = [];
  const env = base => ({
    GRIEVANCE_DASHBOARD_API_URL: base,
    FARMER_REGISTRY_DASHBOARD_API_URL: base,
    CROPSOWN_REGISTRY_DASHBOARD_API_URL: base,
    LIVESTOCK_REGISTRY_DASHBOARD_API_URL: base,
    MASTER_DATA_URL: base,
    A2C_DASHBOARD_API_URL: undefined,
  });
  const realm = await startRealm('dashboards-boundary-test', env, (request, response) => {
    // Master Data's public geography (the A2C adapter resolves names against it); not a dashboard service call.
    if (request.url.startsWith('/public/geography/')) {
      response.end(request.url.includes('/units') ? '{"total":0,"units":[]}' : '{"type":"FeatureCollection","features":[]}');
      return;
    }
    calls.push(request.url);
    response.end('[{"grievances":7}]');
  });
  const cookie = `X-Access-Token=${realm.jwt(VIEWER)}`;
  const anonymous = (target, init) => app.fetch(new Request(`http://review${target}`, init));
  const get = target => anonymous(target, { headers: { cookie } });
  try {
    assert.deepEqual((await (await anonymous('/api/config')).json()).dashboards, []);
    for (const target of ['/api/charts?charts=farmerKpis', '/api/charts?charts=cropKpis',
      '/api/charts?charts=livestockKpis', '/api/charts?charts=grvKpis,farmerKpis', '/api/charts/farmerKpis']) {
      assert.equal((await anonymous(target)).status, 403, target);
    }
    for (const target of ['/api/charts?charts=unknownKpis', '/api/charts/unknownKpis', '/api/data',
      '/api/dashboard-data', '/api/dashboard/general', '/api/filter-options']) {
      assert.equal((await get(target)).status, 404, target);
    }
    for (const target of ['/api/data', '/api/data/export']) {
      assert.equal((await anonymous(target, { method: 'POST', headers: { cookie } })).status, 404);
    }
    assert.deepEqual(calls, [], 'refused charts and removed routes must not reach services');

    assert.deepEqual((await (await get('/api/config')).json()).dashboards,
      ['grievance', 'farmer-registry', 'crop-sown-registry', 'livestock-registry']);
    const result = await (await get('/api/charts?charts=grvKpis,farmerKpis&region=ET04')).json();
    assert.equal(result.summary.failed, 0);
    assert.equal(result.data.grvKpis.data[0].grievances, 7);
    assert.deepEqual(calls.sort(), ['/api/v1/charts/farmerKpis?region=ET04', '/api/v1/charts/grvKpis?region=ET04']);
    process.env.A2C_DASHBOARD_API_URL = realm.base;
    assert.equal((await (await get('/api/config')).json()).dashboards[0], 'a2c');
    for (const suffix of ['', '&region=ET04']) {
      const aggregate = await get('/api/charts?charts=a2cKpis,grvKpis' + suffix);
      assert.equal(aggregate.status, 200);
      const payload = await aggregate.json();
      assert.equal(payload.summary.failed, 0);
      assert.equal(payload.summary.successful, 2);
      assert.equal(payload.data.a2cKpis.data[0].grievances, 7);
    }
  } finally { await realm.restore(); }
});
