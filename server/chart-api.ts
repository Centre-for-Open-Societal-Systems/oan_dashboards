import { NextResponse } from "next/server"
import { serviceForChart } from "./dashboard-services"
import { serviceAccess } from "./service-access"
import type { ChartFilters } from "@/lib/chart-queries"

const FILTERS = ["provider", "region", "zone", "woreda", "kebele", "category", "recordState"] as const

export const filtersFor = (params: URLSearchParams): ChartFilters => Object.fromEntries(
  FILTERS.flatMap(key => {
    const value = params.get(key)
    return value && value !== "all" ? [[key, value]] : []
  }),
)

/** Ask the services whether this viewer may read them before fetching their charts. */
export async function accessRefusal(token: string, chartIds: string[]) {
  const services = [...new Set(chartIds.map(id => serviceForChart(id)))].filter(service => service !== undefined)
  for (const service of services) {
    const access = await serviceAccess(service, token)
    if (access === "allowed") continue
    return NextResponse.json(
      { success: false, error: access === "denied" ? "No access to this dashboard" : "Access could not be checked" },
      { status: access === "denied" ? 403 : 503 },
    )
  }
  return null
}
