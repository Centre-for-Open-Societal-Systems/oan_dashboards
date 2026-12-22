"use client"

// The registry dashboards' filters: the places in Master Data, region down to kebele,
// and the record statuses the registry reports.

import { useEffect, useState } from "react"
import type { RegistryFilters } from "@/components/registry/registry-data"

export interface FilterOption { code: string; name: string }

export interface RegistryFilterOptions {
  regions: FilterOption[]
  zones: FilterOption[]
  woredas: FilterOption[]
  kebeles: FilterOption[]
  recordStates: string[]
}

interface Body {
  units?: { id: string; name: string }[]
  data?: Record<string, { success?: boolean; data?: Record<string, unknown>[] }>
}

const requests = new Map<string, Promise<unknown>>()

function load<T>(url: string, read: (body: Body) => T): Promise<T> {
  let request = requests.get(url) as Promise<T> | undefined
  if (!request) {
    request = fetch(url)
      .then(response => {
        if (!response.ok) throw new Error(`HTTP error ${response.status}`)
        return response.json()
      })
      .then(read)
      .catch(error => {
        requests.delete(url)
        throw error
      })
    requests.set(url, request)
  }
  return request
}

const units = (body: Body): FilterOption[] => (body.units || []).map(unit => ({ code: unit.id, name: unit.name }))

/** Loads the list at url (none when url is null), keeping the last answer per url. */
function useList<T>(url: string | null, read: (body: Body) => T[]): T[] {
  const [loaded, setLoaded] = useState<{ url: string; list: T[] } | null>(null)
  useEffect(() => {
    if (!url) return
    let cancelled = false
    load(url, read)
      .then(list => { if (!cancelled) setLoaded({ url, list }) })
      .catch(error => console.error("Failed to load registry filter options:", error))
    return () => { cancelled = true }
  }, [url, read])
  return url && loaded?.url === url ? loaded.list : []
}

const childUrl = (level: string, parent: string) => parent === "all" ? null : `/api/locations/${level}?parent=${encodeURIComponent(parent)}`

/**
 * @param recordStateChart The registry's chart of records by status (column record_state),
 *   or null while no registry dashboard is selected.
 */
export function useRegistryFilterOptions(recordStateChart: string | null, filters: RegistryFilters): RegistryFilterOptions {
  const enabled = recordStateChart !== null
  const states = useList(enabled ? `/api/charts?charts=${recordStateChart}` : null, statesOf)
  return {
    regions: useList(enabled ? "/api/locations/regions" : null, units),
    zones: useList(enabled ? childUrl("zones", filters.region) : null, units),
    woredas: useList(enabled ? childUrl("woredas", filters.zone) : null, units),
    kebeles: useList(enabled ? childUrl("kebeles", filters.woreda) : null, units),
    recordStates: states,
  }
}

function statesOf(body: Body): string[] {
  const charts = Object.values(body.data || {})
  // A failed chart is not kept, so the list is asked for again next time.
  if (charts.some(chart => !chart.success)) throw new Error("Record statuses unavailable")
  const rows = charts.flatMap(chart => chart.data || [])
  return [...new Set(rows.map(row => String(row.record_state ?? "")).filter(Boolean))]
}

/** Narrowing a place clears the places picked under the old one. */
export function applyRegistryFilterChange(filters: RegistryFilters, key: keyof RegistryFilters, value: string): RegistryFilters {
  if (key === "region") return { ...filters, region: value, zone: "all", woreda: "all", kebele: "all" }
  if (key === "zone") return { ...filters, zone: value, woreda: "all", kebele: "all" }
  if (key === "woreda") return { ...filters, woreda: value, kebele: "all" }
  return { ...filters, [key]: value }
}
