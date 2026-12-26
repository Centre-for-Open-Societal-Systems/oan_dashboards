import { NextResponse } from "next/server"
import { DASHBOARD_SERVICES, serviceConfigured } from "@/server/dashboard-services"
import { viewerAccess } from "@/server/service-access"
import { accessToken } from "@/lib/iam"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Every configured dashboard is offered to a viewer holding the dashboards' role, and none
// to anyone else.
export async function GET(request: Request) {
  const token = accessToken(request.headers.get("cookie")) ?? ""
  const configured = DASHBOARD_SERVICES.filter(service => serviceConfigured(service.id))
  const dashboards = (await viewerAccess(token)) === "allowed" ? configured.map(service => service.id) : []
  // Tells "nothing is set up here" and "your account may not see it" apart.
  const reason = dashboards.length ? undefined : !configured.length ? "unconfigured" : "no-access"
  return NextResponse.json({ dashboards, ...(reason ? { reason } : {}) })
}
