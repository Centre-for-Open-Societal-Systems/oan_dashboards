"use client"

// The Livestock Registry dashboard: keepers, holdings and animals, where they are and
// how healthy, from the livestock registry's dashboard API (aggregates only, read with
// a service account).

import { useMemo } from "react"
import { Beef, Home, Layers, MapPinned, UserRound, Users } from "lucide-react"
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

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
import { type RegistryFilters, buildTrend, codeLabel, toNumber, useRegistryTrend } from "@/components/registry/registry-data"
import { ExportDataButton } from "@/components/registry/export-button"
import { usePreferences } from "@/components/preferences-provider"

const CHART_NAMES = [
  "livestockKpis",
  "livestockBySpecies",
  "livestockKeepersByRegion",
  "livestockTopWoredas",
  "herdHealthSplit",
  "livestockTrendByMonth",
]

// Module scope keeps the reference stable so the map's drill-down effect doesn't loop.
const LIVESTOCK_CHILD_CHARTS = { zones: "livestockKeepersByZone", woredas: "livestockKeepersByWoreda", kebeles: "livestockKeepersByKebele" }

const HEALTH_COLORS: Record<string, string> = {
  Healthy: BRIGHT.green,
  Sick: BRIGHT.amber,
  Quarantined: BRIGHT.violet,
  Deceased: REGISTRY_COLORS.red,
  Unknown: "var(--neutral-400)",
}

const CHART_TICK = { fontSize: 9.5, fill: REGISTRY_COLORS.muted }

type Row = Record<string, unknown>

export function LivestockRegistryDashboard({ filters, onMapFilterChange }: {
  filters: RegistryFilters
  onMapFilterChange: (filters: { region?: string; zone?: string; woreda?: string; kebele?: string }) => void
}) {
  const { tx, date, calendar } = usePreferences()
  const { data, loading, error } = useChartGroupData(CHART_NAMES, { ...filters })
  const charts = data?.data || {}

  const kpis: Row = charts.livestockKpis?.[0] || {}
  const keepers = toNumber(kpis.keepers)
  const holdings = toNumber(kpis.holdings)
  const femaleKeepers = toNumber(kpis.female_keepers)
  const animals = toNumber(kpis.animals)
  const speciesTracked = toNumber(kpis.species_tracked)
  const breedsTracked = toNumber(kpis.breeds_tracked)
  const woredasReporting = toNumber(kpis.woredas_reporting)
  const femaleShare = keepers > 0 ? (femaleKeepers / keepers) * 100 : 0

  const trend = useRegistryTrend(charts.livestockTrendByMonth)
  const keeperTrend = buildTrend(trend.series, "farmers", tx, { cumulative: true })

  const speciesItems = (charts.livestockBySpecies || []).slice(0, 7).map((row: Row) => ({ name: tx(codeLabel(row.species)), value: toNumber(row.animals) }))

  const keepersByRegion = useMemo(
    () => (charts.livestockKeepersByRegion || []).map((row: Row) => ({ region: String(row.region), region_code: String(row.region_code), farmers: toNumber(row.farmers) })),
    [charts.livestockKeepersByRegion]
  )

  const topWoredas = (charts.livestockTopWoredas || []).slice(0, 8).map((row: Row) => ({ name: String(row.woreda), value: toNumber(row.farmers) }))

  // The donut shows each share itself, so the second line carries the head count.
  const healthSegments = (charts.herdHealthSplit || [])
    .map((row: Row) => {
      const status = codeLabel(row.health_status)
      const value = toNumber(row.animals)
      return { name: tx(status), value, color: HEALTH_COLORS[status] || BRIGHT.tealSoft, sub: formatCompact(value) }
    })
    .filter(segment => segment.value > 0)
  const healthAnimals = healthSegments.reduce((sum, segment) => sum + segment.value, 0)

  // Keepers registered to date, month by month, ending at the headline count (keepers
  // registered before the months the API returns are counted in the first month).
  const registrations = useMemo(() => {
    const added = trend.series.reduce((sum, point) => sum + point.farmers, 0)
    const totals: { period: string; registered: number }[] = []
    for (const point of trend.series) {
      totals.push({ period: date(point.period), registered: (totals.at(-1)?.registered ?? Math.max(0, keepers - added)) + point.farmers })
    }
    return totals.slice(-12)
  }, [trend.series, date, keepers])

  if (error) {
    return (
      <RegistryCard title={tx("Livestock Registry")}>
        <div className="px-4 pb-5 pt-3 text-[12px]" style={{ color: REGISTRY_COLORS.red }}>
          {tx("Failed to load dashboard data: {error}", { error })}
        </div>
      </RegistryCard>
    )
  }

  const trendSubtitle = tx("Cumulative registered livestock keepers")

  return (
    <div className="@container">
      <div id="dashboard-livestock-registry"
        className="flex h-full min-h-0 flex-col gap-3 @[1180px]:grid @[1180px]:grid-rows-[auto_minmax(280px,1.32fr)_minmax(220px,1fr)_auto]">
        {/* Band 1 — KPI ribbon */}
        <section className="grid flex-none grid-cols-2 gap-3 @[640px]:grid-cols-3 @[1180px]:grid-cols-[1.11fr_0.85fr_0.92fr_1.15fr_1.05fr_1.02fr]">
          <RegistryStat icon={<Users className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.blue} iconColor={BRIGHT.blue} tint="blue"
            value={formatFull(keepers)} label={tx("Livestock Keepers")} delta={keeperTrend.delta} loading={loading} />
          <RegistryStat icon={<Home className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.green} iconColor={BRIGHT.green} tint="green"
            value={formatFull(holdings)} label={tx("Holdings")}
            note={keepers > 0 ? tx("{n} per keeper", { n: (holdings / keepers).toFixed(1) }) : undefined} loading={loading} />
          <RegistryStat icon={<Layers className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.orange} iconColor={BRIGHT.orange} tint="peach"
            value={formatFull(speciesTracked)} label={tx("Species Tracked")} note={tx("{n} breeds", { n: formatFull(breedsTracked) })} loading={loading} />
          <RegistryStat icon={<Beef className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.violet} iconColor={BRIGHT.violet} tint="violet"
            value={formatCompact(animals)} label={tx("Animals")} note={tx("head count")} loading={loading} />
          <RegistryStat icon={<UserRound className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.pink} iconColor={BRIGHT.pink} tint="pink"
            value={`${femaleShare.toFixed(1)}%`} label={tx("Women Keepers")} note={tx("{n} keepers", { n: formatFull(femaleKeepers) })} loading={loading} />
          <RegistryStat icon={<MapPinned className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.amber} iconColor={BRIGHT.amber} tint="amber"
            value={formatFull(woredasReporting)} label={tx("Woredas Reporting")} note={tx("with keepers")} loading={loading} />
        </section>

        {/* Band 2 — map, species mix, herd health */}
        <section className="grid min-h-0 flex-none grid-cols-1 gap-3 @[720px]:grid-cols-2 @[1180px]:grid-cols-[2.6fr_1.75fr_1.55fr]">
          <RegistryCard dense title={tx("Livestock Keepers by Region")}
            subtitle={loading ? tx("Loading coverage…") : tx(woredasReporting === 1 ? "1 woreda reporting · click to drill down" : "{n} woredas reporting · click to drill down", { n: formatFull(woredasReporting) })}
            className="flex min-h-[260px] flex-col overflow-hidden @[1180px]:min-h-0" bodyClassName="relative min-h-0 flex-1">
            <MapWhenVisible fill legendPosition="overlay" className="absolute inset-0 flex flex-col" minHeight="100%" variant="registry"
              popOutTitle={tx("Livestock Keepers by Region")} valueLabel={tx("keepers")} valueFormatter={(value: number) => formatCompact(value)}
              childChartKeys={LIVESTOCK_CHILD_CHARTS} currentFilters={filters} onFilterChange={onMapFilterChange} farmerData={keepersByRegion} />
          </RegistryCard>

          <RegistryCard dense title={tx("Livestock by Species")} subtitle={tx("Registered head count")}
            className="flex min-h-[220px] flex-col overflow-hidden @[1180px]:min-h-0" bodyClassName="flex min-h-0 flex-1 flex-col">
            <BarList dense items={speciesItems} unitLabel={tx("Number of animals")} formatter={value => formatCompact(value)} emptyMessage={tx("No animals registered")} />
          </RegistryCard>

          <RegistryCard dense title={tx("Herd Health")} subtitle={tx("Animals by health status")}
            className="flex min-h-[220px] flex-col overflow-hidden @[1180px]:min-h-0" bodyClassName="flex min-h-0 flex-1 items-center">
            <RegistryDonut ringSize={96} className="w-full" segments={healthSegments} centerValue={formatCompact(healthAnimals)}
              centerLabel={tx("Animals")} totalLabel={tx("Total")} totalValue={tx("{n} animals", { n: formatFull(healthAnimals) })} />
          </RegistryCard>
        </section>

        {/* Band 3 — top woredas, registrations over time */}
        <section className="grid min-h-0 flex-none grid-cols-1 gap-3 @[1180px]:grid-cols-[2fr_3.9fr]">
          <RegistryCard dense title={tx("Top Woredas")} className="flex min-h-[200px] flex-col overflow-hidden @[1180px]:min-h-0"
            bodyClassName="flex min-h-0 flex-1 flex-col">
            <RankList dense items={topWoredas} nameHeader={tx("Woreda")} valueHeader={tx("Keepers")} emptyMessage={tx("No data for the current filters")} />
          </RegistryCard>

          <RegistryCard dense title={tx("Registrations Over Time")}
            subtitle={calendar === "ethiopian" ? `${trendSubtitle} · ${tx("Months are Gregorian: this service can’t group by Ethiopian month yet")}` : trendSubtitle}
            actions={keeperTrend.delta ? <DeltaChip delta={keeperTrend.delta} /> : undefined}
            className="flex min-h-[220px] flex-col overflow-hidden @[1180px]:min-h-0" bodyClassName="min-h-0 flex-1 px-1 pb-1 pt-1">
            {registrations.length === 0 ? (
              <EmptyPanel message={tx("No registrations in range")} className="px-3 pb-3" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={registrations} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={REGISTRY_COLORS.line2} />
                  <XAxis dataKey="period" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={20} tick={CHART_TICK} />
                  <YAxis tickLine={false} axisLine={false} width={34} allowDecimals={false} tick={CHART_TICK} tickFormatter={(value: number) => formatCompact(value)} />
                  <Tooltip cursor={{ stroke: REGISTRY_COLORS.line, strokeWidth: 1 }} contentStyle={{ borderRadius: 10, border: `1px solid ${REGISTRY_COLORS.line}`, fontSize: 11 }}
                    formatter={(value: unknown) => [formatFull(toNumber(value)), tx("Registered keepers")]} />
                  <Area type="monotone" dataKey="registered" stroke={BRIGHT.blue} strokeWidth={2} fill={BRIGHT.blueSoft} fillOpacity={0.18}
                    dot={{ r: 1.8, fill: REGISTRY_COLORS.card, stroke: BRIGHT.blue, strokeWidth: 1.4 }}
                    activeDot={{ r: 3.5, fill: BRIGHT.blue, stroke: REGISTRY_COLORS.card, strokeWidth: 1.6 }} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </RegistryCard>
        </section>

        {/* Source ribbon */}
        <div className="flex flex-none items-center gap-2 rounded-xl border px-4 py-1 text-[11px]"
          style={{ borderColor: REGISTRY_COLORS.line, background: REGISTRY_COLORS.card, color: REGISTRY_COLORS.muted }}>
          <Layers className="h-3.5 w-3.5 flex-none" style={{ color: BRIGHT.teal }} />
          <span className="min-w-0 flex-1 truncate">
            {tx("Figures come from the Livestock Registry's active holdings for the selected filters; flocks and hives count every head.")}
          </span>
          <ExportDataButton
            filePrefix="livestock-registry"
            captureTargetId="dashboard-livestock-registry"
            csvSections={() => [
              { name: tx("Headline figures"), rows: charts.livestockKpis || [] },
              { name: tx("Livestock keepers by region"), rows: charts.livestockKeepersByRegion || [] },
              { name: tx("Livestock by species"), rows: charts.livestockBySpecies || [] },
              { name: tx("Herd health"), rows: charts.herdHealthSplit || [] },
              { name: tx("Top woredas"), rows: charts.livestockTopWoredas || [] },
              { name: tx("Registrations by month"), rows: charts.livestockTrendByMonth || [] },
            ]}
          />
        </div>
      </div>
    </div>
  )
}
