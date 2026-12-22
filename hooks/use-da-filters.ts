"use client"

// The DA field visits dashboard's filters: the places DAs visited, down to woreda.
// The option rows have the same shape as A2C's, so the A2C option helpers serve both.

import { useEffect, useState } from "react"
import type { A2CLocationRow } from "@/hooks/use-a2c-filters"

export type DAFilters = { region: string; zone: string; woreda: string }

export const EMPTY_DA_FILTERS: DAFilters = { region: "all", zone: "all", woreda: "all" }

let cached: Promise<A2CLocationRow[]> | null = null

async function fetchLocations(): Promise<A2CLocationRow[]> {
  const response = await fetch("/api/charts?charts=daFilterLocations")
  if (!response.ok) throw new Error(`HTTP error ${response.status}`)
  const payload = await response.json()
  return (payload?.data?.daFilterLocations?.data || []).map((row: Record<string, unknown>) => ({
    regionName: String(row.region_name), regionPcode: String(row.region_pcode),
    zoneName: String(row.zone_name), zonePcode: String(row.zone_pcode),
    woredaName: String(row.woreda_name), woredaPcode: String(row.woreda_pcode),
  }))
}

/** @param enabled Defer the request until the DA dashboard is selected. */
export function useDALocations(enabled: boolean): A2CLocationRow[] {
  const [locations, setLocations] = useState<A2CLocationRow[]>([])
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    cached ??= fetchLocations().catch(error => {
      cached = null
      throw error
    })
    cached
      .then(rows => { if (!cancelled) setLocations(rows) })
      .catch(error => console.error("Failed to load DA filter options:", error))
    return () => { cancelled = true }
  }, [enabled])
  return locations
}

/** Narrowing a parent clears the child picked under the old one. */
export function applyDAFilterChange(filters: DAFilters, key: keyof DAFilters, value: string): DAFilters {
  if (key === "region") return { region: value, zone: "all", woreda: "all" }
  if (key === "zone") return { ...filters, zone: value, woreda: "all" }
  return { ...filters, woreda: value }
}
