import { NextResponse } from "next/server"
import { csrfToken, iamConfig, iamCookieHeader } from "@/lib/iam"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const { iamUrl, publicUrl, keycloakOrigin } = iamConfig()
  const cookies = request.headers.get("cookie")
  const csrf = csrfToken(cookies)
  let redirectTo = `${publicUrl}/`
  const setCookies: string[] = []
  try {
    const cookieHeader = iamCookieHeader(cookies)
    const headers = { Cookie: cookieHeader, ...(csrf ? { "X-CSRF-Token": csrf } : {}), Accept: "application/json" }
    let response = await fetch(`${iamUrl}/auth/logout`, {
      method: "GET",
      headers,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    })
    if (response.status === 405) {
      response = await fetch(`${iamUrl}/auth/logout`, {
        method: "POST",
        headers,
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      })
    }
    // IAM answers with Set-Cookie headers that clear its session cookies, and
    // for staff IAM a 302 Location to Keycloak's end_session_endpoint.
    setCookies.push(...response.headers.getSetCookie())
    const location = response.headers.get("location")
    if (response.status >= 300 && response.status < 400 && location) {
      const parsed = new URL(location)
      if ((parsed.protocol === "https:" || parsed.protocol === "http:") && (!keycloakOrigin || parsed.origin === keycloakOrigin)) {
        redirectTo = parsed.toString()
      }
    }
  } catch {
    // IAM could not be reached; clear the cookies here instead.
  }
  const out = NextResponse.redirect(redirectTo, { status: 303, headers: { "Cache-Control": "no-store" } })
  for (const cookie of setCookies) out.headers.append("Set-Cookie", cookie)
  if (!setCookies.length) {
    const domain = process.env.IAM_COOKIE_DOMAIN
    for (const name of ["X-Access-Token", "X-ID-Token", "X-Session-Id", "X-CSRF-Token"]) {
      out.cookies.set(name, "", { maxAge: 0, path: "/", secure: true, ...(domain ? { domain } : {}) })
    }
  }
  return out
}
