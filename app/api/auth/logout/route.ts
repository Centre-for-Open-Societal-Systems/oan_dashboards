import { NextResponse } from "next/server"
import { csrfToken, iamConfig, iamCookieHeader } from "@/lib/iam"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const { iamUrl, publicUrl } = iamConfig()
  const cookies = request.headers.get("cookie")
  const csrf = csrfToken(cookies)
  const out = NextResponse.redirect(`${publicUrl}/`, { status: 303, headers: { "Cache-Control": "no-store" } })
  let cleared = false
  try {
    const response = await fetch(`${iamUrl}/auth/logout`, {
      method: "POST",
      headers: { Cookie: iamCookieHeader(cookies), ...(csrf ? { "X-CSRF-Token": csrf } : {}), Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    })
    // IAM answers with the Set-Cookie headers that clear its session cookies.
    for (const cookie of response.headers.getSetCookie()) {
      out.headers.append("Set-Cookie", cookie)
      cleared = true
    }
  } catch {
    // IAM could not be reached; clear the cookies here instead.
  }
  if (!cleared) {
    const domain = process.env.IAM_COOKIE_DOMAIN
    for (const name of ["X-Access-Token", "X-ID-Token", "X-Session-Id", "X-CSRF-Token"]) {
      out.cookies.set(name, "", { maxAge: 0, path: "/", secure: true, ...(domain ? { domain } : {}) })
    }
  }
  return out
}
