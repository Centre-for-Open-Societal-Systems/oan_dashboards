import { NextResponse } from "next/server"
import { DASHBOARD_SERVICES, serviceConfigured } from "@/server/dashboard-services"
import { serviceAccess } from "@/server/service-access"
import { accessToken } from "@/lib/iam"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Offered to a viewer when the service is configured here and answers 200 to their own
// token. The service decides who may open it; this only asks and hides the rest. A
// service read with a service account is offered by the viewer's roles instead.
export async function GET(request: Request) {
  const token = accessToken(request.headers.get("cookie")) ?? ""
  const configured = DASHBOARD_SERVICES.filter(service => serviceConfigured(service.id))
  const answers = await Promise.all(configured.map(async service => [service.id, await serviceAccess(service, token)] as const))
  const dashboards = answers.filter(([, access]) => access === "allowed").map(([id]) => id)
  // Tells "nothing is set up here", "your account reaches none of it" and "could not check" apart.
  const reason = dashboards.length ? undefined
    : !configured.length ? "unconfigured"
    : answers.some(([, access]) => access === "unavailable") ? "unavailable" : "no-access"
  return NextResponse.json({ dashboards, ...(reason ? { reason } : {}) })
}
