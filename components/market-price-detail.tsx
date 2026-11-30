"use client"

// Market Prices -> "View": one commodity at one market (Figma: "White Teff · Adama").
//
// - KPI cards: latest validated NMIS price per tier, plus the last DMLP sale.
// - Price history: the newest validated NMIS price in each of the last 8 weeks.
//   NMIS only answers one collection date per request, so the chart asks for
//   each of the last 56 days and fills in as answers arrive.
// - "Commodity" view: cards, history chart and the same commodity at other markets.
// - "Market" view: every commodity at every market in this market's region.
// Both tables use the list already loaded; no extra NMIS calls.
//
// NMIS markets carry no coordinates, so "Distance from ..." can't be computed
// and shows "—". DMLP has no data source yet (see useDmlpSales).

import { useEffect, useMemo, useState } from "react"
import { format, parseISO } from "date-fns"
import {
  ArrowLeft,
  BadgePercent,
  CalendarClock,
  Loader2,
  Search,
  ShoppingBag,
  Tag,
} from "lucide-react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

import {
  ALL,
  AdvancedFiltersSheet,
  C,
  ChangeCell,
  ColumnFilter,
  countBy,
  KpiCard,
  Pagination,
  TIER_LABELS,
  formatNumber,
  formatRange,
  isoDay,
  longDay,
  nmis,
  readPrices,
  shortDay,
  tierRange,
  titleCase,
  unitLabel,
  useDmlpSales,
  type AdvancedFilters,
  type Commodity,
  type Market,
  type Range,
  type Snapshot,
  type Tier,
  type Tiers,
} from "@/components/market-prices-shared"

/** Chart series colours (validated pair: NMIS green vs DMLP amber). */
const SERIES = { nmis: "#1E8E4E", dmlp: "#D99A1E" }
const HISTORY_DAYS = 56
const PAGE_SIZE = 10

type View = "commodity" | "market"
type Record = { date: string; tiers: Tiers | null; range: Range | null }

type OtherRow = {
  key: string
  commodity: Commodity
  market: Market
  status: "priced" | "none" | "pending"
  date: string | null
  range: Range | null
  pct: number | null
  dmlp: number | null
}

export function MarketPriceDetail({
  snapshot,
  commodityId,
  marketId,
  tier,
  checkedCount,
  onBack,
  onSelect,
}: {
  snapshot: Snapshot
  commodityId: number
  marketId: number
  /** Price tier chosen on the list (crops only). */
  tier: Tier
  /** How many commodity x market pairs the list loader has checked so far. */
  checkedCount: number
  onBack: () => void
  onSelect: (commodityId: number, marketId: number) => void
}) {
  const dmlp = useDmlpSales()
  const commodity = snapshot.commodities.find((c) => c.id === commodityId)
  const market = snapshot.markets.find((m) => m.id === marketId)
  const latest = snapshot.prices.find((p) => p.commodityId === commodityId && p.marketId === marketId)
  const livestock = commodity?.type === "livestock"
  const unit = commodity ? unitLabel(commodity.unit) : ""

  const [view, setView] = useState<View>("commodity")
  const history = usePriceHistory(commodityId, marketId, commodity?.type ?? "crop", latest)

  if (!commodity || !market) {
    return (
      <div className="p-8 text-center text-[13px]" style={{ color: C.muted }}>
        This commodity or market is no longer listed by NMIS.{" "}
        <button onClick={onBack} className="font-medium underline" style={{ color: C.primary }}>
          Back to Market Prices
        </button>
      </div>
    )
  }

  const priceOf = (t: Tier) => (latest ? (livestock ? latest.range : tierRange(latest.tiers, t)) : null)
  const note = (r: Range | null) => (r && latest ? `${unit} · ${shortDay(latest.date)}` : latest ? "No price on this tier" : "No validated price")
  const lastSale = dmlp.priceFor(commodityId, marketId)

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-4 rounded-xl bg-white px-4 py-5 @[860px]:px-8">
        {/* Back + title + view switch */}
        <header className="flex flex-col gap-3">
          <button
            onClick={onBack}
            className="inline-flex w-fit items-center gap-2 rounded-md text-[14px] font-normal transition-opacity hover:opacity-70"
            style={{ color: C.ink }}
          >
            <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={2} />
            Back
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="min-w-0 text-[17px] font-semibold leading-tight" style={{ color: C.ink }}>
              {commodity.name} · {market.name}
            </h1>
            <div
              className="ml-auto inline-flex rounded-lg border p-1"
              style={{ borderColor: C.primaryBorder }}
              role="tablist"
              aria-label="Compare by"
            >
              {(["commodity", "market"] as const).map((v) => (
                <button
                  key={v}
                  role="tab"
                  aria-selected={view === v}
                  onClick={() => setView(v)}
                  className="h-8 min-w-[96px] rounded-md px-4 text-[13px] font-medium transition-colors"
                  style={view === v ? { background: C.primary, color: "#fff" } : { color: C.ink2 }}
                >
                  {titleCase(v)}
                </button>
              ))}
            </div>
          </div>
        </header>

        {view === "market" ? (
          <RegionPricesTable
            snapshot={snapshot}
            commodity={commodity}
            market={market}
            tier={tier}
            checkedCount={checkedCount}
            onSelect={onSelect}
          />
        ) : (
          <>
          {/* KPI cards */}
          <section className="grid grid-cols-1 gap-3 @[560px]:grid-cols-2 @[1000px]:grid-cols-4">
            {livestock ? (
              <KpiCard
                tone="green"
                title="NMIS price per head"
                value={priceOf("producer") ? formatNumber(priceOf("producer")!.mid) : "—"}
                note={note(priceOf("producer"))}
                icon={<Tag className="h-5 w-5" />}
              />
            ) : (
              <>
                <KpiCard
                  tone="green"
                  title="NMIS producer price"
                  value={priceOf("producer") ? formatNumber(priceOf("producer")!.mid) : "—"}
                  note={note(priceOf("producer"))}
                  icon={<Tag className="h-5 w-5" />}
                />
                <KpiCard
                  tone="blue"
                  title="Wholesale"
                  value={priceOf("wholesale") ? formatNumber(priceOf("wholesale")!.mid) : "—"}
                  note={note(priceOf("wholesale"))}
                  icon={<BadgePercent className="h-5 w-5" />}
                />
                <KpiCard
                  tone="orange"
                  title="Retail"
                  value={priceOf("retail") ? formatNumber(priceOf("retail")!.mid) : "—"}
                  note={note(priceOf("retail"))}
                  icon={<ShoppingBag className="h-5 w-5" />}
                />
              </>
            )}
            <KpiCard
              tone="purple"
              title="Last DMLP sale"
              value={lastSale !== null ? formatNumber(lastSale) : "—"}
              note={dmlp.connected ? unit : "DMLP feed not connected"}
              icon={<CalendarClock className="h-5 w-5" />}
            />
          </section>

          <PriceHistoryChart
            history={history}
            tier={livestock ? null : tier}
            unit={unit}
            dmlpConnected={dmlp.connected}
          />

          <OtherPricesTable
            view={view}
            snapshot={snapshot}
            commodity={commodity}
            market={market}
            tier={tier}
            checkedCount={checkedCount}
            onSelect={onSelect}
          />
          </>
        )}
      </div>
    </div>
  )
}

// ------------------------------------------------------------- price history

/**
 * Validated NMIS records for one pair over the last 56 days. Starts from the
 * records the list already has (latest and W-1) and asks NMIS for each day.
 */
function usePriceHistory(
  commodityId: number,
  marketId: number,
  type: string,
  latest: Snapshot["prices"][number] | undefined
) {
  const [state, setState] = useState<{ key: string; records: Record[]; checked: number }>({
    key: "",
    records: [],
    checked: 0,
  })
  const key = `${commodityId}-${marketId}`

  useEffect(() => {
    let cancelled = false
    const records = new Map<string, Record>()
    if (latest) {
      records.set(latest.date, { date: latest.date, tiers: latest.tiers, range: latest.range })
      if (latest.w1) records.set(latest.w1.date, latest.w1)
    }
    const publish = (checked: number) => {
      if (!cancelled) setState({ key, records: [...records.values()], checked })
    }
    publish(0)

    ;(async () => {
      for (let back = 0; back < HISTORY_DAYS; back++) {
        if (cancelled) return
        const day = isoDay(back)
        if (!records.has(day)) {
          try {
            const res = await nmis(`/market-prices?commodity_id=${commodityId}&marketplace_id=${marketId}&date=${day}`)
            if (res.available) records.set(res.price_date, { date: res.price_date, ...readPrices(type, res.prices) })
          } catch (err) {
            console.warn("[nmis] history skipped", day, err)
          }
        }
        publish(back + 1)
      }
    })()

    return () => {
      cancelled = true
    }
    // `latest` only seeds the first paint; a new pair (key) restarts the load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, type])

  return state.key === key ? state : { key, records: [], checked: 0 }
}

function PriceHistoryChart({
  history,
  tier,
  unit,
  dmlpConnected,
}: {
  history: { records: Record[]; checked: number }
  /** null for livestock (single price per head). */
  tier: Tier | null
  unit: string
  dmlpConnected: boolean
}) {
  // Eight weeks ending today; each bar is the newest validated price that week.
  const weeks = useMemo(() => {
    return Array.from({ length: 8 }, (_, i) => {
      const end = isoDay((7 - i) * 7)
      const start = isoDay((7 - i) * 7 + 6)
      const inWeek = history.records
        .filter((r) => r.date >= start && r.date <= end)
        .sort((a, b) => b.date.localeCompare(a.date))[0]
      const range = inWeek ? (tier ? tierRange(inWeek.tiers, tier) : inWeek.range) : null
      return {
        label: format(parseISO(start), "d MMM"),
        span: `${longDay(start)} – ${longDay(end)}`,
        date: inWeek?.date ?? null,
        nmis: range ? Math.round(range.mid) : null,
        dmlp: null as number | null,
      }
    })
  }, [history.records, tier])

  const loading = history.checked < HISTORY_DAYS
  const empty = weeks.every((w) => w.nmis === null)
  const nmisLabel = tier ? `NMIS ${TIER_LABELS[tier].toLowerCase()} price` : "NMIS price"

  return (
    <section className="rounded-xl border" style={{ borderColor: C.line }}>
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <h2 className="text-[14px] font-semibold" style={{ color: C.ink }}>
          Price history · last 8 weeks
        </h2>
        {loading && (
          <span className="flex items-center gap-1.5 text-[12px]" style={{ color: C.muted }}>
            <Loader2 className="h-3 w-3 animate-spin" />
            Checking NMIS… {history.checked} of {HISTORY_DAYS} days
          </span>
        )}
        <span className="ml-auto rounded-full px-2.5 py-0.5 text-[11.5px] font-medium" style={{ background: "#E8F0FE", color: "#1D4ED8" }}>
          NMIS vs DMLP sale
        </span>
      </div>

      <div className="relative h-[300px] border-t px-2 pt-4" style={{ borderColor: C.line }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={weeks} barGap={2} barCategoryGap="30%" margin={{ top: 4, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={C.line} strokeDasharray="3 3" />
            <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: C.line }} tick={{ fontSize: 11, fill: C.muted }} />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={56}
              tick={{ fontSize: 11, fill: C.muted }}
              tickFormatter={(v: number) => formatNumber(v)}
            />
            <Tooltip
              cursor={{ fill: "rgba(17,24,39,0.04)" }}
              content={({ active, payload }) => {
                const w = active && payload?.[0] ? (payload[0].payload as (typeof weeks)[number]) : null
                if (!w) return null
                return (
                  <div className="rounded-md border bg-white px-3 py-2 text-[12px] shadow-sm" style={{ borderColor: C.line }}>
                    <div className="mb-1 font-medium" style={{ color: C.ink }}>
                      {w.span}
                    </div>
                    <TooltipLine color={SERIES.nmis} label={nmisLabel} value={w.nmis !== null ? `${formatNumber(w.nmis)} ${unit}` : "No validated price"} />
                    {w.date && (
                      <div className="pl-4 text-[11px]" style={{ color: C.muted }}>
                        collected {longDay(w.date)}
                      </div>
                    )}
                    <TooltipLine color={SERIES.dmlp} label="DMLP sale price" value={dmlpConnected && w.dmlp !== null ? `${formatNumber(w.dmlp)} ${unit}` : "—"} />
                  </div>
                )
              }}
            />
            <Bar dataKey="nmis" name={nmisLabel} fill={SERIES.nmis} radius={[4, 4, 0, 0]} maxBarSize={18} />
            <Bar dataKey="dmlp" name="DMLP sale price" fill={SERIES.dmlp} radius={[4, 4, 0, 0]} maxBarSize={18} />
          </BarChart>
        </ResponsiveContainer>
        {empty && !loading && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-[13px]" style={{ color: C.muted }}>
            No validated NMIS prices in the last 8 weeks
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-5 px-4 pb-3 pt-1 text-[12px]" style={{ color: C.ink2 }}>
        <LegendItem color={SERIES.nmis} label={nmisLabel} />
        <LegendItem color={SERIES.dmlp} label={dmlpConnected ? "DMLP sale price" : "DMLP sale price (not connected)"} />
      </div>
    </section>
  )
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
      {label}
    </span>
  )
}

function TooltipLine({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="h-2 w-2 rounded-sm" style={{ background: color }} />
      <span style={{ color: C.muted }}>{label}</span>
      <span className="ml-auto pl-3 font-medium" style={{ color: C.ink }}>
        {value}
      </span>
    </div>
  )
}

// ------------------------------------------------------------- other prices

function OtherPricesTable({
  view,
  snapshot,
  commodity,
  market,
  tier,
  checkedCount,
  onSelect,
}: {
  view: View
  snapshot: Snapshot
  commodity: Commodity
  market: Market
  tier: Tier
  checkedCount: number
  onSelect: (commodityId: number, marketId: number) => void
}) {
  const dmlp = useDmlpSales()
  const [search, setSearch] = useState("")
  const [filters, setFilters] = useState<AdvancedFilters>({ commodityId: ALL, marketId: ALL, from: null, to: null })
  const [pageState, setPageState] = useState({ key: "", page: 1 })

  // Commodity view: this commodity at every other market.
  // Market view: every other commodity (same type) at this market.
  const rows = useMemo(() => {
    const prices = new Map(snapshot.prices.map((p) => [`${p.commodityId}-${p.marketId}`, p]))
    const marketCount = snapshot.markets.length
    const out: OtherRow[] = []
    snapshot.commodities.forEach((c, ci) => {
      snapshot.markets.forEach((m, mi) => {
        const wanted =
          view === "commodity"
            ? c.id === commodity.id && m.id !== market.id
            : m.id === market.id && c.id !== commodity.id && c.type === commodity.type
        if (!wanted) return
        const key = `${c.id}-${m.id}`
        const p = prices.get(key)
        const range = p ? (c.type === "livestock" ? p.range : tierRange(p.tiers, tier)) : null
        const prev = p ? (c.type === "livestock" ? p.w1?.range ?? null : tierRange(p.w1?.tiers, tier)) : null
        out.push({
          key,
          commodity: c,
          market: m,
          status: p ? "priced" : ci * marketCount + mi < checkedCount ? "none" : "pending",
          date: p?.date ?? null,
          range,
          pct: range && prev?.mid ? ((range.mid - prev.mid) / prev.mid) * 100 : null,
          dmlp: p ? dmlp.priceFor(c.id, m.id) : null,
        })
      })
    })
    return out
  }, [snapshot, view, commodity, market, tier, checkedCount, dmlp])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    const order = { priced: 0, none: 1, pending: 2 }
    return rows
      .filter((r) => filters.commodityId === ALL || String(r.commodity.id) === filters.commodityId)
      .filter((r) => filters.marketId === ALL || String(r.market.id) === filters.marketId)
      .filter((r) => !filters.from || (r.date !== null && r.date >= filters.from))
      .filter((r) => !filters.to || (r.date !== null && r.date <= filters.to))
      .filter(
        (r) =>
          !q ||
          r.commodity.name.toLowerCase().includes(q) ||
          r.market.name.toLowerCase().includes(q) ||
          r.market.region.toLowerCase().includes(q)
      )
      .sort(
        (a, b) =>
          order[a.status] - order[b.status] ||
          (b.date ?? "").localeCompare(a.date ?? "") ||
          (view === "commodity" ? a.market.name.localeCompare(b.market.name) : a.commodity.name.localeCompare(b.commodity.name))
      )
  }, [rows, filters, search, view])

  const filterKey = [view, search, filters.commodityId, filters.marketId, filters.from, filters.to].join("|")
  const page = pageState.key === filterKey ? pageState.page : 1
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageRows = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const byCommodity = view === "commodity"
  const title = byCommodity ? "Other markets" : `Other ${commodity.type === "livestock" ? "livestock" : "crops"} at ${market.name}`

  return (
    <section className="overflow-hidden rounded-xl border" style={{ borderColor: C.line }}>
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <h2 className="text-[14px] font-semibold" style={{ color: C.ink }}>
          {title}
        </h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="flex h-9 w-[220px] items-center gap-2 rounded-md border px-2.5" style={{ borderColor: C.line }}>
            <Search className="h-4 w-4 flex-none" style={{ color: C.muted }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Commodity, Market..."
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-gray-400"
              style={{ color: C.ink }}
            />
          </label>
          <AdvancedFiltersSheet
            value={filters}
            commodities={byCommodity ? [] : rows.map((r) => r.commodity)}
            markets={byCommodity ? rows.map((r) => r.market) : []}
            showCommodity={!byCommodity}
            showMarket={byCommodity}
            onApply={setFilters}
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-[13px]">
          <thead>
            <tr className="border-y text-left text-[12px]" style={{ background: C.head, borderColor: C.line, color: C.ink2 }}>
              <th className="px-4 py-2.5 font-medium">{byCommodity ? "Market" : "Commodity"}</th>
              <th className="px-3 py-2.5 font-medium">{byCommodity ? "Region" : "Category"}</th>
              {byCommodity && <th className="px-3 py-2.5 font-medium">Distance from {market.name}</th>}
              <th className="px-3 py-2.5 font-medium">NMIS price</th>
              <th className="px-3 py-2.5 font-medium">Change vs last price</th>
              <th className="px-3 py-2.5 font-medium">DMLP sale price</th>
              <th className="px-4 py-2.5 font-medium">Price date</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={byCommodity ? 7 : 6} className="px-4 py-10 text-center" style={{ color: C.muted }}>
                  Nothing matches these filters.
                </td>
              </tr>
            ) : (
              pageRows.map((r) => (
                <tr
                  key={r.key}
                  onClick={() => onSelect(r.commodity.id, r.market.id)}
                  className="cursor-pointer border-b last:border-b-0 hover:bg-gray-50/60"
                  style={{ borderColor: C.line }}
                  title={`Open ${r.commodity.name} · ${r.market.name}`}
                >
                  <td className="px-4 py-2.5 font-medium" style={{ color: C.ink }}>
                    {byCommodity ? r.market.name : r.commodity.name}
                  </td>
                  <td className="px-3 py-2.5" style={{ color: C.ink2 }}>
                    {byCommodity ? r.market.region || "-" : titleCase(r.commodity.subcategory || r.commodity.type)}
                  </td>
                  {byCommodity && (
                    <td className="px-3 py-2.5" style={{ color: C.muted }} title="NMIS doesn't publish market locations">
                      —
                    </td>
                  )}
                  <td className="px-3 py-2.5" style={{ color: C.ink2 }} title={unitLabel(r.commodity.unit)}>
                    {r.range ? formatNumber(r.range.mid) : "-"}
                  </td>
                  <td className="px-3 py-2.5">
                    <ChangeCell pct={r.pct} prevDate={null} />
                  </td>
                  <td className="px-3 py-2.5" style={{ color: C.ink2 }}>
                    {r.dmlp !== null ? formatNumber(r.dmlp) : "-"}
                  </td>
                  <td className="px-4 py-2.5" style={{ color: C.ink2 }}>
                    {r.date ? (
                      <span title={longDay(r.date)}>{shortDay(r.date)}</span>
                    ) : (
                      <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px]" style={{ background: "#F3F4F6", color: C.muted }}>
                        {r.status === "pending" ? "Checking…" : "No validated price"}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pageCount > 1 && (
        <footer className="flex flex-wrap items-center gap-3 border-t px-4 py-3 text-[12.5px]" style={{ borderColor: C.line, color: C.muted }}>
          <span>
            {formatNumber(visible.length)} {byCommodity ? "markets" : "commodities"}
          </span>
          <Pagination page={currentPage} pageCount={pageCount} onPage={(p) => setPageState({ key: filterKey, page: p })} />
        </footer>
      )}
    </section>
  )
}

// ------------------------------------------------------------ market view

/**
 * "Market" view (Figma): every commodity of the same kind at every market in
 * this market's region, e.g. "Producer prices · Oromia".
 */
function RegionPricesTable({
  snapshot,
  commodity,
  market,
  tier,
  checkedCount,
  onSelect,
}: {
  snapshot: Snapshot
  commodity: Commodity
  market: Market
  tier: Tier
  checkedCount: number
  onSelect: (commodityId: number, marketId: number) => void
}) {
  const dmlp = useDmlpSales()
  const [search, setSearch] = useState("")
  const [commodityFilter, setCommodityFilter] = useState<Set<number>>(new Set())
  const [marketFilter, setMarketFilter] = useState<Set<number>>(new Set())
  const [dateRange, setDateRange] = useState<{ from: string | null; to: string | null }>({ from: null, to: null })
  const [pageSize, setPageSize] = useState(10)
  const [pageState, setPageState] = useState({ key: "", page: 1 })

  const livestock = commodity.type === "livestock"
  const region = market.region

  const rows = useMemo(() => {
    const prices = new Map(snapshot.prices.map((p) => [`${p.commodityId}-${p.marketId}`, p]))
    const marketCount = snapshot.markets.length
    const out: OtherRow[] = []
    snapshot.commodities.forEach((c, ci) => {
      if (c.type !== commodity.type) return
      snapshot.markets.forEach((m, mi) => {
        if (m.region !== region) return
        const key = `${c.id}-${m.id}`
        const p = prices.get(key)
        const range = p ? (livestock ? p.range : tierRange(p.tiers, tier)) : null
        const prev = p ? (livestock ? p.w1?.range ?? null : tierRange(p.w1?.tiers, tier)) : null
        out.push({
          key,
          commodity: c,
          market: m,
          status: p ? "priced" : ci * marketCount + mi < checkedCount ? "none" : "pending",
          date: p?.date ?? null,
          range,
          pct: range && prev?.mid ? ((range.mid - prev.mid) / prev.mid) * 100 : null,
          dmlp: p ? dmlp.priceFor(c.id, m.id) : null,
        })
      })
    })
    return out
  }, [snapshot, commodity.type, region, livestock, tier, checkedCount, dmlp])

  const commodityOptions = useMemo(
    () => [...new Map(rows.map((r) => [r.commodity.id, r.commodity])).values()].sort((a, b) => a.name.localeCompare(b.name)),
    [rows]
  )
  const marketOptions = useMemo(
    () => [...new Map(rows.map((r) => [r.market.id, r.market])).values()].sort((a, b) => a.name.localeCompare(b.name)),
    [rows]
  )

  // every filter except the two column menus; the menus count from these rows
  const baseRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows
      .filter((r) => !dateRange.from || (r.date !== null && r.date >= dateRange.from))
      .filter((r) => !dateRange.to || (r.date !== null && r.date <= dateRange.to))
      .filter((r) => !q || r.commodity.name.toLowerCase().includes(q) || r.market.name.toLowerCase().includes(q))
  }, [rows, dateRange, search])
  const commodityCounts = useMemo(
    () => countBy(baseRows.filter((r) => !marketFilter.size || marketFilter.has(r.market.id)), (r) => r.commodity.id),
    [baseRows, marketFilter]
  )
  const marketCounts = useMemo(
    () => countBy(baseRows.filter((r) => !commodityFilter.size || commodityFilter.has(r.commodity.id)), (r) => r.market.id),
    [baseRows, commodityFilter]
  )

  const visible = useMemo(() => {
    const order = { priced: 0, none: 1, pending: 2 }
    return baseRows
      .filter((r) => !commodityFilter.size || commodityFilter.has(r.commodity.id))
      .filter((r) => !marketFilter.size || marketFilter.has(r.market.id))
      .sort(
        (a, b) =>
          order[a.status] - order[b.status] ||
          (b.date ?? "").localeCompare(a.date ?? "") ||
          a.commodity.name.localeCompare(b.commodity.name) ||
          a.market.name.localeCompare(b.market.name)
      )
  }, [baseRows, commodityFilter, marketFilter])

  const filterKey = [
    search, pageSize, dateRange.from, dateRange.to,
    [...commodityFilter].sort().join("."), [...marketFilter].sort().join("."),
  ].join("|")
  const page = pageState.key === filterKey ? pageState.page : 1
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const pageRows = visible.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  const title = `${livestock ? "Livestock" : TIER_LABELS[tier]} prices · ${region || market.name}`

  return (
    <section className="overflow-hidden rounded-xl border" style={{ borderColor: C.line }}>
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <h2 className="text-[14px] font-semibold" style={{ color: C.ink }}>
          {title}
        </h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="flex h-9 w-[220px] items-center gap-2 rounded-md border px-2.5" style={{ borderColor: C.line }}>
            <Search className="h-4 w-4 flex-none" style={{ color: C.muted }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Commodity, Market..."
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-gray-400"
              style={{ color: C.ink }}
            />
          </label>
          <AdvancedFiltersSheet
            value={{
              commodityId: commodityFilter.size === 1 ? String([...commodityFilter][0]) : ALL,
              marketId: marketFilter.size === 1 ? String([...marketFilter][0]) : ALL,
              ...dateRange,
            }}
            commodities={commodityOptions}
            markets={marketOptions}
            onApply={(f) => {
              setCommodityFilter(f.commodityId === ALL ? new Set() : new Set([Number(f.commodityId)]))
              setMarketFilter(f.marketId === ALL ? new Set() : new Set([Number(f.marketId)]))
              setDateRange({ from: f.from, to: f.to })
            }}
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-[13px]">
          <thead>
            <tr className="border-y text-left text-[12px]" style={{ background: C.head, borderColor: C.line, color: C.ink2 }}>
              <th className="px-4 py-2.5 font-medium">
                <ColumnFilter
                  label="Commodity"
                  allLabel="All Commodity"
                  options={commodityOptions.map((c) => ({ id: c.id, label: c.name, count: commodityCounts.get(c.id) ?? 0 }))}
                  selected={commodityFilter}
                  onChange={setCommodityFilter}
                />
              </th>
              <th className="px-3 py-2.5 font-medium">
                <ColumnFilter
                  label="Market"
                  allLabel="All Market"
                  options={marketOptions.map((m) => ({ id: m.id, label: m.name, count: marketCounts.get(m.id) ?? 0 }))}
                  selected={marketFilter}
                  onChange={setMarketFilter}
                />
              </th>
              <th className="px-3 py-2.5 font-medium">NMIS price</th>
              <th className="px-3 py-2.5 font-medium">Range</th>
              <th className="px-3 py-2.5 font-medium">Change vs last price</th>
              <th className="px-3 py-2.5 font-medium">DMLP sale price</th>
              <th className="px-4 py-2.5 font-medium">Price date</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center" style={{ color: C.muted }}>
                  Nothing matches these filters.
                </td>
              </tr>
            ) : (
              pageRows.map((r) => {
                const current = r.commodity.id === commodity.id && r.market.id === market.id
                return (
                  <tr
                    key={r.key}
                    onClick={() => onSelect(r.commodity.id, r.market.id)}
                    className="cursor-pointer border-b last:border-b-0 hover:bg-gray-50/60"
                    style={{ borderColor: C.line, background: current ? C.primarySoft : undefined }}
                    title={`Open ${r.commodity.name} · ${r.market.name}`}
                  >
                    <td className="px-4 py-2.5 font-medium" style={{ color: C.ink }}>
                      {r.commodity.name}
                    </td>
                    <td className="px-3 py-2.5" style={{ color: C.ink2 }}>
                      {r.market.name}
                    </td>
                    <td className="px-3 py-2.5" style={{ color: C.ink2 }} title={unitLabel(r.commodity.unit)}>
                      {r.range ? formatNumber(r.range.mid) : "-"}
                    </td>
                    <td className="px-3 py-2.5" style={{ color: C.ink2 }}>
                      {formatRange(r.range)}
                    </td>
                    <td className="px-3 py-2.5">
                      <ChangeCell pct={r.pct} prevDate={null} />
                    </td>
                    <td className="px-3 py-2.5" style={{ color: C.ink2 }}>
                      {r.dmlp !== null ? formatNumber(r.dmlp) : "-"}
                    </td>
                    <td className="px-4 py-2.5" style={{ color: C.ink2 }}>
                      {r.date ? (
                        <span title={longDay(r.date)}>{shortDay(r.date)}</span>
                      ) : (
                        <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px]" style={{ background: "#F3F4F6", color: C.muted }}>
                          {r.status === "pending" ? "Checking…" : "No validated price"}
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <footer className="flex flex-wrap items-center gap-3 border-t px-4 py-3 text-[12.5px]" style={{ borderColor: C.line, color: C.muted }}>
        <span className="flex items-center gap-2">
          Showing
          <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
            <SelectTrigger className="h-8 w-[64px] rounded-md px-2 text-[12.5px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[10, 25, 50, 100].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          of {formatNumber(visible.length)} commodity × market rows
        </span>
        <Pagination page={currentPage} pageCount={pageCount} onPage={(p) => setPageState({ key: filterKey, page: p })} />
      </footer>
    </section>
  )
}
