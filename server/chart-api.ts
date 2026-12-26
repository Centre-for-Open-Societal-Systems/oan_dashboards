import { NextResponse } from "next/server"
import { viewerAccess } from "./service-access"
import type { ChartFilters } from "@/lib/chart-queries"

const FILTERS = ["provider", "region", "zone", "woreda", "kebele", "category", "recordState"] as const

export const filtersFor = (params: URLSearchParams): ChartFilters => Object.fromEntries(
  FILTERS.flatMap(key => {
    const value = params.get(key)
    return value && value !== "all" ? [[key, value]] : []
  }),
)

/** Refuses a viewer without the dashboards' role, before any chart is fetched. */
export async function accessRefusal(token: string) {
  if ((await viewerAccess(token)) === "allowed") return null
  return NextResponse.json({ success: false, error: "No access to this dashboard" }, { status: 403 })
}
