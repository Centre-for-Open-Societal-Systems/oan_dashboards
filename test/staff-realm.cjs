/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS harness. */
// A local staff realm (certs and client-credentials token) in front of fake dashboard
// services, with the env of the dashboards' one viewer role and one service account.
const { createServer } = require('node:http');
const { generateKeyPairSync, sign } = require('node:crypto');

const PATH = '/realms/staff';
const ROLE = 'oan-dashboards:Dashboard Viewer';
const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const realmKey = generateKeyPairSync('rsa', { modulusLength: 2048 });

/**
 * Starts the realm; `service` answers every other request. `clientId` keeps one test's
 * cached service token from another. `restore` puts the environment back.
 */
async function startRealm(clientId, env, service) {
  const logins = [];
  let base = '';
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json');
    if (request.url === `${PATH}/protocol/openid-connect/certs`) {
      response.end(JSON.stringify({ keys: [{ ...realmKey.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }));
      return;
    }
    if (request.url === `${PATH}/protocol/openid-connect/token`) {
      let body = '';
      request.on('data', chunk => { body += chunk; });
      request.on('end', () => {
        logins.push(Object.fromEntries(new URLSearchParams(body)));
        response.end(JSON.stringify({ access_token: 'system-token', expires_in: 300 }));
      });
      return;
    }
    service(request, response);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  const values = {
    DASHBOARD_TOKEN_URL: `${base}${PATH}/protocol/openid-connect/token`,
    DASHBOARD_CLIENT_ID: clientId,
    DASHBOARD_CLIENT_SECRET: 'client-secret',
    DASHBOARD_VIEWER_ROLES: ROLE,
    ...env(base),
  };
  const previous = Object.fromEntries(Object.keys(values).map(name => [name, process.env[name]]));
  const set = (name, value) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  for (const [name, value] of Object.entries(values)) set(name, value);

  const jwt = (claims, key = realmKey) => {
    const body = `${part({ alg: 'RS256', kid: 'k1' })}.${part({ iss: base + PATH, exp: Math.floor(Date.now() / 1000) + 300, ...claims })}`;
    return `${body}.${sign('RSA-SHA256', Buffer.from(body), key.privateKey).toString('base64url')}`;
  };
  const restore = async () => {
    for (const [name, value] of Object.entries(previous)) set(name, value);
    await new Promise(resolve => server.close(resolve));
  };
  return { base, issuer: base + PATH, logins, jwt, restore };
}

/** Claims of a viewer holding the dashboards' role. */
const VIEWER = { sub: 'v', resource_access: { 'oan-dashboards': { roles: ['Dashboard Viewer'] } } };

module.exports = { startRealm, part, VIEWER };
