import { NextResponse, type NextRequest } from "next/server"
import { getSession, iamConfig } from "@/lib/iam"

// Staff only: every page and API call needs a valid IAM session. Which
// dashboards the session reaches is decided by its IAM roles (see lib/iam.ts).
export async function proxy(request: NextRequest) {
  const session = await getSession(request.headers.get("cookie"))
  if (session.status === "ok") return NextResponse.next()

  const isApi = request.nextUrl.pathname.startsWith("/api/")
  if (session.status === "unavailable") {
    if (isApi) return NextResponse.json({ error: "Sign-in service unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } })
    return NextResponse.rewrite(new URL("/sign-in-unavailable", request.url), { status: 503, headers: { "Cache-Control": "no-store" } })
  }
  if (isApi) return NextResponse.json({ error: "Not signed in" }, { status: 401, headers: { "Cache-Control": "no-store" } })
  // request.url is the pod's own address behind the ingress; redirect on the public one.
  return NextResponse.redirect(`${iamConfig().publicUrl}/api/auth/login`)
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/auth/|api/health$|sign-in-unavailable$).*)"],
}
