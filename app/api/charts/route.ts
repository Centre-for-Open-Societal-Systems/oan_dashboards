import { NextResponse } from "next/server"
import { DASHBOARD_SERVICES, getServiceChart, serviceConfigured, serviceForChart } from "@/server/dashboard-services"
import { accessRefusal, filtersFor } from "@/server/chart-api"
import { accessToken } from "@/lib/iam"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams
  const requested = (query.get("charts") ?? "").split(",").filter(Boolean)
  const ids = requested.length ? requested : DASHBOARD_SERVICES.filter(service => serviceConfigured(service.id)).flatMap(service => service.charts)
  // Reject the entire batch before accessing any upstream or cache.
  if (ids.some(id => !serviceForChart(id))) {
    return NextResponse.json({ success: false, error: "Unknown chart" }, { status: 404 })
  }
  const token = accessToken(request.headers.get("cookie")) ?? ""
  const denied = await accessRefusal(token, ids)
  if (denied) return denied
  const filters = filtersFor(query)
  const results = await Promise.all(ids.map(async chartName => {
    try { return [chartName, { success: true, data: await getServiceChart(chartName, filters, token), error: null }] as const }
    catch (error) { return [chartName, { success: false, data: [], error: error instanceof Error ? error.message : "Chart unavailable" }] as const }
  }))
  const failed = results.filter(([, result]) => !result.success).length
  return NextResponse.json({ success: true, data: Object.fromEntries(results), summary: { total: ids.length, successful: ids.length - failed, failed }, filters })
}
