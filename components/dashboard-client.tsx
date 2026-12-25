"use client"

import { useState } from "react"
import dynamic from "next/dynamic"
import { PreferenceMenus } from "./preference-menus"
import { usePreferences } from "./preferences-provider"
import { GlobalFiltersSidebar, type DashboardType } from "./global-filters-sidebar"
import { useDeploymentConfig } from "@/hooks/use-deployment-config"
import { EMPTY_A2C_FILTERS, applyA2CFilterChange, useA2CFilterOptions } from "@/hooks/use-a2c-filters"
import { EMPTY_GRIEVANCE_FILTERS, useGrievanceFilterOptions } from "@/hooks/use-grievance-filters"
import { EMPTY_DA_FILTERS, applyDAFilterChange, useDALocations } from "@/hooks/use-da-filters"
import { applyRegistryFilterChange, useRegistryFilterOptions } from "@/hooks/use-registry-filters"
import { EMPTY_REGISTRY_FILTERS, type RegistryFilters } from "./registry/registry-data"

const A2CDashboard = dynamic(() => import("./a2c-dashboard").then(module => module.A2CDashboard), { ssr: false })
const GrievanceDashboard = dynamic(() => import("./grievance-dashboard").then(module => module.GrievanceDashboard), { ssr: false })
const DADashboard = dynamic(() => import("./da-dashboard").then(module => module.DADashboard), { ssr: false })
const FarmerRegistryDashboard = dynamic(() => import("./farmer-registry-dashboard").then(module => module.FarmerRegistryDashboard), { ssr: false })
const CropSownRegistryDashboard = dynamic(() => import("./crop-sown-registry-dashboard").then(module => module.CropSownRegistryDashboard), { ssr: false })
const LivestockRegistryDashboard = dynamic(() => import("./livestock-registry-dashboard").then(module => module.LivestockRegistryDashboard), { ssr: false })

/** Each registry dashboard and its chart of records by status, which lists the record-status filter. */
const REGISTRIES: Partial<Record<DashboardType, { View: typeof FarmerRegistryDashboard; recordStates: string }>> = {
  "farmer-registry": { View: FarmerRegistryDashboard, recordStates: "farmersByRecordState" },
  "crop-sown-registry": { View: CropSownRegistryDashboard, recordStates: "cropByRecordState" },
  "livestock-registry": { View: LivestockRegistryDashboard, recordStates: "livestockByRecordState" },
}

export default function DashboardClient() {
  const { dashboards, reason } = useDeploymentConfig()
  const { tx } = usePreferences()
  const [selected, setSelected] = useState<DashboardType>("a2c")
  const dashboardType = dashboards.includes(selected) ? selected : dashboards[0]
  const [a2cFilters, setA2C] = useState(EMPTY_A2C_FILTERS)
  const [grievanceFilters, setGrievance] = useState(EMPTY_GRIEVANCE_FILTERS)
  const [daFilters, setDA] = useState(EMPTY_DA_FILTERS)
  const { options: a2cOptions } = useA2CFilterOptions(dashboardType === "a2c")
  const { options: grievanceOptions } = useGrievanceFilterOptions(dashboardType === "grievance")
  const daLocations = useDALocations(dashboardType === "da")
  const registry = dashboardType ? REGISTRIES[dashboardType] : undefined
  const [registryFilters, setRegistryFilters] = useState<Partial<Record<DashboardType, RegistryFilters>>>({})
  const currentRegistryFilters = (registry && registryFilters[dashboardType]) || EMPTY_REGISTRY_FILTERS
  const setRegistry = (update: (previous: RegistryFilters) => RegistryFilters) =>
    setRegistryFilters(previous => ({ ...previous, [dashboardType]: update(previous[dashboardType] ?? EMPTY_REGISTRY_FILTERS) }))
  const registryOptions = useRegistryFilterOptions(registry?.recordStates ?? null, currentRegistryFilters)
  return <main className="min-h-screen bg-[var(--page)] p-4 md:p-7">
    <header className="mb-6 flex items-start justify-between gap-4">
      <h1 className="text-2xl font-bold text-[var(--ink)]">{tx("OAN Dashboards")}</h1>
      <div className="flex items-center gap-3">
        <PreferenceMenus />
        <form method="post" action="/api/auth/logout"><button type="submit" className="rounded-lg border bg-white px-3 py-2 text-sm">{tx("Sign out")}</button></form>
      </div>
    </header>
    {!dashboardType ? <p role="status">{tx(reason === "unavailable" ? "We could not check your access just now. Try again in a moment." : reason === "no-access" ? "Your account does not have access to any dashboard. Ask an administrator to add you to the right role group, or sign out and use a different account." : "No dashboard service is configured for this environment.")}</p> :
      <div className="flex flex-col items-start gap-5 md:flex-row">
        <GlobalFiltersSidebar dashboardType={dashboardType} availableDashboards={dashboards} onDashboardChange={setSelected}
          a2cFilters={a2cFilters} a2cOptions={a2cOptions} onA2CFilterChange={(key, value) => setA2C(previous => applyA2CFilterChange(previous, key, value))}
          grievanceFilters={grievanceFilters} grievanceOptions={grievanceOptions} onGrievanceFilterChange={(key, value) => setGrievance(previous => ({ ...previous, [key]: value }))}
          daFilters={daFilters} daLocations={daLocations} onDAFilterChange={(key, value) => setDA(previous => applyDAFilterChange(previous, key, value))}
          registry={registry && { filters: currentRegistryFilters, options: registryOptions,
            onChange: (key, value) => setRegistry(previous => applyRegistryFilterChange(previous, key, value)) }} />
        <section className="min-w-0 flex-1">
          {registry ? <registry.View filters={currentRegistryFilters} onMapFilterChange={value => setRegistry(previous => ({
            ...previous, region: value.region || "all", zone: value.zone || "all", woreda: value.woreda || "all", kebele: value.kebele || "all",
          }))} /> : dashboardType === "a2c" ? <A2CDashboard filters={a2cFilters} onMapFilterChange={value => setA2C(previous => ({
            ...previous, region: value.region || "all", zone: value.zone || "all", woreda: value.woreda || "all",
          }))} /> : dashboardType === "da" ? <DADashboard filters={daFilters} onMapFilterChange={value => setDA({
            region: value.region || "all", zone: value.zone || "all", woreda: value.woreda || "all",
          })} /> : <GrievanceDashboard filters={grievanceFilters} />}
        </section>
      </div>}
  </main>
}
