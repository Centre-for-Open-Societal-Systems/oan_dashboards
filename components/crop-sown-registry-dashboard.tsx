"use client"

// The Crop Sown Registry dashboard: area sown, by whom, where and of which crops, from
// the crop sown registry's dashboard API (aggregates only, read with a service account).
// Planned vs actual area, productivity and forecast show only once the API returns them.

import { useMemo } from "react"
import { MapPinned, Ruler, Sprout, Users, Wheat } from "lucide-react"
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

import { useChartGroupData } from "@/hooks/use-data"
import { MapWhenVisible } from "@/components/lazy/map-when-visible"
import {
  BarList,
  BRIGHT,
  BRIGHT_SOFT,
  DeltaChip,
  EmptyPanel,
  RankList,
  REGISTRY_COLORS,
  RegistryCard,
  RegistryDonut,
  RegistryStat,
  formatCompact,
  formatFull,
} from "@/components/registry/registry-ui"
import { type RegistryFilters, buildTrend, codeLabel, ownershipKind, toNumber, useRegistryTrend } from "@/components/registry/registry-data"
import { ExportDataButton } from "@/components/registry/export-button"
import { usePreferences } from "@/components/preferences-provider"

const CHART_NAMES = [
  "cropKpis",
  "cropAreaByCrop",
  "cropAreaByRegion",
  "cropTopWoredas",
  "cropLandTenureSplit",
  "cropTrendByMonth",
  "cropPlannedVsActual",
  "cropProductivity",
  "cropForecast",
]

// Module scope keeps the reference stable so the map's drill-down effect doesn't loop.
const CROP_CHILD_CHARTS = { zones: "cropAreaByZone", woredas: "cropAreaByWoreda", kebeles: "cropAreaByKebele" }

const TENURE_COLORS: Record<string, string> = {
  Owner: BRIGHT.green,
  Tenant: BRIGHT.amber,
  "Crop share": BRIGHT.tealSoft,
  Unknown: "var(--neutral-400)",
}

const CHART_TICK = { fontSize: 9.5, fill: REGISTRY_COLORS.muted }
const LEGEND_PROPS = {
  align: "right" as const,
  verticalAlign: "top" as const,
  height: 18,
  iconType: "circle" as const,
  iconSize: 7,
  wrapperStyle: { fontSize: 10, color: REGISTRY_COLORS.ink2 },
}
const CROP_X_AXIS = {
  dataKey: "crop",
  tickLine: false,
  axisLine: false,
  interval: 0,
  angle: -25,
  textAnchor: "end" as const,
  height: 38,
  tick: CHART_TICK,
  tickFormatter: (value: unknown) => {
    const text = String(value ?? "")
    return text.length > 12 ? `${text.slice(0, 11)}…` : text
  },
}

function yAxis(label: string) {
  return {
    tickLine: false,
    axisLine: false,
    width: 48,
    tick: CHART_TICK,
    tickFormatter: (value: number) => formatCompact(value),
    label: { value: label, angle: -90, position: "insideLeft" as const, offset: 6, style: { textAnchor: "middle" as const, fontSize: 9.5, fill: REGISTRY_COLORS.muted } },
  }
}

const measure = (value: number) => formatFull(value, 2)

type Row = Record<string, unknown>
interface Series { key: string; name: string; color?: string; bar?: boolean }

/** A bar chart of crops; series without a colour appear only in the tooltip. */
function CropChartCard({ title, subtitle, axis, data, series, header, legend = true }: {
  title: string
  subtitle: string
  /** Unit of the vertical axis. */
  axis: string
  data: Row[]
  series: Series[]
  header?: React.ReactNode
  legend?: boolean
}) {
  const bars = series.filter(item => item.color)
  return (
    <RegistryCard dense title={title} subtitle={subtitle} className="flex min-h-[260px] flex-col overflow-hidden @[1180px]:min-h-0"
      bodyClassName="flex min-h-0 flex-1 flex-col">
      {header}
      <div className="min-h-0 flex-1 px-1 pb-1 pt-1">
        <ResponsiveContainer width="100%" height="100%" minHeight={160}>
          <BarChart data={data} margin={{ top: 4, right: 10, left: 0, bottom: 0 }} barGap={2}>
            <CartesianGrid vertical={false} stroke={REGISTRY_COLORS.line2} />
            <XAxis {...CROP_X_AXIS} />
            <YAxis {...yAxis(axis)} />
            <Tooltip cursor={{ fill: REGISTRY_COLORS.g50 }} content={({ active, payload }) => {
              const row = payload?.[0]?.payload as Row | undefined
              if (!active || !row) return null
              return (
                <div className="rounded-[10px] border px-2.5 py-2 text-[11px] shadow-sm"
                  style={{ borderColor: REGISTRY_COLORS.line, background: REGISTRY_COLORS.card, color: REGISTRY_COLORS.ink }}>
                  <div className="mb-1 font-semibold">{String(row.crop)}</div>
                  <div className="grid gap-0.5">
                    {series.map(item => (
                      <div key={item.key} className="flex items-center justify-between gap-3">
                        <span className="inline-flex items-center gap-1.5" style={{ color: REGISTRY_COLORS.ink2 }}>
                          {item.color && <span className="h-2 w-2 flex-none rounded-full" style={{ background: item.color }} />}
                          {item.name}
                        </span>
                        <strong className="font-semibold">{measure(toNumber(row[item.key]))}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )
            }} />
            {legend && <Legend {...LEGEND_PROPS} />}
            {bars.map(item => <Bar key={item.key} dataKey={item.key} name={item.name} fill={item.color} radius={[2, 2, 0, 0]} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </RegistryCard>
  )
}

/** Overall productivity in quintals per hectare: harvested quantity over harvested area. */
function overallProductivity(rows: Row[]): number {
  const qty = rows.reduce((sum, row) => sum + toNumber(row.qty_harvested), 0)
  const area = rows.reduce((sum, row) => sum + toNumber(row.area_harvested), 0)
  return area > 0 ? qty / area : 0
}

export function CropSownRegistryDashboard({ filters, onMapFilterChange }: {
  filters: RegistryFilters
  onMapFilterChange: (filters: { region?: string; zone?: string; woreda?: string; kebele?: string }) => void
}) {
  const { tx, date, calendar } = usePreferences()
  const { data, loading, error } = useChartGroupData(CHART_NAMES, { ...filters })
  const charts = data?.data || {}

  const kpis: Row = charts.cropKpis?.[0] || {}
  const totalArea = toNumber(kpis.total_area)
  const ownedArea = toNumber(kpis.owned_area)
  const farmers = toNumber(kpis.farmers)
  const cropTypes = toNumber(kpis.crop_types)
  const avgPlotSize = toNumber(kpis.avg_plot_size)
  const woredasReporting = toNumber(kpis.woredas_reporting)
  const ownedShare = totalArea > 0 ? (ownedArea / totalArea) * 100 : 0

  const cropName = (row: Row) => tx(codeLabel(row.crop || row.crop_code, /^CROP_/))
  const byCrop = (chart: Row[] | undefined, columns: Record<string, string>) =>
    (chart || []).slice(0, 10).map(row => ({
      crop: cropName(row),
      ...Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, toNumber(row[column])])),
    }))

  const plannedVsActual = byCrop(charts.cropPlannedVsActual, { planned: "planned_area", sown: "sown_area", cultivated: "cultivated_area", harvested: "harvested_area" })
  const productivityRows = charts.cropProductivity || []
  const productivity = byCrop(productivityRows, { yield: "yield_per_ha", qty: "qty_harvested", area: "area_harvested" })
  const forecast = byCrop(charts.cropForecast, { forecast: "forecast_production", harvested: "harvested_quantity", planned: "planned_area" })
  const hasOutcomes = plannedVsActual.length + productivity.length + forecast.length > 0

  const trend = useRegistryTrend(charts.cropTrendByMonth)
  const recentMonths = trend.series.slice(-12)
  const timeChartData = recentMonths.map(point => ({ period: date(point.period), registered: Math.round(point.totalArea), owned: Math.round(point.ownedArea) }))
  const areaTrend = buildTrend(trend.series, "totalArea", tx, { cumulative: true })
  const farmerTrend = buildTrend(trend.series, "farmers", tx, { cumulative: true })
  const plotTrend = buildTrend(trend.series, "avgArea", tx)

  const areaByCrop = (charts.cropAreaByCrop || []).slice(0, 10).map((row: Row) => ({ name: cropName(row), value: toNumber(row.area) }))

  const areaByRegion = useMemo(
    () => (charts.cropAreaByRegion || []).map((row: Row) => ({ region: String(row.region), region_code: String(row.region_code), farmers: toNumber(row.farmers) })),
    [charts.cropAreaByRegion]
  )

  const topWoredas = (charts.cropTopWoredas || []).slice(0, 8).map((row: Row) => ({ name: String(row.woreda), value: toNumber(row.area) }))

  const tenureSegments = (charts.cropLandTenureSplit || [])
    .map((row: Row) => {
      const kind = ownershipKind(row.ownership_type_code)
      return {
        name: tx(kind ?? codeLabel(row.ownership_type)),
        value: toNumber(row.parcels),
        color: kind ? TENURE_COLORS[kind] : BRIGHT.violet,
        sub: `${formatCompact(toNumber(row.area))} ${tx("ha")}`,
      }
    })
    .filter(segment => segment.value > 0)
  const tenureParcels = tenureSegments.reduce((sum, segment) => sum + segment.value, 0)

  if (error) {
    return (
      <RegistryCard title={tx("Crop Sown Registry")}>
        <div className="px-4 pb-5 pt-3 text-[12px]" style={{ color: REGISTRY_COLORS.red }}>
          {tx("Failed to load dashboard data: {error}", { error })}
        </div>
      </RegistryCard>
    )
  }

  const monthRange = recentMonths.length ? `${date(recentMonths[0].period)} – ${date(recentMonths[recentMonths.length - 1].period)}` : ""
  const monthNote = calendar === "ethiopian" ? tx("Months are Gregorian: this service can’t group by Ethiopian month yet") : ""
  const noData = tx("No data for the current filters")

  return (
    <div className="@container">
      <div id="dashboard-crop-sown-registry" className={`flex flex-[1_0_auto] flex-col gap-3 @[1180px]:grid ${hasOutcomes
        ? "@[1180px]:grid-rows-[auto_minmax(280px,1.32fr)_minmax(215px,1fr)_minmax(240px,1fr)_auto]"
        : "@[1180px]:grid-rows-[auto_minmax(280px,1.32fr)_minmax(215px,1fr)_auto]"}`}>
        {/* Band 1 — KPI ribbon */}
        <section className="grid flex-none grid-cols-2 gap-3 @[640px]:grid-cols-3 @[1180px]:grid-cols-[1.07fr_1.08fr_0.82fr_1.04fr_0.94fr_1.05fr]">
          <RegistryStat icon={<Sprout className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.green} iconColor={BRIGHT.green} tint="green"
            value={formatCompact(totalArea)} unit={tx("ha")} label={tx("Hectares Sown")} delta={areaTrend.delta} loading={loading} />
          <RegistryStat icon={<Users className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.blue} iconColor={BRIGHT.blue} tint="blue"
            value={formatFull(farmers)} label={tx("Farmers Reporting")} delta={farmerTrend.delta} loading={loading} />
          <RegistryStat icon={<Wheat className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.orange} iconColor={BRIGHT.orange} tint="peach"
            value={formatFull(cropTypes)} label={tx("Crop Types")} note={tx("commodities")} loading={loading} />
          <RegistryStat icon={<Ruler className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.violet} iconColor={BRIGHT.violet} tint="violet"
            value={avgPlotSize.toFixed(2)} unit={tx("ha")} label={tx("Avg. Plot Size")} delta={plotTrend.delta} loading={loading} />
          <RegistryStat icon={<Sprout className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.teal} iconColor={BRIGHT.teal} tint="teal"
            value={`${ownedShare.toFixed(1)}%`} label={tx("Land Owned")} note={`${formatCompact(ownedArea)} ${tx("ha")}`} loading={loading} />
          <RegistryStat icon={<MapPinned className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.amber} iconColor={BRIGHT.amber} tint="amber"
            value={formatFull(woredasReporting)} label={tx("Woredas Reporting")} note={tx("with sown land")} loading={loading} />
        </section>

        {/* Band 2 — map, crop mix, tenure */}
        <section className="grid min-h-0 flex-none grid-cols-1 gap-3 @[720px]:grid-cols-2 @[1180px]:grid-cols-[2.6fr_1.75fr_1.55fr]">
          <RegistryCard dense title={tx("Hectares Sown by Region")}
            subtitle={loading ? tx("Loading coverage…") : tx(woredasReporting === 1 ? "1 woreda reporting · click to drill down" : "{n} woredas reporting · click to drill down", { n: formatFull(woredasReporting) })}
            className="flex min-h-[260px] flex-col overflow-hidden @[1180px]:min-h-0" bodyClassName="relative min-h-0 flex-1">
            <MapWhenVisible fill legendPosition="overlay" className="absolute inset-0 flex flex-col" minHeight="100%" variant="registry"
              popOutTitle={tx("Hectares Sown by Region")} valueLabel={tx("hectares")} valueFormatter={(value: number) => formatCompact(value)}
              childChartKeys={CROP_CHILD_CHARTS} currentFilters={filters} onFilterChange={onMapFilterChange} farmerData={areaByRegion} />
          </RegistryCard>

          <RegistryCard dense title={tx("Area Sown by Crop")} subtitle={tx("Leading commodities by hectares")}
            className="flex min-h-[220px] flex-col overflow-hidden @[1180px]:min-h-0" bodyClassName="flex min-h-0 flex-1 flex-col">
            <BarList dense items={areaByCrop} unitLabel={tx("Hectares")} emptyMessage={noData} />
          </RegistryCard>

          <RegistryCard dense title={tx("Land Tenure of Sown Plots")} subtitle={tx("Parcels by ownership type")}
            className="flex min-h-[220px] flex-col overflow-hidden @[1180px]:min-h-0" bodyClassName="flex min-h-0 flex-1 items-center">
            <RegistryDonut ringSize={96} className="w-full" segments={tenureSegments} centerValue={formatCompact(tenureParcels)}
              centerLabel={tx("Parcels")} totalLabel={tx("Total")} totalValue={tx("{n} parcels", { n: formatFull(tenureParcels) })} />
          </RegistryCard>
        </section>

        {/* Band 3 — top woredas, monthly area */}
        <section className="grid min-h-0 flex-none grid-cols-1 gap-3 @[1180px]:grid-cols-[2fr_3.9fr]">
          <RegistryCard dense title={tx("Top Producing Woredas")} className="flex min-h-[200px] flex-col overflow-hidden @[1180px]:min-h-0"
            bodyClassName="flex min-h-0 flex-1 flex-col">
            <RankList dense items={topWoredas} nameHeader={tx("Woreda")} valueHeader={tx("Hectares")} emptyMessage={noData} />
          </RegistryCard>

          <RegistryCard dense title={tx("Registered vs Owned Area by Month")} subtitle={[monthRange, monthNote].filter(Boolean).join(" · ") || undefined}
            actions={areaTrend.delta ? <DeltaChip delta={areaTrend.delta} /> : undefined}
            className="flex min-h-[220px] flex-col overflow-hidden @[1180px]:min-h-0" bodyClassName="min-h-0 flex-1 px-1 pb-1 pt-1">
            {timeChartData.length === 0 ? (
              <EmptyPanel message={tx("No registrations in range")} className="px-3 pb-3" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={timeChartData} margin={{ top: 4, right: 10, left: 0, bottom: 0 }} barGap={3}>
                  <CartesianGrid vertical={false} stroke={REGISTRY_COLORS.line2} />
                  <XAxis dataKey="period" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={20} tick={CHART_TICK} />
                  <YAxis tickLine={false} axisLine={false} width={34} allowDecimals={false} tick={CHART_TICK} tickFormatter={(value: number) => formatCompact(value)} />
                  <Tooltip cursor={{ fill: REGISTRY_COLORS.g50 }} contentStyle={{ borderRadius: 10, border: `1px solid ${REGISTRY_COLORS.line}`, fontSize: 11 }}
                    formatter={(value: unknown, name: unknown) => [`${formatFull(toNumber(value))} ${tx("ha")}`, String(name)]} />
                  <Legend {...LEGEND_PROPS} />
                  <Bar dataKey="registered" name={tx("Registered Area (ha)")} fill={BRIGHT.blue} radius={[2, 2, 0, 0]} />
                  <Bar dataKey="owned" name={tx("Owned Area (ha)")} fill={BRIGHT.amber} radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </RegistryCard>
        </section>

        {/* Band 4 — planned vs actual area, productivity, forecast: each only once the registry reports it */}
        {hasOutcomes && (
          <section className="grid min-h-0 flex-none grid-cols-1 gap-3 @[1180px]:grid-flow-col @[1180px]:auto-cols-fr">
            {plannedVsActual.length > 0 && (
              <CropChartCard title={tx("Planned vs Actual Crop Area")} subtitle={tx("Hectares by crop")} axis={tx("Hectares")} data={plannedVsActual} series={[
                { key: "planned", name: tx("Planned area (ha)"), color: BRIGHT.blue },
                { key: "sown", name: tx("Area sown (ha)"), color: BRIGHT.green },
                { key: "cultivated", name: tx("Actual cultivated area (ha)"), color: BRIGHT.amber },
                { key: "harvested", name: tx("Area harvested (ha)"), color: BRIGHT.violet },
              ]} />
            )}
            {productivity.length > 0 && (
              <CropChartCard title={tx("Productivity by Crop")} subtitle={tx("Quintals per hectare (qtl/ha)")} axis={tx("qtl/ha")} data={productivity} legend={false} series={[
                { key: "yield", name: tx("Yield (qtl/ha)"), color: BRIGHT.green },
                { key: "qty", name: tx("Harvested (qtl)") },
                { key: "area", name: tx("Area harvested (ha)") },
              ]} header={
                <div className="flex flex-none flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 pt-1">
                  <span className="text-[11px]" style={{ color: REGISTRY_COLORS.muted }}>{tx("Average Productivity")}</span>
                  <span className="text-[18px] font-bold leading-none" style={{ color: REGISTRY_COLORS.ink }}>{measure(overallProductivity(productivityRows))}</span>
                  <span className="text-[11px]" style={{ color: REGISTRY_COLORS.muted }}>{tx("quintals per hectare (qtl/ha)")}</span>
                </div>
              } />
            )}
            {forecast.length > 0 && (
              <CropChartCard title={tx("Production Forecast vs Harvested")} subtitle={tx("Quintals by crop")} axis={tx("Quintals")} data={forecast} series={[
                { key: "forecast", name: tx("Forecast production (qtl)"), color: BRIGHT.blue },
                { key: "harvested", name: tx("Harvested so far (qtl)"), color: BRIGHT.green },
                { key: "planned", name: tx("Planned area (ha)") },
              ]} />
            )}
          </section>
        )}

        {/* Source ribbon */}
        <div className="flex flex-none items-center gap-2 rounded-xl border px-4 py-1 text-[11px]"
          style={{ borderColor: REGISTRY_COLORS.line, background: REGISTRY_COLORS.card, color: REGISTRY_COLORS.muted }}>
          <Sprout className="h-3.5 w-3.5 flex-none" style={{ color: BRIGHT.green }} />
          <span className="min-w-0 flex-1 truncate">
            {tx("Figures come from the Crop Sown Registry's active records for the selected filters.")}
          </span>
          <ExportDataButton
            filePrefix="crop-sown-registry"
            captureTargetId="dashboard-crop-sown-registry"
            csvSections={() => [
              { name: tx("Headline figures"), rows: charts.cropKpis || [] },
              { name: tx("Hectares sown by region"), rows: charts.cropAreaByRegion || [] },
              { name: tx("Area sown by crop"), rows: charts.cropAreaByCrop || [] },
              { name: tx("Land tenure of sown plots"), rows: charts.cropLandTenureSplit || [] },
              { name: tx("Top producing woredas"), rows: charts.cropTopWoredas || [] },
              { name: tx("Sowing by month"), rows: charts.cropTrendByMonth || [] },
              { name: tx("Planned vs actual crop area"), rows: charts.cropPlannedVsActual || [] },
              { name: tx("Productivity by crop"), rows: charts.cropProductivity || [] },
              { name: tx("Production forecast vs harvested"), rows: charts.cropForecast || [] },
            ]}
          />
        </div>
      </div>
    </div>
  )
}
