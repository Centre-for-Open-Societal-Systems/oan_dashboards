// Adapter between the DA field visits dashboard and the DA services' visits feed
// (GET <charts path>/visits, see DASHBOARD_SERVICES in ./dashboard-services).
//
// The feed is one chart: visit counts (planned, completed, missed, ...) for a date
// range, optionally grouped by visit_type, woreda or month. Every dashboard chart is
// one call to it over the same period, the last twelve months. The feed groups places
// by woreda only; zone and region series are rolled up here from the map boundaries.
// A woreda is matched by its P-code, or else by a name that is unique nationally.
import type { ChartFilters } from '@/lib/chart-queries'
import { getBoundaries, type Woreda, type Zone, type AdminUnit } from './boundaries'
import type { Rows, ServiceAdapter, ServiceCall } from './dashboard-services'

const MONTHS = 12

interface Places {
  woreda(value: unknown): Woreda | undefined
  zone(code: string): Zone | undefined
  region(code: string): AdminUnit | undefined
}

const norm = (value: unknown) => String(value ?? '').trim().toLowerCase()

const holder = globalThis as typeof globalThis & { __daPlaces?: Promise<Places> }

function places(): Promise<Places> {
  holder.__daPlaces ??= getBoundaries()
    .then(({ regions, zones, woredas }) => {
      const byCode = new Map(woredas.map(w => [w.code, w] as const))
      const byName = new Map<string, Woreda | null>()
      for (const w of woredas) byName.set(norm(w.name), byName.has(norm(w.name)) ? null : w)
      const zoneByCode = new Map(zones.map(z => [z.code, z] as const))
      const regionByCode = new Map(regions.map(r => [r.code, r] as const))
      return {
        woreda: value => byCode.get(String(value ?? '').trim()) ?? byName.get(norm(value)) ?? undefined,
        zone: code => zoneByCode.get(code),
        region: code => regionByCode.get(code),
      } satisfies Places
    })
    .catch(error => {
      holder.__daPlaces = undefined
      throw error
    })
  return holder.__daPlaces
}

/** The months every chart covers, as "YYYY-MM": this month in Ethiopia and the eleven before it. */
function months(now = new Date()): string[] {
  const [year, month] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa' }).format(now).split('-').map(Number)
  return Array.from({ length: MONTHS }, (_, i) => {
    const first = new Date(Date.UTC(year, month - MONTHS + i, 1))
    return first.toISOString().slice(0, 7)
  })
}

/** The period every chart covers: the first day of the first month to today, in Ethiopia. */
function period(now = new Date()): Record<string, string> {
  return {
    from: `${months(now)[0]}-01`,
    to: new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa' }).format(now),
  }
}

function params(filters: Partial<ChartFilters>, groupBy?: string): Record<string, string> {
  const query = period()
  for (const key of ['region', 'zone', 'woreda'] as const) {
    const value = filters[key]
    if (value && value !== 'all') query[key] = value
  }
  if (groupBy) query.groupBy = groupBy
  return query
}

// The map's three series and the filter options all read the same per-woreda counts,
// which the service totals from every visit in the period; one answer serves them for a minute.
const WOREDA_TTL_MS = 60_000
const woredaRows = new Map<string, { rows: Promise<Rows>; until: number }>()

function byWoreda(filters: Partial<ChartFilters>, call: ServiceCall): Promise<Rows> {
  const query = params(filters, 'woreda')
  const key = new URLSearchParams(query).toString()
  const cached = woredaRows.get(key)
  if (cached && cached.until > Date.now()) return cached.rows
  if (woredaRows.size > 200) woredaRows.clear()
  const rows = call('visits', query)
  woredaRows.set(key, { rows, until: Date.now() + WOREDA_TTL_MS })
  rows.catch(() => woredaRows.delete(key))
  return rows
}

/** Monthly rows for every month of the period, with zeros where the service has none. */
async function monthly(filters: Partial<ChartFilters>, call: ServiceCall): Promise<Rows> {
  const rows = new Map((await call('visits', params(filters, 'month'))).map(row => [String(row.month), row]))
  return months().map(month => rows.get(month) ?? { month, planned: 0, completed: 0, missed: 0 })
}

type Level = 'region' | 'zone' | 'woreda'

/** The map series: completed visits per boundary unit, in the column the map reads (`farmers`). */
async function visitsBy(level: Level, rows: Rows): Promise<Rows> {
  const geo = await places()
  const totals = new Map<string, { name: string; code: string; farmers: number }>()
  for (const row of rows) {
    const woreda = geo.woreda(row.woreda)
    const unit = level === 'woreda' ? woreda : woreda && (level === 'zone' ? geo.zone(woreda.zone) : geo.region(woreda.region))
    if (!unit) continue
    const entry = totals.get(unit.code) ?? { name: unit.name, code: unit.code, farmers: 0 }
    entry.farmers += Number(row.completed) || 0
    totals.set(unit.code, entry)
  }
  return [...totals.values()]
    .sort((a, b) => b.farmers - a.farmers)
    .map(t => ({ [level]: t.name, [`${level}_code`]: t.code, farmers: t.farmers }))
}

/** Filter options: every woreda with visits in the period, with its zone and region. */
async function filterLocations(rows: Rows): Promise<Rows> {
  const geo = await places()
  const options = new Map<string, Record<string, string>>()
  for (const row of rows) {
    const woreda = geo.woreda(row.woreda)
    const zone = woreda && geo.zone(woreda.zone)
    const region = woreda && geo.region(woreda.region)
    if (!woreda || !zone || !region) continue
    options.set(woreda.code, {
      region_name: region.name, region_pcode: region.code,
      zone_name: zone.name, zone_pcode: zone.code,
      woreda_name: woreda.name, woreda_pcode: woreda.code,
    })
  }
  return [...options.values()].sort((a, b) =>
    a.region_name.localeCompare(b.region_name) || a.zone_name.localeCompare(b.zone_name) || a.woreda_name.localeCompare(b.woreda_name))
}

export const daAdapter: ServiceAdapter = {
  async rows(chartName, filters, call: ServiceCall) {
    switch (chartName) {
      case 'daKpis':
        return call('visits', params(filters))
      case 'daVisitTypes':
        return call('visits', params(filters, 'visit_type'))
      case 'daMonthlyTrend':
        return monthly(filters, call)
      case 'daVisitsByRegion':
        return visitsBy('region', await byWoreda(filters, call))
      case 'daVisitsByZone':
        return visitsBy('zone', await byWoreda(filters, call))
      case 'daVisitsByWoreda':
        return visitsBy('woreda', await byWoreda(filters, call))
      case 'daFilterLocations':
        return filterLocations(await byWoreda({}, call))
      // Visits are placed by woreda; the map still asks for a kebele series.
      case 'daVisitsByKebele':
        return []
      default:
        throw new Error(`No DA chart ${chartName}`)
    }
  },
}
