import { NextResponse } from "next/server"
import { iamConfig } from "@/lib/iam"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  const { iamUrl, providerId, publicUrl, keycloakOrigin } = iamConfig()
  const start = new URL(`${iamUrl}/auth/start_authentication_transaction`)
  start.searchParams.set("id", providerId)
  start.searchParams.set("redirect_uri", `${publicUrl}/`)
  try {
    const response = await fetch(start, { method: "POST", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000) })
    const data = await response.json()
    // Redirect only to the identity provider; never to whatever IAM answered.
    if (!response.ok || !data.redirectUrl || (keycloakOrigin && new URL(data.redirectUrl).origin !== keycloakOrigin)) {
      return NextResponse.json({ error: "Sign-in service unavailable" }, { status: 503 })
    }
    return NextResponse.redirect(data.redirectUrl, { headers: { "Cache-Control": "no-store" } })
  } catch {
    return NextResponse.json({ error: "Sign-in service unavailable" }, { status: 503 })
  }
}
