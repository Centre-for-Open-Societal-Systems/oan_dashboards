// server/a2c-service.ts
//
// Adapter between the Access to Credit dashboard and the A2C platform's chart
// API (see DASHBOARD_SERVICES in ./dashboard-services).
//
// A2C sends each place as region and woreda names with their Master Data codes
// (`region_code`, `zone_code`, `woreda_code`). The dashboard works in those
// codes. This module translates both ways:
//
// - Filters: a selected region, zone or woreda code becomes the A2C names of the
//   places carrying that code, taken from the service's own list of places, so
//   spelling differences can never hide records. A zone is sent as its woredas.
// - Rows: codes are looked up in Master Data, zone series are rolled up from
//   woredas, and the location filter options carry the codes.
//
// A record is matched on its code. Only where it has none is the name used,
// case- and punctuation-insensitively, and a woreda within its region, because
// woreda names repeat across the country. A place that resolves neither way keeps
// its row without a code: the map skips it and the filter options leave it out.
import type { ChartFilters } from '@/lib/chart-queries'
import type { AdminUnit, Woreda, Zone } from './boundaries'
import type { Rows, ServiceAdapter, ServiceCall } from './dashboard-services'
import { getUnits } from './master-data'

interface Location {
  region?: AdminUnit
  zone?: Zone
  woreda?: Woreda
}

interface Place extends Location {
  regionName: string
  woredaName: string
  farmers: number
}

interface GeoIndex {
  /** The units of a service row, whose names are in the two given columns. */
  locate(row: Record<string, unknown>, regionColumn: string, woredaColumn: string): Location
}

// Sent when a selected unit has no A2C names: it matches nothing, as it should.
const NO_MATCH = '-'

const norm = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(region|regional state|national regional state|city administration|zone|woreda)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const toNumber = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

const holder = globalThis as typeof globalThis & { __a2cGeoIndex?: Promise<GeoIndex> }

// Every Master Data unit, not only those with a polygon: a woreda the map cannot
// draw still counts in its zone and is still a filter option.
function geoIndex(): Promise<GeoIndex> {
  holder.__a2cGeoIndex ??= Promise.all([getUnits('regions'), getUnits('zones'), getUnits('woredas')])
    .then(([regionUnits, zoneUnits, woredaUnits]) => {
      const regions = new Map(regionUnits.map(u => [u.unit_id, { code: u.unit_id, name: u.name }] as const))
      const zones = new Map(
        zoneUnits.map(u => [u.unit_id, { code: u.unit_id, name: u.name, region: u.parent_unit_id ?? '' }] as const)
      )
      const woredas = new Map(
        woredaUnits.map(u => {
          const zone = u.parent_unit_id ?? ''
          return [u.unit_id, { code: u.unit_id, name: u.name, zone, region: zones.get(zone)?.region ?? '' }] as const
        })
      )
      const regionByName = new Map(Array.from(regions.values(), r => [norm(r.name), r] as const))
      const woredaByRegionAndName = new Map(Array.from(woredas.values(), w => [`${w.region}|${norm(w.name)}`, w] as const))
      const woredasByName = new Map<string, Woreda[]>()
      for (const w of woredas.values()) {
        const key = norm(w.name)
        woredasByName.set(key, [...(woredasByName.get(key) ?? []), w])
      }
      const woredaByName = (region: AdminUnit | undefined, name: string): Woreda | undefined => {
        if (region) return woredaByRegionAndName.get(`${region.code}|${norm(name)}`)
        // Without a region, only a name that is unique nationally is safe.
        const matches = woredasByName.get(norm(name)) ?? []
        return matches.length === 1 ? matches[0] : undefined
      }
      return {
        locate(row, regionColumn, woredaColumn) {
          const { region_code, zone_code, woreda_code } = row
          const region = region_code
            ? regions.get(String(region_code))
            : regionByName.get(norm(row[regionColumn]))
          const woredaName = String(row[woredaColumn] ?? '')
          const woreda = woreda_code
            ? woredas.get(String(woreda_code))
            : woredaName ? woredaByName(region, woredaName) : undefined
          const zone = zones.get(String(zone_code || woreda?.zone || ''))
          return { region, zone, woreda }
        },
      } satisfies GeoIndex
    })
    .catch(error => {
      holder.__a2cGeoIndex = undefined
      throw error
    })
  return holder.__a2cGeoIndex
}

// The service's list of places changes only as farmers enrol, and every filtered
// chart needs it, so it is shared across calls for a few minutes.
const PLACES_TTL_MS = 5 * 60 * 1000
let placesCache: { at: number; value: Promise<Place[]> } | undefined

async function places(call: ServiceCall): Promise<Place[]> {
  if (!placesCache || Date.now() - placesCache.at > PLACES_TTL_MS) {
    const value = Promise.all([call('a2cFilterLocations', {}), geoIndex()]).then(([rows, geo]) =>
      rows.map(row => ({
        regionName: String(row.region_name ?? ''),
        woredaName: String(row.woreda_name ?? ''),
        farmers: toNumber(row.farmers),
        ...geo.locate(row, 'region_name', 'woreda_name'),
      }))
    )
    value.catch(() => {
      placesCache = undefined
    })
    placesCache = { at: Date.now(), value }
  }
  return placesCache.value
}

const selected = (value: string | undefined): string | undefined =>
  value && value !== 'all' ? value : undefined

const unique = (values: string[]) => Array.from(new Set(values.filter(Boolean)))

async function serviceParams(filters: Partial<ChartFilters>, call: ServiceCall): Promise<Record<string, string>> {
  const params: Record<string, string> = {}
  const provider = selected(filters.provider)
  if (provider) params.provider = provider

  const woreda = selected(filters.woreda)
  const zone = selected(filters.zone)
  const region = selected(filters.region)
  if (!woreda && !zone && !region) return params

  const all = await places(call)
  // The most specific selection decides; the cascade keeps the others consistent.
  const inScope = all.filter(p =>
    woreda ? p.woreda?.code === woreda : zone ? p.zone?.code === zone : p.region?.code === region
  )
  params.region = unique(inScope.map(p => p.regionName)).join(',') || NO_MATCH
  if (woreda || zone) {
    params.woreda = unique(inScope.map(p => p.woredaName)).join(',') || NO_MATCH
  }
  return params
}

type Level = 'region' | 'zone' | 'woreda'

/** The map series: approved loan value per boundary unit, in a column named `farmers`. */
async function loansBy(level: Level, call: ServiceCall, params: Record<string, string>): Promise<Rows> {
  const geo = await geoIndex()
  const rows = await call(level === 'region' ? 'a2cLoansByRegion' : 'a2cLoansByWoreda', params)
  const totals = new Map<string, { name: string; code: string; farmers: number }>()
  for (const row of rows) {
    const unit: AdminUnit | undefined = geo.locate(row, 'region', 'woreda')[level]
    const fallback = String((level === 'region' ? row.region : row.woreda) ?? '')
    const key = unit?.code || `name:${fallback}`
    const entry = totals.get(key) ?? { name: unit?.name || fallback, code: unit?.code || '', farmers: 0 }
    entry.farmers += toNumber(row.farmers)
    totals.set(key, entry)
  }
  return Array.from(totals.values())
    .filter(t => level !== 'zone' || t.code)
    .sort((a, b) => b.farmers - a.farmers)
    .map(t => ({ [level]: t.name, [`${level}_code`]: t.code || null, farmers: t.farmers }))
}

async function locationSummary(call: ServiceCall, params: Record<string, string>): Promise<Rows> {
  const geo = await geoIndex()
  const rows = await call('a2cLocationSummary', params)
  return rows.map(row => {
    const { region, zone, woreda } = geo.locate(row, 'region', 'woreda')
    return {
      ...row,
      region: region?.name ?? row.region,
      zone: zone?.name ?? '',
      zone_code: zone?.code ?? null,
      woreda: woreda?.name ?? row.woreda,
      woreda_code: woreda?.code ?? null,
    }
  })
}

// A2C labels a lender by its TIN (`bank_code`); panels show the bank name, and
// fall back to that label only when the name is empty.
async function providers(call: ServiceCall, params: Record<string, string>): Promise<Rows> {
  const rows = await call('a2cProviders', params)
  return rows.map(row => ({ ...row, short_name: row.name || row.short_name }))
}

// Fault rows carry only that label, so the name comes from the provider list.
async function dataShareFaults(call: ServiceCall, params: Record<string, string>): Promise<Rows> {
  const [rows, lenders] = await Promise.all([call('a2cDataShareFaults', params), call('a2cFilterProviders', {})])
  const names = new Map(lenders.map(row => [row.short_name, row.name] as const))
  return rows.map(row => ({ ...row, provider: names.get(row.provider) || row.provider }))
}

/** Filter options: every resolved woreda A2C reaches, with its region and zone. */
async function filterLocations(call: ServiceCall): Promise<Rows> {
  const byWoreda = new Map<string, Record<string, unknown>>()
  for (const place of await places(call)) {
    const { region, zone, woreda } = place
    if (!region || !woreda || !zone) continue
    const entry = byWoreda.get(woreda.code) ?? {
      region_name: region.name,
      region_pcode: region.code,
      zone_name: zone.name,
      zone_pcode: zone.code,
      woreda_name: woreda.name,
      woreda_pcode: woreda.code,
      farmers: 0,
    }
    entry.farmers = toNumber(entry.farmers) + place.farmers
    byWoreda.set(woreda.code, entry)
  }
  return Array.from(byWoreda.values()).sort(
    (a, b) =>
      String(a.region_name).localeCompare(String(b.region_name)) ||
      String(a.zone_name).localeCompare(String(b.zone_name)) ||
      String(a.woreda_name).localeCompare(String(b.woreda_name))
  )
}

export const a2cAdapter: ServiceAdapter = {
  async rows(chartName, filters, call) {
    switch (chartName) {
      case 'a2cFilterLocations':
        return filterLocations(call)
      case 'a2cFilterProviders':
        return call(chartName, {})
      // A2C records stop at woreda; the map still asks for a kebele series.
      case 'a2cLoansByKebele':
        return []
    }
    const params = await serviceParams(filters, call)
    switch (chartName) {
      case 'a2cProviders':
        return providers(call, params)
      case 'a2cDataShareFaults':
        return dataShareFaults(call, params)
      case 'a2cLoansByRegion':
        return loansBy('region', call, params)
      case 'a2cLoansByZone':
        return loansBy('zone', call, params)
      case 'a2cLoansByWoreda':
        return loansBy('woreda', call, params)
      case 'a2cLocationSummary':
        return locationSummary(call, params)
      default:
        return call(chartName, params)
    }
  },
}
