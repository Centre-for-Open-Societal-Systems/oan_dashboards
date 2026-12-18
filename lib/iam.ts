import type { DashboardType } from "@/components/global-filters-sidebar"

// The IAM session cookies. IAM sets them on the shared parent domain.
const SESSION_COOKIES = ["X-Access-Token", "X-ID-Token", "X-Session-Id", "X-CSRF-Token"]
const PROFILE_TTL_MS = 30_000
const MAX_CACHED = 500

// Each dashboard is offered to a user who holds any role on that service's
// Keycloak client. The roles themselves are granted in IAM, not here.
const DASHBOARD_CLIENT_ENV: Record<DashboardType, string> = {
  a2c: "A2C_IAM_CLIENT_ID",
  grievance: "GRIEVANCE_IAM_CLIENT_ID",
}

export interface IamProfile {
  sub?: string
  client_roles?: Record<string, string[]>
}

export type IamSession =
  | { status: "ok"; profile: IamProfile }
  | { status: "signed-out" }
  | { status: "unavailable" }

export function iamConfig() {
  const required = (name: string) => {
    const value = process.env[name]
    if (!value) throw new Error(`${name} is required`)
    return value
  }
  return {
    iamUrl: required("IAM_URL").replace(/\/$/, ""),
    providerId: required("IAM_PROVIDER_ID"),
    publicUrl: required("DASHBOARD_PUBLIC_URL").replace(/\/$/, ""),
    keycloakOrigin: process.env.IAM_KEYCLOAK_ORIGIN || "",
  }
}

function sessionCookies(cookieHeader: string | null) {
  const cookies = new Map<string, string>()
  for (const part of (cookieHeader ?? "").split(";")) {
    const separator = part.indexOf("=")
    const name = part.slice(0, separator).trim()
    if (separator > 0 && SESSION_COOKIES.includes(name)) cookies.set(name, part.slice(separator + 1).trim())
  }
  return cookies
}

/** Only the IAM cookies, as a Cookie header, so nothing else is forwarded. */
export function iamCookieHeader(cookieHeader: string | null) {
  return [...sessionCookies(cookieHeader)].map(([name, value]) => `${name}=${value}`).join("; ")
}

export function csrfToken(cookieHeader: string | null) {
  return sessionCookies(cookieHeader).get("X-CSRF-Token")
}

const globalCache = globalThis as typeof globalThis & { __iamProfiles?: Map<string, { profile: IamProfile; until: number }> }
const profiles = (globalCache.__iamProfiles ??= new Map())

/** Validates the IAM session through get_user_profile, caching it briefly. */
export async function getSession(cookieHeader: string | null): Promise<IamSession> {
  const cookies = sessionCookies(cookieHeader)
  const access = cookies.get("X-Access-Token")
  if (!access) return { status: "signed-out" }

  const cached = profiles.get(access)
  if (cached && cached.until > Date.now()) return { status: "ok", profile: cached.profile }

  try {
    const response = await fetch(`${iamConfig().iamUrl}/auth/get_user_profile`, {
      headers: { Authorization: `Bearer ${access}`, Cookie: iamCookieHeader(cookieHeader), Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    })
    if (response.status === 401 || response.status === 403) return { status: "signed-out" }
    if (!response.ok) return { status: "unavailable" }
    const profile = (await response.json()) as IamProfile
    if (profiles.size >= MAX_CACHED) profiles.clear()
    profiles.set(access, { profile, until: Date.now() + PROFILE_TTL_MS })
    return { status: "ok", profile }
  } catch {
    return { status: "unavailable" }
  }
}

/** The dashboards this user's IAM roles reach. A convenience for the UI, not the access control. */
export function dashboardsFor(profile: IamProfile): DashboardType[] {
  return (Object.keys(DASHBOARD_CLIENT_ENV) as DashboardType[]).filter(dashboard => {
    const clientId = process.env[DASHBOARD_CLIENT_ENV[dashboard]]
    return Boolean(clientId && profile.client_roles?.[clientId]?.length)
  })
}
