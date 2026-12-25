/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS harness loads TypeScript server modules. */
// Serves a Request through the Next.js route handlers in app/api, so the tests need no
// running server. A path with no route.ts answers 404, a missing method 405, as in Next.js.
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

function findRoute(dir, segments, params) {
  if (!segments.length) {
    const file = path.join(dir, 'route.ts');
    return fs.existsSync(file) ? { file, params } : null;
  }
  const [head, ...rest] = segments;
  const folders = fs.readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
  if (folders.includes(head)) {
    const found = findRoute(path.join(dir, head), rest, params);
    if (found) return found;
  }
  for (const folder of folders) {
    const dynamic = /^\[(\w+)\]$/.exec(folder);
    if (!dynamic) continue;
    const found = findRoute(path.join(dir, folder), rest, { ...params, [dynamic[1]]: decodeURIComponent(head) });
    if (found) return found;
  }
  return null;
}

async function appFetch(request) {
  const segments = new URL(request.url).pathname.split('/').filter(Boolean);
  const route = findRoute(path.join(root, 'app'), segments, {});
  if (!route) return new Response(null, { status: 404 });
  const handler = require(route.file)[request.method];
  if (!handler) return new Response(null, { status: 405 });
  return handler(request, { params: Promise.resolve(route.params) });
}

module.exports = { app: { fetch: appFetch } };
