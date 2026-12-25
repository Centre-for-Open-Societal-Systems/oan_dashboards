// A2C, Grievance, DA and registry aggregate services. The BFF has no registry client
// or database credentials; this catalog is the complete route allowlist.
//
// Every service implements the same contract:
//   GET <baseUrl>/api/v1/charts/<chartId>?<filters>  ->  JSON array of rows
// A service may wrap the array in an envelope as `{ data: [...] }`.
//
// A service whose data does not line up with the dashboards one-to-one (other
// filter values, a chart assembled from several of its own) declares an adapter
// that translates in both directions.
//
// Each service caches and refreshes its own reporting views/rollups. A service with
// a service account configured (token URL, client id and client secret) is read with
// that account's token, and the viewer is let in by role. Without one, the BFF forwards
// the viewer's IAM bearer token and the service decides. A deployment can also switch
// dashboards on or off (DASHBOARDS_ENABLED, DASHBOARDS_DISABLED).
import type { ChartFilters } from '@/lib/chart-queries'
import { a2cAdapter } from './a2c-service'
import { daAdapter } from './da-service'
import { systemLoginConfigured, systemToken, type SystemLogin } from './system-login'

type FilterName = keyof ChartFilters
export type Rows = Record<string, unknown>[]

/** Calls the service for one of its own charts with the given query parameters. */
export type ServiceCall = (serviceChart: string, params: Record<string, string>) => Promise<Rows>

export interface ServiceAdapter {
  /** Rows for a dashboard chart, given the dashboard's filters and a way to call the service. */
  rows(chartName: string, filters: Partial<ChartFilters>, call: ServiceCall): Promise<Rows>
}

export interface DashboardService {
  /** Stable identifier, used in cache keys and logs. */
  id: string
  /** Environment variable holding the service's base URL. */
  urlEnv: string
  /**
   * Environment variable that may override the charts path (default `/api/v1/charts`),
   * for a service reached through a gateway that exposes it under another prefix.
   */
  pathEnv?: string
  /** The charts path when pathEnv is unset. Default `/api/v1/charts`. */
  defaultChartsPath?: string
  /**
   * Environment variable holding the API key the service's gateway expects
   * (APISIX key-auth, header `apikey`). Unset sends no key: the service is
   * reached directly or its gateway does not enforce keys yet.
   */
  apiKeyEnv?: string
  /** Filters the service accepts. Others are not forwarded, so they do not split the cache. */
  filters: readonly FilterName[]
  /** Chart IDs this service serves. */
  charts: readonly string[]
  /** Translation between the dashboards and the service, when they differ. */
  adapter?: ServiceAdapter
  /**
   * The route, from the charts path, that answers 200 only to a viewer the service lets
   * open its dashboard (called with the viewer's own bearer token), 401/403 otherwise.
   * The service decides who may see it; the dashboards keep no role names of their own.
   * Not used for a service read with a service account (see systemLogin).
   */
  accessRoute?: (chartsPath: string) => string
  /**
   * A service account to read the service with instead of the viewer's token. Used when
   * its token URL, client id and client secret are all set; otherwise the viewer's token
   * is forwarded. The service then cannot tell viewers apart, so access is decided here
   * instead of accessRoute: a viewer needs one of the roles listed (comma-separated) in
   * viewerRolesEnv: "role" for a realm role, "client:role" for a client role.
   */
  systemLogin?: SystemLogin
  viewerRolesEnv?: string
  /** The service accepts only its service account, never a viewer's token: not offered without one. */
  systemOnly?: boolean
}


// A service whose URL is not set is treated as unavailable.
export const DASHBOARD_SERVICES: readonly DashboardService[] = [
  {
    // Access to Credit, served by the A2C platform itself. It keeps locations as
    // names rather than P-codes, so its adapter maps them onto the boundaries.
    id: 'a2c',
    urlEnv: 'A2C_DASHBOARD_API_URL',
    // Frappe serves the charts under /api/v1; A2C's APISIX gateway exposes them as /v1.
    pathEnv: 'A2C_DASHBOARD_API_CHARTS_PATH',
    apiKeyEnv: 'A2C_DASHBOARD_API_KEY',
    filters: ['provider', 'region', 'zone', 'woreda'],
    charts: [
      'a2cKpis', 'a2cProviders', 'a2cLocationSummary',
      'a2cLoansByRegion', 'a2cLoansByZone', 'a2cLoansByWoreda', 'a2cLoansByKebele',
      'a2cApplicationStatus', 'a2cConsentStatus', 'a2cLoanProducts', 'a2cLoanTrend',
      'a2cDataShares', 'a2cDataShareFaults', 'a2cDeclineReasons',
      'a2cFilterProviders', 'a2cFilterLocations',
    ],
    adapter: a2cAdapter,
    // A chart route: it answers 200 to anyone while A2C's charts are public, and 401/403 to a
    // viewer without the role once the service puts them under auth.
    accessRoute: chartsPath => `${chartsPath}/a2cFilterProviders`,
    systemLogin: {
      tokenUrlEnv: 'A2C_DASHBOARD_TOKEN_URL',
      clientIdEnv: 'A2C_DASHBOARD_CLIENT_ID',
      clientSecretEnv: 'A2C_DASHBOARD_CLIENT_SECRET',
      sharedFallback: true,
    },
    viewerRolesEnv: 'A2C_DASHBOARD_VIEWER_ROLES',
  },
  {
    // Grievance redress, served by the grievance service from rollups it
    // refreshes every 15 minutes. Regions are P-codes already, so no adapter.
    id: 'grievance',
    urlEnv: 'GRIEVANCE_DASHBOARD_API_URL',
    pathEnv: 'GRIEVANCE_DASHBOARD_API_CHARTS_PATH',
    apiKeyEnv: 'GRIEVANCE_DASHBOARD_API_KEY',
    filters: ['region', 'category'],
    charts: [
      'grvKpis', 'grvPerformanceKpis', 'grvMonthlyTrend', 'grvWeeklyTrend', 'grvNetBacklogTrend',
      'grvStatusDistribution', 'grvByCategory', 'grvCategoryResolution', 'grvResolutionRateByRegion',
      'grvSlaRisk', 'grvPendingDuplicates', 'grvOldestOpen',
      'grvFilterRegions', 'grvFilterCategories',
    ],
    // Its chart route needs the Grievance report permission on the viewer's token.
    accessRoute: chartsPath => `${chartsPath}?charts=grvFilterRegions`,
    systemLogin: {
      tokenUrlEnv: 'GRIEVANCE_DASHBOARD_TOKEN_URL',
      clientIdEnv: 'GRIEVANCE_DASHBOARD_CLIENT_ID',
      clientSecretEnv: 'GRIEVANCE_DASHBOARD_CLIENT_SECRET',
      sharedFallback: true,
    },
    viewerRolesEnv: 'GRIEVANCE_DASHBOARD_VIEWER_ROLES',
  },
  {
    // DA field visits, from the DA services' visits feed. Its chart API accepts only a
    // service account with charts:read, so it is read as a system, never per viewer.
    id: 'da',
    urlEnv: 'DA_DASHBOARD_API_URL',
    pathEnv: 'DA_DASHBOARD_API_CHARTS_PATH',
    defaultChartsPath: '/api/v1/da-services/charts',
    filters: ['region', 'zone', 'woreda'],
    charts: [
      'daKpis', 'daVisitTypes', 'daMonthlyTrend',
      'daVisitsByRegion', 'daVisitsByZone', 'daVisitsByWoreda', 'daVisitsByKebele',
      'daFilterLocations',
    ],
    adapter: daAdapter,
    systemLogin: {
      tokenUrlEnv: 'DA_DASHBOARD_TOKEN_URL',
      clientIdEnv: 'DA_DASHBOARD_CLIENT_ID',
      clientSecretEnv: 'DA_DASHBOARD_CLIENT_SECRET',
      sharedFallback: true,
    },
    viewerRolesEnv: 'DA_DASHBOARD_VIEWER_ROLES',
    systemOnly: true,
  },
  {
    // The farmer registry's dashboard API (reporting views, refreshed on a schedule). Like
    // DA it accepts only a service account with charts:read, the registry dashboard's own.
    id: 'farmer-registry',
    urlEnv: 'FARMER_REGISTRY_DASHBOARD_API_URL',
    filters: ['region', 'zone', 'woreda', 'kebele', 'recordState'],
    charts: [
      'farmerKpis', 'farmersByRegion', 'farmersByZone', 'farmersByWoreda', 'farmersByKebele',
      'farmersByFarmerId', 'farmersByGender', 'farmersByType', 'farmersByAgeAndGender', 'farmersByEducation',
      'landTenureSplit', 'registryTrendByMonth', 'registryCoverage', 'farmersByRecordState',
      'farmersByImportStatus', 'farmersByPsnpStatus',
    ],
    systemLogin: {
      tokenUrlEnv: 'FARMER_REGISTRY_DASHBOARD_TOKEN_URL',
      clientIdEnv: 'FARMER_REGISTRY_DASHBOARD_CLIENT_ID',
      clientSecretEnv: 'FARMER_REGISTRY_DASHBOARD_CLIENT_SECRET',
      sharedFallback: true,
    },
    viewerRolesEnv: 'FARMER_REGISTRY_DASHBOARD_VIEWER_ROLES',
    systemOnly: true,
  },
  {
    // The crop sown registry's dashboard API, read like the farmer registry's.
    id: 'crop-sown-registry',
    urlEnv: 'CROPSOWN_REGISTRY_DASHBOARD_API_URL',
    filters: ['region', 'zone', 'woreda', 'kebele', 'recordState'],
    charts: [
      'cropKpis', 'cropAreaByCrop', 'cropAreaByRegion', 'cropAreaByZone', 'cropAreaByWoreda', 'cropAreaByKebele',
      'cropTopWoredas', 'cropLandTenureSplit', 'cropBySeason', 'cropTrendByMonth', 'cropByStatus', 'cropByLifecycleStage',
      'cropByRecordState', 'cropPlannedVsActual', 'cropProductivity', 'cropForecast',
    ],
    systemLogin: {
      tokenUrlEnv: 'CROPSOWN_REGISTRY_DASHBOARD_TOKEN_URL',
      clientIdEnv: 'CROPSOWN_REGISTRY_DASHBOARD_CLIENT_ID',
      clientSecretEnv: 'CROPSOWN_REGISTRY_DASHBOARD_CLIENT_SECRET',
      sharedFallback: true,
    },
    viewerRolesEnv: 'CROPSOWN_REGISTRY_DASHBOARD_VIEWER_ROLES',
    systemOnly: true,
  },
  {
    // The livestock registry's dashboard API, read like the farmer registry's.
    id: 'livestock-registry',
    urlEnv: 'LIVESTOCK_REGISTRY_DASHBOARD_API_URL',
    filters: ['region', 'zone', 'woreda', 'kebele', 'recordState'],
    charts: [
      'livestockKpis', 'livestockBySpecies', 'livestockByBreed', 'livestockKeepersByRegion', 'livestockKeepersByZone',
      'livestockKeepersByWoreda', 'livestockKeepersByKebele', 'livestockTopWoredas', 'herdHealthSplit',
      'livestockVaccinationStatus', 'livestockBySex', 'livestockTrendByMonth', 'livestockByState', 'livestockByRecordState',
    ],
    systemLogin: {
      tokenUrlEnv: 'LIVESTOCK_REGISTRY_DASHBOARD_TOKEN_URL',
      clientIdEnv: 'LIVESTOCK_REGISTRY_DASHBOARD_CLIENT_ID',
      clientSecretEnv: 'LIVESTOCK_REGISTRY_DASHBOARD_CLIENT_SECRET',
      sharedFallback: true,
    },
    viewerRolesEnv: 'LIVESTOCK_REGISTRY_DASHBOARD_VIEWER_ROLES',
    systemOnly: true,
  },
]

const SERVICE_BY_CHART = new Map<string, DashboardService>(
  DASHBOARD_SERVICES.flatMap(service => service.charts.map(chart => [chart, service] as const))
)

const idList = (name: string) => (process.env[name] ?? '').split(',').map(id => id.trim().toLowerCase()).filter(Boolean)

/**
 * Whether this deployment offers the dashboard. DASHBOARDS_ENABLED, when set, lists the
 * only ones offered; DASHBOARDS_DISABLED lists ones to leave out. Both take service ids
 * (a2c, grievance, da, farmer-registry, crop-sown-registry, livestock-registry); unset
 * means every dashboard whose service is configured.
 */
export function dashboardEnabled(id: string): boolean {
  const enabled = idList('DASHBOARDS_ENABLED')
  return (!enabled.length || enabled.includes(id)) && !idList('DASHBOARDS_DISABLED').includes(id)
}

/** Whether the service is read with its service account (all three settings present). */
export function usesSystemLogin(service: DashboardService): service is DashboardService & { systemLogin: SystemLogin } {
  return service.systemLogin !== undefined && systemLoginConfigured(service.systemLogin)
}

const DEFAULT_CHARTS_PATH = '/api/v1/charts'

// Credentials go in headers only, are never logged, and never leave the server
// (no NEXT_PUBLIC_ prefix).
function serviceHeaders(service: DashboardService, token?: string): Record<string, string> {
  const headers: Record<string, string> = {}
  const key = service.apiKeyEnv ? process.env[service.apiKeyEnv]?.trim() : undefined
  if (key) headers.apikey = key
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

export function serviceKeyHeaders(service: DashboardService) {
  return serviceHeaders(service)
}

/** The URL that tells whether a viewer's token may open this service's dashboard. */
export function accessProbeUrl(service: DashboardService): string | undefined {
  const base = serviceUrl(service)
  return base && service.accessRoute ? `${base}${service.accessRoute(chartsPath(service))}` : undefined
}

function chartsPath(service: DashboardService): string {
  const value = service.pathEnv ? process.env[service.pathEnv]?.trim().replace(/\/+$/, '') : undefined
  if (!value) return service.defaultChartsPath ?? DEFAULT_CHARTS_PATH
  return value.startsWith('/') ? value : `/${value}`
}

function serviceUrl(service: DashboardService): string | undefined {
  const value = process.env[service.urlEnv]
  return value ? value.replace(/\/$/, '') : undefined
}

async function fetchRows(
  root: string,
  chartName: string,
  params: Record<string, string>,
  headers: Record<string, string> = {}
): Promise<Rows> {
  const query = new URLSearchParams(params).toString()
  const res = await fetch(`${root}/${encodeURIComponent(chartName)}${query ? `?${query}` : ''}`, { cache: 'no-store', headers })
  if (!res.ok) {
    throw new Error(`${chartName} returned ${res.status}`)
  }
  const body: unknown = await res.json()
  if (Array.isArray(body)) return body as Rows
  const data = (body as { data?: unknown } | null)?.data
  if (Array.isArray(data)) return data as Rows
  throw new Error(`${chartName} returned no rows`)
}

/** The service that serves a chart, if any. Charts without one run local SQL. */
export function serviceForChart(chartName: string): DashboardService | undefined {
  const service = SERVICE_BY_CHART.get(chartName)
  return service && dashboardEnabled(service.id) ? service : undefined
}

function serviceParams(service: DashboardService, filters: Partial<ChartFilters>): Record<string, string> {
  const params: Record<string, string> = {}
  for (const key of service.filters) {
    const value = filters[key]
    if (value && value !== 'all') params[key] = String(value)
  }
  return params
}

/** Whether the service with this id is declared, switched on here, and has its URL (and any required service account) set. */
export function serviceConfigured(id: string): boolean {
  const service = DASHBOARD_SERVICES.find(s => s.id === id)
  return service !== undefined && dashboardEnabled(id) && serviceUrl(service) !== undefined &&
    (!service.systemOnly || usesSystemLogin(service))
}

export async function getServiceChart(
  chartName: string,
  filters: Partial<ChartFilters>,
  token?: string
): Promise<Rows> {
  const service = serviceForChart(chartName)
  if (!service) {
    throw new Error(`No dashboard service serves ${chartName}`)
  }
  const base = serviceUrl(service)
  if (!base) {
    throw new Error(`${service.urlEnv} is not set`)
  }
  const root = `${base}${chartsPath(service)}`
  const headers = serviceHeaders(service, usesSystemLogin(service) ? await systemToken(service.systemLogin) : token)
  const params = serviceParams(service, filters)
  const call: ServiceCall = (serviceChart, query) => fetchRows(root, serviceChart, query, headers)
  return service.adapter
    ? await service.adapter.rows(chartName, filters, call)
    : await call(chartName, params)
}
