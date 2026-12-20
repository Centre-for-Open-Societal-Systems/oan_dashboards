import { Elysia } from "elysia"
import { DASHBOARD_SERVICES, getServiceChart, serviceConfigured, serviceForChart } from "./dashboard-services"
import { serviceAccess } from "./service-access"
import { accessToken } from "@/lib/iam"
import type { ChartFilters } from "@/lib/chart-queries"

const FILTERS = ["provider", "region", "zone", "woreda", "kebele", "category"] as const
const filtersFor = (query: Record<string, unknown>): ChartFilters => Object.fromEntries(
  FILTERS.flatMap(key => typeof query[key] === "string" && query[key] && query[key] !== "all" ? [[key, query[key]]] : []),
)

/** Ask the services whether this viewer may read them before fetching their charts. */
async function accessRefusal(token: string, chartIds: string[], set: { status?: number | string }) {
  const services = [...new Set(chartIds.map(id => serviceForChart(id)))].filter(service => service !== undefined)
  for (const service of services) {
    const access = await serviceAccess(service, token)
    if (access === "allowed") continue
    set.status = access === "denied" ? 403 : 503
    return { success: false, error: access === "denied" ? "No access to this dashboard" : "Access could not be checked" }
  }
  return null
}

export function createElysiaApp(prefix = "/api") {
  return new Elysia({ prefix })
    .get("/health", () => ({ status: "ok" }))
    // Offered to a viewer when the service is configured here and answers 200 to their own
    // token. The service decides who may open it; this only asks and hides the rest. A
    // service read with a service account is offered by the viewer's roles instead.
    .get("/config", async ({ request }) => {
      const token = accessToken(request.headers.get("cookie")) ?? ""
      const configured = DASHBOARD_SERVICES.filter(service => serviceConfigured(service.id))
      const answers = await Promise.all(configured.map(async service => [service.id, await serviceAccess(service, token)] as const))
      const dashboards = answers.filter(([, access]) => access === "allowed").map(([id]) => id)
      // Tells "nothing is set up here", "your account reaches none of it" and "could not check" apart.
      const reason = dashboards.length ? undefined
        : !configured.length ? "unconfigured"
        : answers.some(([, access]) => access === "unavailable") ? "unavailable" : "no-access"
      return { dashboards, ...(reason ? { reason } : {}) }
    })
    .get("/charts", async ({ query, request, set }) => {
      const requested = String(query.charts || "").split(",").filter(Boolean)
      const ids = requested.length ? requested : DASHBOARD_SERVICES.filter(service => serviceConfigured(service.id)).flatMap(service => service.charts)
      // Reject the entire batch before accessing any upstream or cache.
      if (ids.some(id => !serviceForChart(id))) {
        set.status = 404
        return { success: false, error: "Unknown chart" }
      }
      const token = accessToken(request.headers.get("cookie")) ?? ""
      const denied = await accessRefusal(token, ids, set)
      if (denied) return denied
      const filters = filtersFor(query)
      const results = await Promise.all(ids.map(async chartName => {
        try { return [chartName, { success: true, data: await getServiceChart(chartName, filters, token), error: null }] as const }
        catch (error) { return [chartName, { success: false, data: [], error: error instanceof Error ? error.message : "Chart unavailable" }] as const }
      }))
      const failed = results.filter(([, result]) => !result.success).length
      return { success: true, data: Object.fromEntries(results), summary: { total: ids.length, successful: ids.length - failed, failed }, filters }
    })
    .get("/charts/:chartId", async ({ params, query, request, set }) => {
      if (!serviceForChart(params.chartId)) {
        set.status = 404
        return { success: false, error: "Unknown chart" }
      }
      const token = accessToken(request.headers.get("cookie")) ?? ""
      const denied = await accessRefusal(token, [params.chartId], set)
      if (denied) return denied
      try { return { chartName: params.chartId, success: true, data: await getServiceChart(params.chartId, filtersFor(query), token), error: null } }
      catch (error) {
        set.status = 502
        return { success: false, error: error instanceof Error ? error.message : "Chart unavailable" }
      }
    })
}
