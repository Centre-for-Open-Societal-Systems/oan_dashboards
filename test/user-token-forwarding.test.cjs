/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS harness loads TypeScript server modules. */
// Verifies that /api/charts and /api/charts/:chartId forward the viewer's IAM
// bearer token to upstream dashboard services without a shared cross-user cache.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createServer } = require('node:http');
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
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  fileName: filename,
}).outputText, filename);

test('chart routes forward the viewer bearer token and do not share a cross-user row cache', async () => {
  const seen = [];
  const server = createServer((request, response) => {
    seen.push({ url: request.url, auth: request.headers.authorization, apikey: request.headers.apikey });
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify([{ tokenSeen: request.headers.authorization }]));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const prevUrl = process.env.GRIEVANCE_DASHBOARD_API_URL;
  const prevKey = process.env.GRIEVANCE_DASHBOARD_API_KEY;
  const prevA2c = process.env.A2C_DASHBOARD_API_URL;
  process.env.GRIEVANCE_DASHBOARD_API_URL = base;
  process.env.GRIEVANCE_DASHBOARD_API_KEY = 'gw-key';
  delete process.env.A2C_DASHBOARD_API_URL;

  try {
    const { createElysiaApp } = require('../server/elysia-app.ts');
    const app = createElysiaApp('/api');

    const resA = await app.fetch(new Request('http://review/api/charts?charts=grvKpis', {
      headers: { cookie: 'X-Access-Token=user-token-a' },
    }));
    assert.equal(resA.status, 200);
    const bodyA = await resA.json();
    assert.equal(bodyA.summary.failed, 0);
    assert.equal(bodyA.data.grvKpis.data[0].tokenSeen, 'Bearer user-token-a');

    const resB = await app.fetch(new Request('http://review/api/charts?charts=grvKpis&region=ET04', {
      headers: { cookie: 'X-Access-Token=user-token-b' },
    }));
    assert.equal(resB.status, 200);
    const bodyB = await resB.json();
    assert.equal(bodyB.summary.failed, 0);
    assert.equal(bodyB.data.grvKpis.data[0].tokenSeen, 'Bearer user-token-b');

    const resSingle = await app.fetch(new Request('http://review/api/charts/grvKpis', {
      headers: { cookie: 'X-Access-Token=user-token-a' },
    }));
    assert.equal(resSingle.status, 200);
    const bodySingle = await resSingle.json();
    assert.equal(bodySingle.data[0].tokenSeen, 'Bearer user-token-a');

    const chartCalls = seen.filter(entry => entry.url.startsWith('/api/v1/charts/grvKpis'));
    assert.equal(chartCalls.length, 3);
    assert.deepEqual(
      chartCalls.map(entry => entry.auth),
      ['Bearer user-token-a', 'Bearer user-token-b', 'Bearer user-token-a'],
    );
    assert.ok(chartCalls.every(entry => entry.apikey === 'gw-key'));
  } finally {
    if (prevUrl === undefined) delete process.env.GRIEVANCE_DASHBOARD_API_URL;
    else process.env.GRIEVANCE_DASHBOARD_API_URL = prevUrl;
    if (prevKey === undefined) delete process.env.GRIEVANCE_DASHBOARD_API_KEY;
    else process.env.GRIEVANCE_DASHBOARD_API_KEY = prevKey;
    if (prevA2c === undefined) delete process.env.A2C_DASHBOARD_API_URL;
    else process.env.A2C_DASHBOARD_API_URL = prevA2c;
    await new Promise(resolve => server.close(resolve));
  }
});
