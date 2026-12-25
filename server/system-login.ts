// A service account's bearer token (Keycloak client credentials), for a service the
// dashboards read as a system rather than as the signed-in viewer, and the check of the
// viewer's own roles that decides who may open that service's dashboard.
import { createPublicKey, verify, type JsonWebKey } from 'node:crypto'

export interface SystemLogin {
  /** Environment variables holding the token endpoint, client id and client secret. */
  tokenUrlEnv: string
  clientIdEnv: string
  clientSecretEnv: string
  /** Falls back to the deployment's one shared service account (DASHBOARD_CLIENT_ID and _SECRET). */
  sharedFallback?: boolean
}

const EARLY_REFRESH_MS = 30_000
const KEYS_TTL_MS = 10 * 60_000

type Cached<T> = Promise<{ value: T; until: number }>
const holder = globalThis as typeof globalThis & {
  __systemTokens?: Map<string, Cached<string>>
  __realmKeys?: Map<string, Cached<JsonWebKey[]>>
}
const tokens = (holder.__systemTokens ??= new Map())
const realmKeys = (holder.__realmKeys ??= new Map())

const env = (name: string) => process.env[name]?.trim() || undefined

/**
 * The token endpoint and client a service is read with. Its own client wins when both its id
 * and secret are set; otherwise the shared one, so an id is never paired with another's secret.
 */
function credentials(login: SystemLogin) {
  let clientId = env(login.clientIdEnv)
  let clientSecret = env(login.clientSecretEnv)
  let tokenUrl = env(login.tokenUrlEnv)
  if (login.sharedFallback) {
    tokenUrl ??= env('DASHBOARD_TOKEN_URL')
    if (!clientId || !clientSecret) {
      clientId = env('DASHBOARD_CLIENT_ID')
      clientSecret = env('DASHBOARD_CLIENT_SECRET')
    }
  }
  return tokenUrl && clientId && clientSecret ? { tokenUrl, clientId, clientSecret } : undefined
}

export function systemLoginConfigured(login: SystemLogin): boolean {
  return Boolean(credentials(login))
}

/** The realm that issues the service account's tokens, from its token endpoint. */
function realmOf(login: SystemLogin) {
  return credentials(login)?.tokenUrl.replace(/\/protocol\/openid-connect\/token\/?$/, '')
}

/** A value fetched once and shared until it expires; a failed fetch is not kept. */
async function shared<T>(cache: Map<string, Cached<T>>, key: string, load: () => Cached<T>): Promise<T> {
  const entry = cache.get(key)
  if (entry) {
    const cached = await entry.catch(() => undefined)
    if (cached && cached.until > Date.now()) return cached.value
    // Another caller may have started a fresh load while this one waited.
    if (cache.get(key) !== entry) return shared(cache, key, load)
  }
  const next = load()
  cache.set(key, next)
  next.catch(() => { if (cache.get(key) === next) cache.delete(key) })
  return (await next).value
}

async function getJson(url: string, init?: RequestInit) {
  const response = await fetch(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(5000) })
  if (!response.ok) throw new Error(`${new URL(url).pathname} returned ${response.status}`)
  return response.json()
}

export function systemToken(login: SystemLogin): Promise<string> {
  const account = credentials(login)
  if (!account) return Promise.reject(new Error(`${login.tokenUrlEnv} and its client are not set`))
  return shared(tokens, login.clientIdEnv, async () => {
    const body = await getJson(account.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: account.clientId,
        client_secret: account.clientSecret,
      }),
    }) as { access_token?: string; expires_in?: number }
    if (!body.access_token) throw new Error('System login returned no token')
    return { value: body.access_token, until: Date.now() + (body.expires_in ?? 60) * 1000 - EARLY_REFRESH_MS }
  })
}

interface Claims {
  iss?: string
  exp?: number
  realm_access?: { roles?: string[] }
  resource_access?: Record<string, { roles?: string[] }>
}

/**
 * The claims of a viewer's access token, once its signature, issuer and expiry check out
 * against the realm the service account belongs to (the staff realm). Otherwise null.
 */
async function verifiedClaims(token: string, login: SystemLogin): Promise<Claims | null> {
  const realm = realmOf(login)
  const [head, payload, signature] = token.split('.')
  if (!realm || !head || !payload || !signature) return null
  try {
    const header = JSON.parse(Buffer.from(head, 'base64url').toString('utf8')) as { alg?: string; kid?: string }
    if (header.alg !== 'RS256') return null
    const keys = await shared(realmKeys, realm, async () => ({
      value: ((await getJson(`${realm}/protocol/openid-connect/certs`)) as { keys?: JsonWebKey[] }).keys ?? [],
      until: Date.now() + KEYS_TTL_MS,
    }))
    const key = keys.find(k => k.kid === header.kid)
    if (!key || !verify('RSA-SHA256', Buffer.from(`${head}.${payload}`), createPublicKey({ key, format: 'jwk' }), Buffer.from(signature, 'base64url'))) return null
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Claims
    return claims.iss === realm && typeof claims.exp === 'number' && claims.exp * 1000 > Date.now() ? claims : null
  } catch {
    return null
  }
}

/**
 * Whether the viewer holds one of the allowed roles: "role" for a realm role,
 * "client:role" for a role of that client.
 */
export async function viewerHasRole(token: string, login: SystemLogin, allowed: string[]): Promise<boolean> {
  if (!allowed.length) return false
  const claims = await verifiedClaims(token, login)
  if (!claims) return false
  return allowed.some(entry => {
    const split = entry.lastIndexOf(':')
    const roles = split < 0 ? claims.realm_access?.roles : claims.resource_access?.[entry.slice(0, split)]?.roles
    return roles?.includes(split < 0 ? entry : entry.slice(split + 1)) ?? false
  })
}
