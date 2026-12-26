// The dashboards' one service account (Keycloak client credentials), which every service is
// read with, and the check of the viewer's own role that decides who may see them.
import { createPublicKey, verify, type JsonWebKey } from 'node:crypto'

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

/** The token endpoint and client every service is read with. */
function credentials() {
  const tokenUrl = env('DASHBOARD_TOKEN_URL')
  const clientId = env('DASHBOARD_CLIENT_ID')
  const clientSecret = env('DASHBOARD_CLIENT_SECRET')
  return tokenUrl && clientId && clientSecret ? { tokenUrl, clientId, clientSecret } : undefined
}

export function systemLoginConfigured(): boolean {
  return Boolean(credentials())
}

/** The realm that issues the service account's tokens, from its token endpoint. */
function realmOf() {
  return credentials()?.tokenUrl.replace(/\/protocol\/openid-connect\/token\/?$/, '')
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

export function systemToken(): Promise<string> {
  const account = credentials()
  if (!account) return Promise.reject(new Error('DASHBOARD_TOKEN_URL, _CLIENT_ID and _CLIENT_SECRET are not set'))
  return shared(tokens, account.clientId, async () => {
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
async function verifiedClaims(token: string): Promise<Claims | null> {
  const realm = realmOf()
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
export async function viewerHasRole(token: string, allowed: string[]): Promise<boolean> {
  if (!allowed.length) return false
  const claims = await verifiedClaims(token)
  if (!claims) return false
  return allowed.some(entry => {
    const split = entry.lastIndexOf(':')
    const roles = split < 0 ? claims.realm_access?.roles : claims.resource_access?.[entry.slice(0, split)]?.roles
    return roles?.includes(split < 0 ? entry : entry.slice(split + 1)) ?? false
  })
}
