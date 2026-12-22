"use client"

import type { A2CFilters, A2COptions } from "@/hooks/use-a2c-filters"
import { a2cRegionOptions, a2cZoneOptions, a2cWoredaOptions } from "@/hooks/use-a2c-filters"
import type { GrievanceFilters, GrievanceOptions } from "@/hooks/use-grievance-filters"
import type { A2CLocationRow } from "@/hooks/use-a2c-filters"
import type { DAFilters } from "@/hooks/use-da-filters"
import type { RegistryFilterOptions } from "@/hooks/use-registry-filters"
import { codeLabel, type RegistryFilters } from "@/components/registry/registry-data"
import { usePreferences } from "@/components/preferences-provider"

export type DashboardType = "a2c" | "grievance" | "da" | "farmer-registry" | "crop-sown-registry" | "livestock-registry"

const DASHBOARD_NAMES: Record<DashboardType, string> = {
  a2c: "Access to Credit",
  grievance: "Grievance",
  da: "DA Field Visits",
  "farmer-registry": "Farmer Registry",
  "crop-sown-registry": "Crop Sown Registry",
  "livestock-registry": "Livestock Registry",
}

export interface RegistrySidebar {
  filters: RegistryFilters
  options: RegistryFilterOptions
  onChange: (key: keyof RegistryFilters, value: string) => void
}

function Filter({ label, value, options, onChange }: {
  label: string; value: string; options: { code: string; name: string }[]; onChange: (value: string) => void
}) {
  const { tx } = usePreferences()
  return <label className="grid gap-2 text-sm font-medium">{label}
    <select className="rounded-lg border bg-white p-2" value={value} onChange={event => onChange(event.target.value)}>
      <option value="all">{tx("All")}</option>
      {options.map(option => <option key={option.code} value={option.code}>{option.name}</option>)}
    </select>
  </label>
}

export function GlobalFiltersSidebar({ dashboardType, availableDashboards, onDashboardChange,
  a2cFilters, a2cOptions, onA2CFilterChange, grievanceFilters, grievanceOptions, onGrievanceFilterChange,
  daFilters, daLocations, onDAFilterChange, registry,
}: {
  dashboardType: DashboardType; availableDashboards: DashboardType[]; onDashboardChange: (value: DashboardType) => void
  a2cFilters: A2CFilters; a2cOptions: A2COptions; onA2CFilterChange: (key: keyof A2CFilters, value: string) => void
  grievanceFilters: GrievanceFilters; grievanceOptions: GrievanceOptions
  onGrievanceFilterChange: (key: keyof GrievanceFilters, value: string) => void
  daFilters: DAFilters; daLocations: A2CLocationRow[]; onDAFilterChange: (key: keyof DAFilters, value: string) => void
  /** Set when a registry dashboard is selected. */
  registry?: RegistrySidebar
}) {
  const { tx } = usePreferences()
  return <aside className="w-full shrink-0 space-y-5 rounded-xl border bg-white p-5 md:w-64">
    <label className="grid gap-2 text-sm font-semibold">{tx("Dashboard")}
      <select className="rounded-lg border p-2" value={dashboardType} onChange={event => onDashboardChange(event.target.value as DashboardType)}>
        {availableDashboards.map(value => <option key={value} value={value}>{tx(DASHBOARD_NAMES[value])}</option>)}
      </select>
    </label>
    {registry ? <>
      <Filter label={tx("Region")} value={registry.filters.region} options={registry.options.regions} onChange={value => registry.onChange("region", value)} />
      <Filter label={tx("Zone")} value={registry.filters.zone} options={registry.options.zones} onChange={value => registry.onChange("zone", value)} />
      <Filter label={tx("Woreda")} value={registry.filters.woreda} options={registry.options.woredas} onChange={value => registry.onChange("woreda", value)} />
      <Filter label={tx("Kebele")} value={registry.filters.kebele} options={registry.options.kebeles} onChange={value => registry.onChange("kebele", value)} />
      <Filter label={tx("Record status")} value={registry.filters.recordState}
        options={registry.options.recordStates.map(code => ({ code, name: tx(codeLabel(code)) }))} onChange={value => registry.onChange("recordState", value)} />
    </> : dashboardType === "a2c" ? <>
      <Filter label={tx("Provider")} value={a2cFilters.provider} options={a2cOptions.providers.map(item => ({ code: item.id, name: item.name }))} onChange={value => onA2CFilterChange("provider", value)} />
      <Filter label={tx("Region")} value={a2cFilters.region} options={a2cRegionOptions(a2cOptions.locations)} onChange={value => onA2CFilterChange("region", value)} />
      <Filter label={tx("Zone")} value={a2cFilters.zone} options={a2cZoneOptions(a2cOptions.locations, a2cFilters.region)} onChange={value => onA2CFilterChange("zone", value)} />
      <Filter label={tx("Woreda")} value={a2cFilters.woreda} options={a2cWoredaOptions(a2cOptions.locations, a2cFilters.region, a2cFilters.zone)} onChange={value => onA2CFilterChange("woreda", value)} />
    </> : dashboardType === "da" ? <>
      <Filter label={tx("Region")} value={daFilters.region} options={a2cRegionOptions(daLocations)} onChange={value => onDAFilterChange("region", value)} />
      <Filter label={tx("Zone")} value={daFilters.zone} options={a2cZoneOptions(daLocations, daFilters.region)} onChange={value => onDAFilterChange("zone", value)} />
      <Filter label={tx("Woreda")} value={daFilters.woreda} options={a2cWoredaOptions(daLocations, daFilters.region, daFilters.zone)} onChange={value => onDAFilterChange("woreda", value)} />
    </> : <>
      <Filter label={tx("Region")} value={grievanceFilters.region} options={grievanceOptions.regions} onChange={value => onGrievanceFilterChange("region", value)} />
      <Filter label={tx("Category")} value={grievanceFilters.category} options={grievanceOptions.categories.map(item => ({ code: item.name, name: tx(item.name) }))} onChange={value => onGrievanceFilterChange("category", value)} />
    </>}
  </aside>
}
