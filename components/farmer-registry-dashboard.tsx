"use client"

// The Farmer Registry dashboard: who is registered, where, and with what land, from
// the farmer registry's dashboard API (aggregates only, read with a service account).

import { useMemo } from "react"
import {
  AlertTriangle,
  BadgeCheck,
  Clock,
  Fingerprint,
  HandCoins,
  Home,
  Leaf,
  Ruler,
  Sprout,
  TrendingUp,
  UserRound,
  Users,
} from "lucide-react"
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

import { useChartGroupData } from "@/hooks/use-data"
import { MapWhenVisible } from "@/components/lazy/map-when-visible"
import {
  AlertRow,
  BRIGHT,
  BRIGHT_SERIES,
  BRIGHT_SOFT,
  DeltaChip,
  EmptyPanel,
  MiniColumnBars,
  MiniStat,
  ProgressRow,
  REGISTRY_COLORS,
  RegistryCard,
  RegistryDonut,
  RegistryIndicatorTile,
  RegistryStat,
  SegmentRow,
  SplitBar,
  formatCompact,
  formatFull,
} from "@/components/registry/registry-ui"
import {
  AGE_BANDS,
  type RegistryFilters,
  ageBandLabel,
  buildTrend,
  codeLabel,
  ownershipKind,
  toNumber,
  useRegistryTrend,
  useWoredaUnits,
  woredaCoverage,
} from "@/components/registry/registry-data"
import { ExportDataButton } from "@/components/registry/export-button"
import { usePreferences } from "@/components/preferences-provider"

const CHART_NAMES = [
  "farmerKpis",
  "farmersByRegion",
  "farmersByType",
  "farmersByAgeAndGender",
  "farmersByEducation",
  "farmersByPsnpStatus",
  "farmersByImportStatus",
  "farmersByFarmerId",
  "farmersByRecordState",
  "landTenureSplit",
  "registryTrendByMonth",
  "farmersByWoreda",
]

const TENURE_COLORS: Record<string, string> = {
  Owner: BRIGHT.green,
  Tenant: BRIGHT.amber,
  "Crop share": BRIGHT.tealSoft,
  Unknown: "var(--neutral-400)",
}

// Statuses of the registry's approval workflow. A registry that records only
// active/inactive states has no approvals to report, so those panels are hidden.
const OPEN_STATES = ["pending", "under_review", "draft"]
const APPROVAL_STATES = new Set(["approved", "rejected", ...OPEN_STATES])

type Row = Record<string, unknown>

export function FarmerRegistryDashboard({ filters, onMapFilterChange }: {
  filters: RegistryFilters
  onMapFilterChange: (filters: { region?: string; zone?: string; woreda?: string; kebele?: string }) => void
}) {
  const { tx, date, calendar } = usePreferences()
  const { data, loading, error } = useChartGroupData(CHART_NAMES, { ...filters })
  const charts = data?.data || {}

  const kpis: Row = charts.farmerKpis?.[0] || {}
  const totalFarmers = toNumber(kpis.total_farmers)
  const femaleFarmers = toNumber(kpis.female_farmers)
  const maleFarmers = toNumber(kpis.male_farmers)
  const householdHeads = toNumber(kpis.household_heads)
  const landSize = toNumber(kpis.total_land_size)
  const avgFarmSize = toNumber(kpis.avg_farm_size)
  const landOwners = toNumber(kpis.farmers_with_owned_land)
  const farmersWithId = toNumber(kpis.farmers_with_id)

  const share = (value: number) => (totalFarmers > 0 ? (value / totalFarmers) * 100 : 0)
  const percent = (value: number, digits = 1) => `${share(value).toFixed(digits)}%`

  const trend = useRegistryTrend(charts.registryTrendByMonth)
  const farmerTrend = buildTrend(trend.series, "farmers", tx, { cumulative: true })
  const areaTrend = buildTrend(trend.series, "totalArea", tx, { cumulative: true })
  const plotTrend = buildTrend(trend.series, "avgArea", tx)

  const trendData = useMemo(
    () => trend.series.slice(-24).map(point => ({ period: date(point.period), farmers: Math.round(point.farmers) })),
    [trend.series, date]
  )
  const latestMonth = trend.series.at(-1)

  const typeSegments = useMemo(
    () => (charts.farmersByType || [])
      .map((row: Row, index: number) => {
        const value = toNumber(row.farmers)
        return { name: tx(codeLabel(row.farming_type)), value, sub: formatCompact(value), color: BRIGHT_SERIES[index % BRIGHT_SERIES.length] }
      })
      .filter(segment => segment.value > 0),
    [charts.farmersByType, tx]
  )

  // One row per region code: the registry may spell a region two ways (Oromia, Oromiya).
  const farmersByRegion = useMemo(() => {
    const byCode = new Map<string, { region: string; region_code: string; farmers: number }>()
    for (const row of charts.farmersByRegion || []) {
      const code = String(row.region_code || row.region)
      const entry = byCode.get(code) ?? { region: String(row.region), region_code: code, farmers: 0 }
      entry.farmers += toNumber(row.farmers)
      byCode.set(code, entry)
    }
    return [...byCode.values()]
  }, [charts.farmersByRegion])

  const topRegionBars = [...farmersByRegion]
    .sort((a, b) => b.farmers - a.farmers)
    .slice(0, 6)
    .map(row => ({ id: row.region_code || row.region, name: row.region.replace(/ Ethiopia( People)?/g, ""), percent: share(row.farmers) }))

  const ageTotals = useMemo(() => {
    const totals = new Map<string, number>()
    for (const row of charts.farmersByAgeAndGender || []) {
      const group = String(row.age_group || "UNKNOWN")
      totals.set(group, (totals.get(group) || 0) + toNumber(row.farmers))
    }
    return totals
  }, [charts.farmersByAgeAndGender])
  const ageRows = AGE_BANDS.filter(group => (ageTotals.get(group) || 0) > 0).map(group => ({
    name: group === "UNKNOWN" ? tx("Unknown") : tx("{band} years", { band: tx(ageBandLabel(group)) }),
    value: ageTotals.get(group) || 0,
  }))
  const youthFarmers = ageTotals.get("UNDER_25") || 0
  const elderlyFarmers = ageTotals.get("65_PLUS") || 0

  const educationRows = (charts.farmersByEducation || [])
    .map((row: Row) => ({ name: tx(codeLabel(row.education)), value: toNumber(row.farmers) }))
    .filter(row => row.value > 0)
    .slice(0, 6)

  const tenureSegments = (charts.landTenureSplit || [])
    .map((row: Row) => {
      const kind = ownershipKind(row.ownership_type)
      return {
        name: tx(kind ?? codeLabel(row.ownership_type)),
        value: toNumber(row.parcels),
        area: toNumber(row.area),
        color: kind ? TENURE_COLORS[kind] : REGISTRY_COLORS.indigo,
      }
    })
    .filter(segment => segment.value > 0)
  const tenureParcels = tenureSegments.reduce((sum, segment) => sum + segment.value, 0)
  const tenureArea = tenureSegments.reduce((sum, segment) => sum + segment.area, 0)

  const states = new Map<string, number>(
    (charts.farmersByRecordState || []).map((row: Row) => [String(row.record_state || "unknown").toLowerCase(), toNumber(row.farmers)])
  )
  const hasApprovals = [...states.keys()].some(state => APPROVAL_STATES.has(state))
  const approved = states.get("approved") || 0
  const rejected = states.get("rejected") || 0
  const open = OPEN_STATES.reduce((sum, state) => sum + (states.get(state) || 0), 0)

  const woredaUnits = useWoredaUnits()
  const { total: woredasTotal, covered: woredasCovered } = useMemo(
    () => woredaCoverage(woredaUnits, filters, charts.farmersByWoreda),
    [woredaUnits, filters, charts.farmersByWoreda]
  )
  const coveragePercent = woredasTotal > 0 ? (woredasCovered / woredasTotal) * 100 : 0

  const farmersWhere = (chart: Row[] | undefined, column: string, match: (value: string) => boolean) =>
    toNumber(chart?.find(row => match(String(row[column]).toLowerCase()))?.farmers)
  const psnpUsers = farmersWhere(charts.farmersByPsnpStatus, "psnp_status", value => value.includes("psnp user"))
  const importedFarmers = farmersWhere(charts.farmersByImportStatus, "import_status", value => value === "imported")
  const withFarmerId = farmersWhere(charts.farmersByFarmerId, "id_status", value => value.startsWith("with"))

  if (error) {
    return (
      <RegistryCard title={tx("Farmer Registry")}>
        <div className="px-4 pb-5 pt-3 text-[12px]" style={{ color: REGISTRY_COLORS.red }}>
          {tx("Failed to load dashboard data: {error}", { error })}
        </div>
      </RegistryCard>
    )
  }

  const trendSubtitle = tx("Farmers registered per month")
  const indicators = [
    hasApprovals && { icon: <BadgeCheck className="h-3.5 w-3.5" />, bg: BRIGHT_SOFT.green, color: BRIGHT.green, value: percent(approved), label: tx("Approved records") },
    { icon: <Fingerprint className="h-3.5 w-3.5" />, bg: BRIGHT_SOFT.teal, color: BRIGHT.teal, value: percent(farmersWithId), label: tx("With national ID") },
    { icon: <UserRound className="h-3.5 w-3.5" />, bg: BRIGHT_SOFT.blue, color: BRIGHT.blue, value: percent(withFarmerId), label: tx("With farmer ID") },
    { icon: <Sprout className="h-3.5 w-3.5" />, bg: BRIGHT_SOFT.amber, color: BRIGHT.amber, value: percent(importedFarmers), label: tx("Imported records") },
  ].filter(item => item !== false)

  return (
    <div className="@container">
      <div id="dashboard-farmer-registry"
        className="flex h-full min-h-0 flex-col gap-3 @[1180px]:grid @[1180px]:grid-rows-[auto_minmax(0,215fr)_minmax(0,180fr)_minmax(0,92fr)_auto]">
        {/* Band 1 — KPI ribbon */}
        <section className="grid flex-none grid-cols-2 gap-3 @[640px]:grid-cols-3 @[1180px]:grid-cols-[1.4fr_1.26fr_1.4fr_1.18fr_1.18fr_1.38fr]">
          <RegistryStat icon={<Users className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.blue} iconColor={BRIGHT.blue} tint="blue"
            value={formatFull(totalFarmers)} label={tx("Registered Farmers")} delta={farmerTrend.delta} loading={loading} />
          <RegistryStat icon={<Home className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.green} iconColor={BRIGHT.green} tint="green"
            value={formatFull(householdHeads)} label={tx("Household Heads")} note={tx("{share} of farmers", { share: percent(householdHeads) })} loading={loading} />
          <RegistryStat icon={<Sprout className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.orange} iconColor={BRIGHT.orange} tint="peach"
            value={formatCompact(landSize)} unit={tx("ha")} label={tx("Land Registered")} delta={areaTrend.delta} loading={loading} />
          <RegistryStat icon={<UserRound className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.violet} iconColor={BRIGHT.violet} tint="violet"
            value={percent(femaleFarmers)} label={tx("Women")} note={tx("{n} farmers", { n: formatFull(femaleFarmers) })} loading={loading} />
          <RegistryStat icon={<HandCoins className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.teal} iconColor={BRIGHT.teal} tint="teal"
            value={percent(landOwners)} label={tx("Land Owners")} note={tx("{n} farmers", { n: formatFull(landOwners) })} loading={loading} />
          <RegistryStat icon={<Ruler className="h-7 w-7" strokeWidth={2.5} />} iconBg={BRIGHT_SOFT.amber} iconColor={BRIGHT.amber} tint="amber"
            value={avgFarmSize.toFixed(2)} unit={tx("ha")} label={tx("Average Farm Size")} delta={plotTrend.delta} loading={loading} />
        </section>

        {/* Band 2 — map, snapshot, trend, group insights */}
        <section className="grid min-h-0 flex-none grid-cols-1 gap-3 @[720px]:grid-cols-2 @[1180px]:grid-cols-[3.05fr_1.9fr_1.9fr_1.55fr]">
          <RegistryCard dense title={tx("Farmers by Region")} subtitle={tx("Click a region to drill down")}
            className="flex min-h-[300px] flex-col overflow-hidden @[1180px]:min-h-0" bodyClassName="relative min-h-0 flex-1">
            <MapWhenVisible fill legendPosition="overlay" className="absolute inset-0 flex flex-col" minHeight="100%" variant="registry"
              popOutTitle={tx("Farmers by Region")} valueLabel={tx("farmers")} valueFormatter={(value: number) => formatCompact(value)}
              currentFilters={filters} onFilterChange={onMapFilterChange} farmerData={farmersByRegion} />
          </RegistryCard>

          <RegistryCard dense title={tx("Registry Snapshot")} subtitle={tx("Farmers by farming type")}
            className="flex min-h-[220px] flex-col @[1180px]:min-h-0" bodyClassName="flex min-h-0 flex-1 items-center">
            <RegistryDonut subInline ringSize={112} className="w-full" segments={typeSegments}
              centerValue={formatCompact(totalFarmers)} centerLabel={tx("Farmers")} totalLabel={tx("Total")} totalValue={formatFull(totalFarmers)} />
          </RegistryCard>

          <RegistryCard dense title={tx("Registration Trend")}
            subtitle={calendar === "ethiopian" ? `${trendSubtitle} · ${tx("Months are Gregorian: this service can’t group by Ethiopian month yet")}` : trendSubtitle}
            actions={farmerTrend.delta ? <DeltaChip delta={farmerTrend.delta} /> : undefined}
            className="flex min-h-[220px] flex-col @[1180px]:min-h-0" bodyClassName="min-h-0 flex-1 px-1 pb-1 pt-1">
            {trendData.length === 0 ? (
              <EmptyPanel message={tx("No registrations in range")} className="px-3 pb-3" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 6, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={REGISTRY_COLORS.line2} />
                  <XAxis dataKey="period" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={28}
                    tick={{ fontSize: 9.5, fill: REGISTRY_COLORS.muted }} />
                  <YAxis tickLine={false} axisLine={false} width={34} allowDecimals={false}
                    tick={{ fontSize: 9.5, fill: REGISTRY_COLORS.muted }} tickFormatter={(value: number) => formatCompact(value)} />
                  <Tooltip contentStyle={{ borderRadius: 10, border: `1px solid ${REGISTRY_COLORS.line}`, fontSize: 11 }}
                    formatter={(value: unknown) => [tx("{n} farmers", { n: formatFull(toNumber(value)) }), tx("Registered")]} />
                  <Area type="monotone" dataKey="farmers" stroke={BRIGHT.blue} strokeWidth={2} fill={BRIGHT.blueSoft} fillOpacity={0.18}
                    dot={{ r: 1.8, fill: REGISTRY_COLORS.card, stroke: BRIGHT.blue, strokeWidth: 1.4 }}
                    activeDot={{ r: 3.5, fill: BRIGHT.blue, stroke: REGISTRY_COLORS.card, strokeWidth: 1.6 }} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </RegistryCard>

          <RegistryCard dense title={tx("Farmer Group Insights")} className="flex min-h-0 flex-col"
            bodyClassName="grid min-h-0 flex-1 content-start gap-[10px] px-3 pb-2.5 pt-2">
            <SegmentRow icon={<UserRound className="h-3.5 w-3.5" />} iconBg={BRIGHT_SOFT.pink} iconColor={BRIGHT.pink}
              label={tx("Female farmers")} value={formatFull(femaleFarmers)} share={`(${percent(femaleFarmers)})`} />
            <SegmentRow icon={<Home className="h-3.5 w-3.5" />} iconBg={BRIGHT_SOFT.violet} iconColor={BRIGHT.violet}
              label={tx("Household heads")} value={formatFull(householdHeads)} share={`(${percent(householdHeads)})`} />
            <SegmentRow icon={<Users className="h-3.5 w-3.5" />} iconBg={BRIGHT_SOFT.blue} iconColor={BRIGHT.blue}
              label={tx("Youth farmers (under 25)")} value={formatFull(youthFarmers)} share={`(${percent(youthFarmers)})`} />
            <SegmentRow icon={<Leaf className="h-3.5 w-3.5" />} iconBg={BRIGHT_SOFT.teal} iconColor={BRIGHT.teal}
              label={tx("Farmers aged 65+")} value={formatFull(elderlyFarmers)} share={`(${percent(elderlyFarmers)})`} />
            <SegmentRow icon={<HandCoins className="h-3.5 w-3.5" />} iconBg={BRIGHT_SOFT.amber} iconColor={BRIGHT.amber}
              label={tx("PSNP participants")} value={formatFull(psnpUsers)} share={`(${percent(psnpUsers)})`} />
          </RegistryCard>
        </section>

        {/* Band 3 — farm profile, coverage, demography, land, alerts */}
        <section className="grid min-h-0 flex-none grid-cols-1 gap-3 @[720px]:grid-cols-2 @[1180px]:grid-cols-[1.78fr_2.01fr_1.41fr_1.23fr_1.7fr]">
          <RegistryCard dense title={tx("Farm Profile")} className="flex min-h-0 flex-col" bodyClassName="flex min-h-0 flex-1 flex-col gap-2 px-3 pb-2.5 pt-2">
            <div className="grid grid-cols-3 gap-1.5">
              <MiniStat value={avgFarmSize.toFixed(2)} unit={tx("ha")} label={tx("Avg. farm size")} />
              <MiniStat value={percent(landOwners, 0)} label={tx("Land owners")} />
              <MiniStat value={percent(femaleFarmers, 0)} label={tx("Female")} />
            </div>
            <div className="grid flex-1 content-start gap-[9px]">
              <ProgressRow icon={<Home className="h-3 w-3" />} label={tx("Farmers heading a household")}
                value={percent(householdHeads, 0)} percent={share(householdHeads)} color={BRIGHT.blueSoft} />
              <ProgressRow icon={<Users className="h-3 w-3" />} label={tx("Youth farmers (under 25)")}
                value={percent(youthFarmers, 0)} percent={share(youthFarmers)} color={BRIGHT.tealSoft} />
              <ProgressRow icon={<HandCoins className="h-3 w-3" />} label={tx("PSNP participants")}
                value={percent(psnpUsers, 0)} percent={share(psnpUsers)} color={BRIGHT.violet} />
              <ProgressRow icon={<Leaf className="h-3 w-3" />} label={tx("Farmers aged 65+")}
                value={percent(elderlyFarmers, 0)} percent={share(elderlyFarmers)} color={BRIGHT.amber} />
            </div>
          </RegistryCard>

          <RegistryCard dense title={tx("Geographic Coverage")} subtitle={tx("Woredas reached by the registry")}
            className="flex min-h-0 flex-col" bodyClassName="flex min-h-0 flex-1 flex-col gap-1 px-1 pb-2.5 pt-0">
            {woredasTotal === 0 ? (
              <EmptyPanel message={tx("No coverage data")} />
            ) : (
              <>
                <RegistryDonut subInline ringSize={96} className="flex-none gap-3 px-2 pb-1 pt-1"
                  segments={[
                    { name: tx("Covered woredas"), value: woredasCovered, sub: formatFull(woredasCovered), color: BRIGHT.teal },
                    { name: tx("Not covered"), value: woredasTotal - woredasCovered, sub: formatFull(woredasTotal - woredasCovered), color: BRIGHT.red },
                  ]}
                  centerValue={`${coveragePercent.toFixed(1)}%`} centerLabel={tx("Coverage")} totalLabel={tx("Woredas")} totalValue={formatFull(woredasTotal)} />
                <div className="flex min-h-[68px] flex-1 flex-col gap-1 px-2 pt-0.5">
                  <span className="text-[11px]" style={{ color: REGISTRY_COLORS.muted }}>{tx("Share of farmers by leading region")}</span>
                  <MiniColumnBars items={topRegionBars} color={BRIGHT.teal} />
                </div>
              </>
            )}
          </RegistryCard>

          <RegistryCard dense title={tx("Demographic Profile")} className="flex min-h-0 flex-col" bodyClassName="flex min-h-0 flex-1 flex-col gap-2 px-3 pb-2.5 pt-2">
            <SplitBar segments={[
              { name: tx("Male"), value: maleFarmers, color: BRIGHT.blue },
              { name: tx("Female"), value: femaleFarmers, color: BRIGHT.pink },
              { name: tx("Unknown"), value: Math.max(0, totalFarmers - maleFarmers - femaleFarmers), color: "var(--neutral-300)" },
            ].filter(segment => segment.value > 0)} />
            {ageRows.length === 0 ? (
              <EmptyPanel message={tx("No age data")} />
            ) : (
              <div className="grid flex-1 content-start gap-[9px]">
                {ageRows.map(row => (
                  <ProgressRow key={row.name} label={row.name} value={percent(row.value)} percent={share(row.value)} color={BRIGHT.blueSoft} barWidth="46px" />
                ))}
              </div>
            )}
          </RegistryCard>

          <RegistryCard dense title={tx("Land Tenure")} className="flex min-h-0 flex-col" bodyClassName="flex min-h-0 flex-1 flex-col gap-2 px-3 pb-2.5 pt-1.5">
            {tenureSegments.length === 0 ? (
              <EmptyPanel message={tx("No land records")} />
            ) : (
              <>
                <div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[20px] font-bold leading-none" style={{ color: REGISTRY_COLORS.ink }}>{formatCompact(tenureArea)}</span>
                    <span className="text-[11px] font-semibold" style={{ color: REGISTRY_COLORS.ink2 }}>{tx("ha")}</span>
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: REGISTRY_COLORS.muted }}>
                    {tx("{n} parcels registered", { n: formatFull(tenureParcels) })}
                  </div>
                </div>
                <div className="grid flex-1 content-start gap-[9px]">
                  {tenureSegments.map(segment => (
                    <ProgressRow key={segment.name} label={segment.name} value={formatCompact(segment.value)}
                      percent={tenureParcels > 0 ? (segment.value / tenureParcels) * 100 : 0} color={segment.color} barWidth="40px" />
                  ))}
                </div>
              </>
            )}
          </RegistryCard>

          <RegistryCard dense title={tx("Alerts & Notifications")} className="flex min-h-0 flex-col" bodyClassName="grid min-h-0 flex-1 content-start gap-2.5 px-3 pb-2.5 pt-2">
            {hasApprovals && <>
              <AlertRow icon={<Clock className="h-3.5 w-3.5" />} tone="warning" title={tx("Records awaiting approval")}
                detail={tx("{n} profiles are pending, in review or still draft.", { n: formatFull(open) })} context={percent(open)} />
              <AlertRow icon={<AlertTriangle className="h-3.5 w-3.5" />} tone="danger" title={tx("Rejected records")}
                detail={tx("{n} profiles need correction before approval.", { n: formatFull(rejected) })} context={percent(rejected)} />
            </>}
            <AlertRow icon={<Fingerprint className="h-3.5 w-3.5" />} tone="info" title={tx("Missing national ID")}
              detail={tx("{n} profiles have no national ID linked.", { n: formatFull(Math.max(0, totalFarmers - farmersWithId)) })}
              context={`${(100 - share(farmersWithId)).toFixed(1)}%`} />
            <AlertRow icon={<TrendingUp className="h-3.5 w-3.5" />} tone="info" title={tx("Latest registrations")}
              detail={tx("{n} farmers registered in the most recent month.", { n: formatFull(Math.round(latestMonth?.farmers || 0)) })}
              context={latestMonth ? date(latestMonth.period) : "—"} />
          </RegistryCard>
        </section>

        {/* Band 4 — education, key indicators */}
        <section className="grid min-h-0 flex-none grid-cols-1 gap-3 @[720px]:grid-cols-2 @[1180px]:grid-cols-[1fr_1fr]">
          <RegistryCard dense title={tx("Education Profile")} className="flex min-h-0 flex-col overflow-hidden"
            bodyClassName="grid min-h-0 flex-1 content-start gap-[4px] px-3 pb-1.5 pt-1">
            {educationRows.length === 0 ? (
              <EmptyPanel message={tx("No education data")} />
            ) : educationRows.map((row, index) => (
              <ProgressRow key={row.name} label={row.name} value={percent(row.value)} percent={share(row.value)}
                color={BRIGHT_SERIES[index % BRIGHT_SERIES.length]} barWidth="96px" />
            ))}
          </RegistryCard>

          <RegistryCard dense title={tx("Key Indicators")} className="flex min-h-0 flex-col"
            bodyClassName={`grid min-h-0 flex-1 ${indicators.length === 4 ? "grid-cols-2" : "grid-cols-3"} content-center gap-1.5 px-3 pb-2.5 pt-1.5`}>
            {indicators.map(item => (
              <RegistryIndicatorTile key={item.label} icon={item.icon} iconBg={item.bg} iconColor={item.color} value={item.value} label={item.label} />
            ))}
          </RegistryCard>
        </section>

        {/* Goal ribbon */}
        <div className="flex flex-none items-center gap-2 rounded-xl border px-4 py-1 text-[11px]"
          style={{ borderColor: REGISTRY_COLORS.line, background: REGISTRY_COLORS.g100, color: REGISTRY_COLORS.g900 }}>
          <strong className="font-semibold">{tx("Our Goal:")}</strong>
          <span className="min-w-0 flex-1 truncate">
            {tx("Every farmer registered, every hectare mapped — one trusted farmer profile for inclusive agricultural services in Ethiopia.")}
          </span>
          <Leaf className="h-4 w-4 flex-none" style={{ color: REGISTRY_COLORS.g700 }} />
          <ExportDataButton
            filePrefix="farmer-registry"
            captureTargetId="dashboard-farmer-registry"
            csvSections={() => [
              { name: tx("Headline figures"), rows: charts.farmerKpis || [] },
              { name: tx("Farmers by region"), rows: charts.farmersByRegion || [] },
              { name: tx("Farmers by type"), rows: charts.farmersByType || [] },
              { name: tx("Farmers by age and gender"), rows: charts.farmersByAgeAndGender || [] },
              { name: tx("Farmers by education"), rows: charts.farmersByEducation || [] },
              { name: tx("Farmers by farmer ID"), rows: charts.farmersByFarmerId || [] },
              { name: tx("Farmers by record status"), rows: charts.farmersByRecordState || [] },
              { name: tx("Land tenure"), rows: charts.landTenureSplit || [] },
              { name: tx("Farmers by woreda"), rows: charts.farmersByWoreda || [] },
              { name: tx("Registrations by month"), rows: charts.registryTrendByMonth || [] },
            ]}
          />
        </div>
      </div>
    </div>
  )
}
