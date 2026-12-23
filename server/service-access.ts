// Whether a viewer may open a service's dashboard, asked of the service itself with the
// viewer's own IAM token. The service answers from its own roles (200, or 401/403), so
// the dashboards hold no role names or client ids. Answers are kept briefly per viewer
// and service; a service that cannot be reached is not remembered.
//
// A service read with a service account (when one is configured) cannot answer for the
// viewer, so the viewer's token must carry one of the roles its deployment lists. The token's signature is
// checked against the staff realm's keys before its roles are trusted.
import { createHash } from 'node:crypto'
import { accessProbeUrl, serviceKeyHeaders, usesSystemLogin, type DashboardService } from './dashboard-services'
import { viewerHasRole } from './system-login'

export type Access = 'allowed' | 'denied' | 'unavailable'

const TTL_MS = 60_000
const MAX_CACHED = 1000
const holder = globalThis as typeof globalThis & { __serviceAccess?: Map<string, { access: Access; until: number }> }
const answers = (holder.__serviceAccess ??= new Map())

export async function serviceAccess(service: DashboardService, token: string): Promise<Access> {
  if (usesSystemLogin(service) && service.viewerRolesEnv) {
    // The service's own list wins; DASHBOARD_VIEWER_ROLES is the shared fallback.
    const raw = process.env[service.viewerRolesEnv]?.trim() || process.env.DASHBOARD_VIEWER_ROLES || ''
    const allowed = raw.split(',').map(role => role.trim()).filter(Boolean)
    return (await viewerHasRole(token, service.systemLogin, allowed)) ? 'allowed' : 'denied'
  }
  const key = `${service.id}:${createHash('sha256').update(token).digest('hex')}`
  const cached = answers.get(key)
  if (cached && cached.until > Date.now()) return cached.access

  const url = accessProbeUrl(service)
  if (!url) return 'unavailable'
  try {
    const response = await fetch(url, {
      headers: { ...serviceKeyHeaders(service), Authorization: `Bearer ${token}`, Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
    const access: Access = response.ok ? 'allowed' : response.status === 401 || response.status === 403 ? 'denied' : 'unavailable'
    if (access !== 'unavailable') {
      if (answers.size >= MAX_CACHED) answers.clear()
      answers.set(key, { access, until: Date.now() + TTL_MS })
    }
    return access
  } catch {
    return 'unavailable'
  }
}
