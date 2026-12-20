"use client"

// DA field visits: how many farm visits development agents planned and made, of
// which kinds, where, and month by month, over the last twelve months.
//
// Data comes from the DA services' visits feed, read with a service account. Every
// figure is a count; no DA, farmer or visit record reaches this dashboard.

import { useMemo } from "react"
import {
  BadgeCheck,
  CalendarClock,
  CalendarX2,
  CircleAlert,
  ClipboardList,
  Map,
  MessagesSquare,
  PawPrint,
  Percent,
  PieChart,
  Repeat,
  RotateCcw,
  Sprout,
  TrendingUp,
  Users,
  Wrench,
} from "lucide-react"
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

import { useChartGroupData } from "@/hooks/use-data"
import type { DAFilters } from "@/hooks/use-da-filters"
import { MapWhenVisible } from "@/components/lazy/map-when-visible"
import {
  BRIGHT,
  BRIGHT_SERIES,
  BRIGHT_SOFT,
  EmptyPanel,
  InlineLegend,
  ProgressRow,
  REGISTRY_COLORS,
  RegistryCard,
  RegistryDonut,
  RegistryStat,
  formatCompact,
  formatFull,
} from "@/components/registry/registry-ui"
import { toNumber } from "@/components/registry/registry-data"
import { ExportDataButton } from "@/components/registry/export-button"
import { usePreferences } from "@/components/preferences-provider"

const CHART_NAMES = ["daKpis", "daVisitTypes", "daMonthlyTrend", "daVisitsByRegion"]

// Module scope keeps the reference stable so the map's drill-down effect doesn't loop.
const DA_CHILD_CHARTS = { zones: "daVisitsByZone", woredas: "daVisitsByWoreda", kebeles: "daVisitsByKebele" }

/** The DA app's visit types, glyphed by what the DA went to do. */
const TYPE_ICONS: Record<string, React.ReactNode> = {
  "Crop Survey": <Sprout className="h-3 w-3" />,
  "Livestock Survey": <PawPrint className="h-3 w-3" />,
  Services: <Wrench className="h-3 w-3" />,
  Advisory: <MessagesSquare className="h-3 w-3" />,
  "Follow-up": <RotateCcw className="h-3 w-3" />,
}

type Row = Record<string, unknown>

export function DADashboard({ filters, onMapFilterChange }: {
  filters: DAFilters
  onMapFilterChange: (filters: { region?: string; zone?: string; woreda?: string }) => void
}) {
  const { tx, date, calendar } = usePreferences()
  const { data, loading, error } = useChartGroupData(CHART_NAMES, filters)
  const charts = data?.data || {}

  const kpis: Row = charts.daKpis?.[0] || {}
  const planned = toNumber(kpis.planned)
  const completed = toNumber(kpis.completed)
  const missed = toNumber(kpis.missed)
  const inProgress = toNumber(kpis.in_progress)
  const cancelled = toNumber(kpis.cancelled)
  const completionRate = planned > 0 ? (completed / planned) * 100 : null
  const notStarted = Math.max(0, planned - completed - inProgress - missed)

  const statusSegments = [
    { name: tx("Completed"), value: completed, color: BRIGHT.green },
    { name: tx("In progress"), value: inProgress, color: BRIGHT.blue },
    { name: tx("Not started"), value: notStarted, color: BRIGHT.sky },
    { name: tx("Missed"), value: missed, color: BRIGHT.crimson },
    { name: tx("Cancelled"), value: cancelled, color: BRIGHT.amber },
  ]

  const visitTypes = useMemo(
    () => (charts.daVisitTypes || []).map((row: Row) => ({ type: String(row.visit_type), visits: toNumber(row.total) })).sort((a, b) => b.visits - a.visits),
    [charts.daVisitTypes]
  )
  const typeMax = visitTypes[0]?.visits ?? 0

  const trend = useMemo(
    () => (charts.daMonthlyTrend || []).map((row: Row) => ({
      month: date(String(row.month)), planned: toNumber(row.planned), completed: toNumber(row.completed), missed: toNumber(row.missed),
    })),
    [charts.daMonthlyTrend, date]
  )

  const visitsByRegion = useMemo(
    () => (charts.daVisitsByRegion || []).map((row: Row) => ({ region: String(row.region), region_code: String(row.region_code), farmers: toNumber(row.farmers) })),
    [charts.daVisitsByRegion]
  )

  if (error) {
    return (
      <RegistryCard title={tx("DA Field Visits")}>
        <div className="px-4 pb-5 pt-3 text-[12px]" style={{ color: REGISTRY_COLORS.red }}>
          {tx("Failed to load DA visit data: {error}", { error })}
        </div>
      </RegistryCard>
    )
  }

  const trendSubtitle = tx("Planned and completed per month · line: missed")

  return (
    <div id="dashboard-da" className="flex h-full min-h-0 flex-col gap-3">
      {/* Band 1 — the visit plan and how it was kept */}
      <section className="grid flex-none grid-cols-2 gap-3 @[640px]:grid-cols-3 @[1180px]:grid-cols-6">
        <RegistryStat icon={<CalendarClock className="h-6 w-6" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.blue} iconColor={BRIGHT.blue}
          tint="blue" size="lg" value={formatFull(planned)} label={tx("Planned Visits")} note={tx("Last 12 months")} loading={loading} />
        <RegistryStat icon={<BadgeCheck className="h-6 w-6" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.green} iconColor={BRIGHT.green}
          tint="green" size="lg" value={formatFull(completed)} label={tx("Completed Visits")} note={tx("Visit made on the farm")} loading={loading} />
        <RegistryStat icon={<CalendarX2 className="h-6 w-6" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.red} iconColor={BRIGHT.crimson}
          tint={missed > 0 ? "red" : "green"} size="lg" value={formatFull(missed)} valueColor={missed > 0 ? BRIGHT.crimson : undefined}
          label={tx("Missed Visits")} note={tx("Not made on the planned day")} loading={loading} />
        <RegistryStat icon={<Repeat className="h-6 w-6" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.amber} iconColor={BRIGHT.amber}
          tint="amber" size="lg" value={formatFull(toNumber(kpis.rescheduled))} label={tx("Rescheduled Visits")} note={tx("Moved to another day")} loading={loading} />
        <RegistryStat icon={<Users className="h-6 w-6" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.violet} iconColor={BRIGHT.violet}
          tint="violet" size="lg" value={formatFull(toNumber(kpis.farmers_reached))} label={tx("Farmers Reached")} note={tx("Different farmers visited")} loading={loading} />
        <RegistryStat icon={<Percent className="h-6 w-6" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.teal} iconColor={BRIGHT.teal}
          tint="teal" size="lg" value={completionRate === null ? "—" : `${completionRate.toFixed(1)}%`} label={tx("Completion Rate")}
          note={tx("Completed out of planned")} loading={loading} />
      </section>

      {/* Band 2 — where visits were made, where they stand, and of which kind */}
      <section className="grid min-h-0 flex-none grid-cols-1 gap-3 @[720px]:grid-cols-2 @[860px]:grid-cols-[2.9fr_1.75fr_1.9fr]">
        <RegistryCard dense icon={<Map className="h-3 w-3" />} iconBg={BRIGHT_SOFT.green} iconColor={BRIGHT.green}
          title={tx("Visits by Location")} subtitle={tx("Completed visits · click to drill down")}
          className="flex min-h-[300px] flex-col overflow-hidden @[860px]:min-h-0" bodyClassName="relative min-h-0 flex-1">
          <MapWhenVisible fill legendPosition="overlay" className="absolute inset-0 flex flex-col" minHeight="100%" variant="registry"
            popOutTitle={tx("Visits by Location")} valueLabel={tx("completed visits")} valueFormatter={(value: number) => formatCompact(value)}
            childChartKeys={DA_CHILD_CHARTS} currentFilters={filters} onFilterChange={onMapFilterChange} farmerData={visitsByRegion} />
        </RegistryCard>

        <RegistryCard dense icon={<PieChart className="h-3 w-3" />} iconBg={BRIGHT_SOFT.violet} iconColor={BRIGHT.violet}
          title={tx("Visit Status")} subtitle={tx("Every visit in the period, planned or cancelled")}
          className="flex min-h-[220px] flex-col @[860px]:min-h-0" bodyClassName="flex min-h-0 flex-1 items-center">
          <RegistryDonut subInline ringSize={104} className="w-full" segments={statusSegments}
            centerValue={formatFull(completed)} centerLabel={tx("Completed")} totalLabel={tx("All visits")} totalValue={formatFull(statusSegments.reduce((sum, segment) => sum + segment.value, 0))} />
        </RegistryCard>

        <RegistryCard dense icon={<ClipboardList className="h-3 w-3" />} iconBg={BRIGHT_SOFT.blue} iconColor={BRIGHT.blue}
          title={tx("Visits by Type")} subtitle={tx("All visits, by purpose")}
          className="flex min-h-[220px] flex-col @[860px]:min-h-0" bodyClassName="grid min-h-0 flex-1 content-start gap-[7px] px-3 pb-2.5 pt-2">
          {visitTypes.length === 0 ? <EmptyPanel message={tx("No data for the current filters")} /> : visitTypes.map((row, index) => (
            <ProgressRow key={row.type} icon={TYPE_ICONS[row.type] || <ClipboardList className="h-3 w-3" />}
              iconColor={BRIGHT_SERIES[index % BRIGHT_SERIES.length]} color={BRIGHT_SERIES[index % BRIGHT_SERIES.length]}
              label={tx(row.type)} value={formatFull(row.visits)} percent={typeMax > 0 ? (row.visits / typeMax) * 100 : 0} barWidth="56px" />
          ))}
        </RegistryCard>
      </section>

      {/* Band 3 — the year month by month */}
      <RegistryCard dense icon={<TrendingUp className="h-3 w-3" />} iconBg={BRIGHT_SOFT.blue} iconColor={BRIGHT.blue}
        title={tx("Monthly Visit Trend")}
        subtitle={calendar === "ethiopian" ? `${trendSubtitle} · ${tx("Months are Gregorian: this service can’t group by Ethiopian month yet")}` : trendSubtitle}
        actions={<InlineLegend items={[
          { name: tx("Planned"), color: BRIGHT.blueSoft },
          { name: tx("Completed"), color: BRIGHT.greenSoft },
          { name: tx("Missed"), color: BRIGHT.crimson },
        ]} />}
        className="flex flex-col" bodyClassName="h-[220px] px-1 pb-1 pt-1">
        {trend.length === 0 ? (
          <EmptyPanel message={tx("No visits in the last 12 months")} className="px-3 pb-3" />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={trend} margin={{ top: 6, right: 10, left: 0, bottom: 0 }} barGap={2}>
              <CartesianGrid vertical={false} stroke={REGISTRY_COLORS.line2} />
              <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 9.5, fill: REGISTRY_COLORS.muted }} />
              <YAxis tickLine={false} axisLine={false} width={28} allowDecimals={false}
                tick={{ fontSize: 9.5, fill: REGISTRY_COLORS.muted }} tickFormatter={(value: number) => formatCompact(value)} />
              <Tooltip contentStyle={{ borderRadius: 10, border: `1px solid ${REGISTRY_COLORS.line}`, fontSize: 11 }}
                formatter={(value: unknown, name: unknown) => [formatFull(toNumber(value)), tx(name === "planned" ? "Planned" : name === "completed" ? "Completed" : "Missed")]} />
              <Bar dataKey="planned" fill={BRIGHT.blueSoft} radius={[3, 3, 0, 0]} maxBarSize={22} />
              <Bar dataKey="completed" fill={BRIGHT.greenSoft} radius={[3, 3, 0, 0]} maxBarSize={22} />
              <Line type="monotone" dataKey="missed" stroke={BRIGHT.crimson} strokeWidth={2}
                dot={{ r: 2, fill: REGISTRY_COLORS.card, stroke: BRIGHT.crimson, strokeWidth: 1.4 }} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </RegistryCard>

      {/* Source ribbon */}
      <div className="flex flex-none items-center gap-2 rounded-xl border px-4 py-1 text-[11px]"
        style={{ borderColor: REGISTRY_COLORS.line, background: REGISTRY_COLORS.card, color: REGISTRY_COLORS.muted }}>
        <CircleAlert className="h-4 w-4 flex-none" />
        <span className="min-w-0 flex-1 truncate">
          {tx("Counts from the DA services visit records. No DA, farmer or visit details are shown.")}
        </span>
        <ExportDataButton
          filePrefix="da-field-visits"
          captureTargetId="dashboard-da"
          csvSections={() => [
            { name: tx("Headline figures"), rows: charts.daKpis || [] },
            { name: tx("Visits by type"), rows: charts.daVisitTypes || [] },
            { name: tx("Monthly trend"), rows: charts.daMonthlyTrend || [] },
            { name: tx("Visits by region"), rows: charts.daVisitsByRegion || [] },
          ]}
        />
      </div>
    </div>
  )
}
