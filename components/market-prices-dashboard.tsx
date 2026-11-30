"use client"

// Market Prices (Figma: "W-1 Price dashboard"). Validated prices from the NMIS
// Public API, one row per commodity x market, each compared with its W-1 price
// (the validated record collected about a week earlier).
//
// Data is fetched straight from NMIS in the browser (see useMarketPrices). The
// table shows up right away and fills in as each commodity x market is checked.
//
// DMLP (marketplace sale) figures are part of the design but have no data
// source yet, so those columns and cards render as "not connected" rather than
// inventing numbers. Wire them up in `useDmlpSales` once the feed exists.

import { useCallback, useEffect, useMemo, useState } from "react"
import { format } from "date-fns"
import {
  BadgePercent,
  ChevronDown,
  CircleCheck,
  ClipboardList,
  Crosshair,
  Download,
  Eye,
  Loader2,
  Search,
  ShoppingBasket,
} from "lucide-react"

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  AdvancedFiltersSheet,
  ALL,
  C,
  ChangeCell,
  ColumnFilter,
  countBy,
  type Commodity,
  daysAgo,
  formatNumber,
  formatRange,
  KpiCard,
  longDay,
  type Market,
  nmis,
  Pagination,
  type Range,
  readPrices,
  shortDay,
  type Snapshot,
  TEST_NAME,
  type Tier,
  type Tiers,
  TIER_LABELS,
  tierRange,
  titleCase,
  toEthiopian,
  unitLabel,
  useDmlpSales,
  weekBefore,
} from "@/components/market-prices-shared"
import { MarketPriceDetail } from "@/components/market-price-detail"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

/**
 * Loads prices straight from NMIS in the browser. NMIS answers one commodity at
 * one market per request, so the table appears as soon as the commodity and
 * market lists arrive and fills in while the remaining pairs are checked.
 */
function useMarketPrices() {
  const [data, setData] = useState<Snapshot | null>(null)
  const [progress, setProgress] = useState({ checked: 0, total: 0 })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function load() {
      /* eslint-disable @typescript-eslint/no-explicit-any -- NMIS responses are untyped JSON */
      const commodities: Commodity[] = (await nmis("/market-prices/commodities?limit=500"))
        .filter((c: any) => !TEST_NAME.test(c.name))
        .map((c: any) => ({
          id: c.id,
          name: c.name.trim(),
          type: c.commodity_type === "livestock" ? "livestock" : "crop",
          subcategory: c.subcategory || "",
          unit: c.unit || "",
        }))
      const markets: Market[] = (await nmis("/market-prices/markets?limit=500"))
        .filter((m: any) => !TEST_NAME.test(m.name))
        .map((m: any) => ({ id: m.id, name: m.name.trim(), region: m.region || "", zone: m.zone || "" }))
      /* eslint-enable @typescript-eslint/no-explicit-any */
      if (cancelled) return

      const prices: Snapshot["prices"] = []
      const total = commodities.length * markets.length
      setData({ updatedAt: new Date().toISOString(), commodities, markets, prices: [] })
      setProgress({ checked: 0, total })

      let checked = 0
      for (const c of commodities) {
        for (const m of markets) {
          if (cancelled) return
          try {
            const ids = `commodity_id=${c.id}&marketplace_id=${m.id}`
            const latest = await nmis(`/market-prices/latest?${ids}`)
            if (latest.available) {
              const lastWeek = await nmis(`/market-prices?${ids}&date=${weekBefore(latest.price_date)}`)
              prices.push({
                commodityId: c.id,
                marketId: m.id,
                date: latest.price_date,
                ...readPrices(c.type, latest.prices),
                w1: lastWeek.available ? { date: lastWeek.price_date, ...readPrices(c.type, lastWeek.prices) } : null,
              })
              if (!cancelled) setData({ updatedAt: new Date().toISOString(), commodities, markets, prices: [...prices] })
            }
          } catch (err) {
            console.warn("[nmis] skipped", c.name, "@", m.name, err)
          }
          checked += 1
          if (!cancelled) setProgress({ checked, total })
        }
      }
    }

    load().catch((err) => {
      if (!cancelled) setError(err instanceof Error ? err.message : String(err))
    })
    return () => {
      cancelled = true
    }
  }, [])

  return { data, progress, error }
}

type PriceRow = {
  key: string
  commodity: Commodity
  market: Market
  /** priced = NMIS has a validated price; none = checked, no price; pending = not checked yet. */
  status: "priced" | "none" | "pending"
  /** Collection date of the latest validated price (null unless priced). */
  date: string | null
  /** Range on the selected tier (livestock always uses its single range). */
  range: Range | null
  prevRange: Range | null
  prevDate: string | null
  pct: number | null
  tiers: Tiers | null
  prevTiers: Tiers | null
  livestockRange: Range | null
  prevLivestockRange: Range | null
  dmlp: number | null
}

// ---------------------------------------------------------------- filters

const LATEST = "latest"

/** "crops" = all crops, "livestock", "all", or "sub:<subcategory>" for one crop group. */
type CommodityScope = "all" | "crops" | "livestock" | `sub:${string}`

const STATUS_ORDER: Record<PriceRow["status"], number> = { priced: 0, none: 1, pending: 2 }


/** Category order used in the Figma; categories it doesn't list go last. */
const CATEGORY_ORDER = ["cereal", "pulse", "oilseed", "coffee", "spice", "vegetable", "fruit"]
function categoryOrder(name: string) {
  const i = CATEGORY_ORDER.findIndex((k) => name.toLowerCase().includes(k))
  return i === -1 ? CATEGORY_ORDER.length : i
}

// ---------------------------------------------------------------- dashboard

export function MarketPricesDashboard() {
  const { data, progress, error } = useMarketPrices()
  if (!data) return <LoadingState error={error} />
  return <MarketPricesScreen snapshot={data} progress={progress} />
}

function MarketPricesScreen({
  snapshot,
  progress,
}: {
  snapshot: Snapshot
  progress: { checked: number; total: number }
}) {
  const dmlp = useDmlpSales()
  const checkedCount = progress.checked

  const [scope, setScope] = useState<CommodityScope>("crops")
  const [region, setRegion] = useState<string>(ALL)
  const [marketId, setMarketId] = useState<string>(ALL)
  const [tier, setTier] = useState<Tier>("producer")
  const [date, setDate] = useState<string>(LATEST)
  const [search, setSearch] = useState("")
  const [commodityFilter, setCommodityFilter] = useState<Set<number>>(new Set())
  const [marketFilter, setMarketFilter] = useState<Set<number>>(new Set())
  const [dateRange, setDateRange] = useState<{ from: string | null; to: string | null }>({ from: null, to: null })
  const [pageSize, setPageSize] = useState(10)
  const [pageState, setPageState] = useState({ key: "", page: 1 })
  const [viewing, setViewing] = useState<{ commodityId: number; marketId: number } | null>(null)

  const regions = useMemo(
    () => [...new Set(snapshot.markets.map((m) => m.region).filter(Boolean))].sort(),
    [snapshot.markets]
  )
  const marketsInRegion = useMemo(
    () =>
      snapshot.markets
        .filter((m) => region === ALL || m.region === region)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [snapshot.markets, region]
  )
  const subcategories = useMemo(
    () =>
      [...new Set(snapshot.commodities.filter((c) => c.type === "crop").map((c) => c.subcategory).filter(Boolean))].sort(
        (a, b) => categoryOrder(a) - categoryOrder(b) || a.localeCompare(b)
      ),
    [snapshot.commodities]
  )

  const inScope = useCallback(
    (c: Commodity) => {
      if (scope === "all") return true
      if (scope === "crops") return c.type === "crop"
      if (scope === "livestock") return c.type === "livestock"
      return c.type === "crop" && c.subcategory === scope.slice(4)
    },
    [scope]
  )

  // One row per commodity x market inside the page-level filters (scope,
  // region, market), whether or not NMIS has a price for it.
  const scopedRows = useMemo(() => {
    const prices = new Map(snapshot.prices.map((p) => [`${p.commodityId}-${p.marketId}`, p]))
    const marketCount = snapshot.markets.length
    const rows: PriceRow[] = []
    snapshot.commodities.forEach((commodity, ci) => {
      if (!inScope(commodity)) return
      snapshot.markets.forEach((market, mi) => {
        if (region !== ALL && market.region !== region) return
        if (marketId !== ALL && String(market.id) !== marketId) return

        const key = `${commodity.id}-${market.id}`
        const p = prices.get(key)
        // Pairs are checked commodity by commodity, market by market (see useMarketPrices).
        const checked = ci * marketCount + mi < checkedCount
        const livestock = commodity.type === "livestock"
        const range = p ? (livestock ? p.range : tierRange(p.tiers, tier)) : null
        const prevRange = p ? (livestock ? p.w1?.range ?? null : tierRange(p.w1?.tiers, tier)) : null
        rows.push({
          key,
          commodity,
          market,
          status: p ? "priced" : checked ? "none" : "pending",
          date: p?.date ?? null,
          range,
          prevRange,
          prevDate: p?.w1?.date ?? null,
          pct: range && prevRange?.mid ? ((range.mid - prevRange.mid) / prevRange.mid) * 100 : null,
          tiers: p?.tiers ?? null,
          prevTiers: p?.w1?.tiers ?? null,
          livestockRange: p?.range ?? null,
          prevLivestockRange: p?.w1?.range ?? null,
          dmlp: p ? dmlp.priceFor(commodity.id, market.id) : null,
        })
      })
    })
    return rows
  }, [snapshot, inScope, region, marketId, tier, dmlp, checkedCount])

  const pricedRows = useMemo(() => scopedRows.filter((r) => r.status === "priced"), [scopedRows])
  const dates = useMemo(
    () => [...new Set(pricedRows.map((r) => r.date as string))].sort().reverse(),
    [pricedRows]
  )

  // every filter except the two column menus; the menus count from these rows
  const baseRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return scopedRows
      .filter((r) => date === LATEST || r.date === date)
      .filter((r) => !dateRange.from || (r.date !== null && r.date >= dateRange.from))
      .filter((r) => !dateRange.to || (r.date !== null && r.date <= dateRange.to))
      .filter(
        (r) =>
          !q ||
          r.commodity.name.toLowerCase().includes(q) ||
          r.market.name.toLowerCase().includes(q) ||
          r.market.region.toLowerCase().includes(q)
      )
  }, [scopedRows, date, dateRange, search])
  const commodityCounts = useMemo(
    () => countBy(baseRows.filter((r) => !marketFilter.size || marketFilter.has(r.market.id)), (r) => r.commodity.id),
    [baseRows, marketFilter]
  )
  const marketCounts = useMemo(
    () => countBy(baseRows.filter((r) => !commodityFilter.size || commodityFilter.has(r.commodity.id)), (r) => r.market.id),
    [baseRows, commodityFilter]
  )
  const tableRows = useMemo(() => {
    return baseRows
      .filter((r) => !commodityFilter.size || commodityFilter.has(r.commodity.id))
      .filter((r) => !marketFilter.size || marketFilter.has(r.market.id))
      .sort(
        (a, b) =>
          STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
          (b.date ?? "").localeCompare(a.date ?? "") ||
          a.market.name.localeCompare(b.market.name) ||
          a.commodity.name.localeCompare(b.commodity.name)
      )
  }, [baseRows, commodityFilter, marketFilter])

  // Any filter change sends the table back to its first page: a page number is
  // only honoured while the filters it was chosen under are still in place.
  const filterKey = [
    scope, region, marketId, tier, date, search, dateRange.from, dateRange.to, pageSize,
    [...commodityFilter].sort().join("."), [...marketFilter].sort().join("."),
  ].join("|")
  const page = pageState.key === filterKey ? pageState.page : 1
  const setPage = (next: number) => setPageState({ key: filterKey, page: next })

  const pageCount = Math.max(1, Math.ceil(tableRows.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const pageRows = tableRows.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  // KPI figures follow the region / market / commodity scope, not the table search.
  const scopeMarkets = snapshot.markets.filter(
    (m) => (region === ALL || m.region === region) && (marketId === ALL || String(m.id) === marketId)
  )
  const reportingMarkets = new Set(pricedRows.map((r) => r.market.id)).size
  const scopeCommodities = snapshot.commodities.filter(inScope)
  const pricedCommodities = new Set(pricedRows.map((r) => r.commodity.id)).size

  const updated = new Date(snapshot.updatedAt)
  const tierLabel = scope === "livestock" ? "Livestock" : TIER_LABELS[tier]
  const place =
    marketId !== ALL
      ? marketsInRegion.find((m) => String(m.id) === marketId)?.name ?? ""
      : region === ALL
        ? "All regions"
        : region

  const tableCommodities = useMemo(
    () => [...new Map(scopedRows.map((r) => [r.commodity.id, r.commodity])).values()].sort((a, b) => a.name.localeCompare(b.name)),
    [scopedRows]
  )
  const tableMarkets = useMemo(
    () => [...new Map(scopedRows.map((r) => [r.market.id, r.market])).values()].sort((a, b) => a.name.localeCompare(b.name)),
    [scopedRows]
  )

  const exportTable = () => {
    const header = [
      "Commodity", "Type", "Market", "Region", "Zone", "Price tier", "Unit",
      "NMIS price", "Min", "Max", "Price date", "W-1 price", "W-1 date", "Change vs last price (%)", "DMLP sale price",
    ]
    const lines: Array<Array<string | number>> = tableRows.map((r) => [
      r.commodity.name,
      r.commodity.type,
      r.market.name,
      r.market.region,
      r.market.zone,
      r.commodity.type === "livestock" ? "single" : tier,
      unitLabel(r.commodity.unit),
      r.range ? Math.round(r.range.mid) : "",
      r.range?.min ?? "",
      r.range?.max ?? "",
      r.date ?? (r.status === "pending" ? "Not checked yet" : "No validated price"),
      r.prevRange ? Math.round(r.prevRange.mid) : "",
      r.prevDate ?? "",
      r.pct !== null ? Number(r.pct.toFixed(2)) : "",
      r.dmlp ?? "",
    ])
    return { header, lines, name: `market-prices-${tier}-${format(new Date(), "yyyy-MM-dd")}` }
  }

  const exportReport = async (kind: ExportKind) => {
    const { header, lines, name } = exportTable()
    if (kind === "xlsx") {
      const XLSX = await import("xlsx")
      const sheet = XLSX.utils.aoa_to_sheet([header, ...lines])
      sheet["!cols"] = header.map((h) => ({ wch: Math.max(10, h.length + 2) }))
      const book = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(book, sheet, "Market prices")
      XLSX.writeFile(book, `${name}.xlsx`)
      return
    }
    await exportPdf({
      title: `${TIER_LABELS[tier]} prices · ${region === ALL ? "All regions" : region}`,
      subtitle: `Source: NMIS · ${toEthiopian(updated)} (${format(updated, "d MMM yyyy, HH:mm")}) · ${lines.length} rows`,
      header: ["Commodity", "Market", "Region", "Unit", "NMIS price", "Min", "Max", "Price date", "W-1 price", "Change %", "DMLP"],
      rows: lines.map((l) => [l[0], l[2], l[3], l[6], l[7], l[8], l[9], l[10], l[11], l[13], l[14]].map(String)),
      file: `${name}.pdf`,
    })
  }

  if (viewing) {
    return (
      <MarketPriceDetail
        snapshot={snapshot}
        commodityId={viewing.commodityId}
        marketId={viewing.marketId}
        tier={tier}
        checkedCount={checkedCount}
        onBack={() => setViewing(null)}
        onSelect={(commodityId, marketId) => setViewing({ commodityId, marketId })}
      />
    )
  }

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-4 rounded-xl bg-white px-4 py-5 @[860px]:px-8">
        {/* Title + actions */}
        <header className="flex flex-wrap items-start gap-3">
          <div className="min-w-0">
            <h1 className="text-[20px] font-semibold leading-tight" style={{ color: C.ink }}>
              Market Prices
            </h1>
            <p className="mt-0.5 text-[12px]" style={{ color: C.muted }}>
              Source: NMIS · {toEthiopian(updated)} ({format(updated, "d MMM yyyy")}), {format(updated, "HH:mm")}
            </p>
            {progress.checked < progress.total && (
              <p className="mt-1 flex items-center gap-1.5 text-[12px]" style={{ color: C.primary }}>
                <Loader2 className="h-3 w-3 animate-spin" />
                Checking NMIS prices… {progress.checked} of {progress.total}
              </p>
            )}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Select value={scope} onValueChange={(v) => setScope(v as CommodityScope)}>
              <SelectTrigger
                className="h-9 min-w-[150px] gap-2 rounded-md border bg-white px-3 text-[13px] font-medium"
                style={{ borderColor: C.primaryBorder, color: C.primary }}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="crops">All Crops</SelectItem>
                {subcategories.map((s) => (
                  <SelectItem key={s} value={`sub:${s}`}>
                    {titleCase(s)}
                  </SelectItem>
                ))}
                <SelectItem value="livestock">Livestock</SelectItem>
                <SelectItem value="all">All commodities</SelectItem>
              </SelectContent>
            </Select>
            <ExportReportButton disabled={!tableRows.length} onExport={exportReport} />
          </div>
        </header>

        {/* Filters */}
        <section className="grid grid-cols-1 gap-3 @[560px]:grid-cols-2 @[860px]:grid-cols-4">
          <FilterSelect
            label="Region"
            value={region}
            onChange={(v) => {
              setRegion(v)
              setMarketId(ALL)
            }}
            options={[{ value: ALL, label: "All regions" }, ...regions.map((r) => ({ value: r, label: r }))]}
          />
          <FilterSelect
            label="Market"
            value={marketId}
            onChange={setMarketId}
            options={[
              { value: ALL, label: "All markets" },
              ...marketsInRegion.map((m) => ({ value: String(m.id), label: m.name })),
            ]}
          />
          <FilterSelect
            label="Price tier"
            value={tier}
            onChange={(v) => setTier(v as Tier)}
            disabled={scope === "livestock"}
            options={(Object.keys(TIER_LABELS) as Tier[]).map((t) => ({ value: t, label: TIER_LABELS[t] }))}
          />
          <FilterSelect
            label="Date"
            value={date}
            onChange={setDate}
            options={[
              { value: LATEST, label: dates[0] ? longDay(dates[0]) : "Latest" },
              ...dates.slice(1).map((d) => ({ value: d, label: longDay(d) })),
            ]}
          />
        </section>

        {/* KPI cards */}
        <section className="grid grid-cols-1 gap-3 @[560px]:grid-cols-2 @[1000px]:grid-cols-4">
          <KpiCard
            tone="green"
            title="Market reporting"
            value={formatNumber(reportingMarkets)}
            note={`of ${formatNumber(scopeMarkets.length)} NMIS markets`}
            icon={<ClipboardList className="h-5 w-5" />}
          />
          <KpiCard
            tone="blue"
            title="Commodities"
            value={formatNumber(pricedCommodities)}
            note={`of ${formatNumber(scopeCommodities.length)} NMIS commodities`}
            icon={<ShoppingBasket className="h-5 w-5" />}
          />
          <KpiCard
            tone="orange"
            title="DMLP sales this week"
            value={dmlp.connected ? "0" : "—"}
            note={dmlp.connected ? `in ${place}` : "DMLP feed not connected"}
            icon={<BadgePercent className="h-5 w-5" />}
          />
          <KpiCard
            tone="purple"
            title="Median gap"
            value="—"
            note={dmlp.connected ? "DMLP sale vs NMIS price" : "Needs DMLP sale prices"}
            icon={<Crosshair className="h-5 w-5" />}
          />
        </section>

        {/* Price table */}
        <section className="overflow-hidden rounded-xl border" style={{ borderColor: C.line }}>
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <h2 className="text-[14px] font-semibold" style={{ color: C.ink }}>
              {tierLabel} prices · {place}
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
                commodities={tableCommodities}
                markets={tableMarkets}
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
                      options={tableCommodities.map((c) => ({ id: c.id, label: c.name, count: commodityCounts.get(c.id) ?? 0 }))}
                      selected={commodityFilter}
                      onChange={setCommodityFilter}
                    />
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    <ColumnFilter
                      label="Market"
                      allLabel="All Market"
                      options={tableMarkets.map((m) => ({ id: m.id, label: m.name, count: marketCounts.get(m.id) ?? 0 }))}
                      selected={marketFilter}
                      onChange={setMarketFilter}
                    />
                  </th>
                  <th className="px-3 py-2.5 font-medium">NMIS price</th>
                  <th className="px-3 py-2.5 font-medium">Range</th>
                  <th className="px-3 py-2.5 font-medium">Change vs last price</th>
                  <th className="px-3 py-2.5 font-medium">DMLP sale price</th>
                  <th className="px-3 py-2.5 font-medium">Price date</th>
                  <th className="px-4 py-2.5 text-center font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-[13px]" style={{ color: C.muted }}>
                      {progress.checked < progress.total
                        ? "Still checking NMIS for prices…"
                        : "No validated NMIS prices match these filters."}
                    </td>
                  </tr>
                ) : (
                  pageRows.map((r) => (
                    <tr key={r.key} className="border-b last:border-b-0 hover:bg-gray-50/60" style={{ borderColor: C.line }}>
                      <td className="px-4 py-2.5 font-medium" style={{ color: C.ink }}>
                        {r.commodity.name}
                      </td>
                      <td className="px-3 py-2.5" style={{ color: C.ink2 }} title={`${r.market.region} · ${r.market.zone}`}>
                        {r.market.name}
                      </td>
                      <td className="px-3 py-2.5" style={{ color: C.ink2 }} title={unitLabel(r.commodity.unit)}>
                        {r.range ? formatNumber(r.range.mid) : "-"}
                      </td>
                      <td className="px-3 py-2.5" style={{ color: C.ink2 }}>
                        {formatRange(r.range)}
                      </td>
                      <td className="px-3 py-2.5">
                        <ChangeCell pct={r.pct} prevDate={r.prevDate} />
                      </td>
                      <td className="px-3 py-2.5" style={{ color: C.ink2 }}>
                        {r.dmlp !== null ? formatNumber(r.dmlp) : "-"}
                      </td>
                      <td className="px-3 py-2.5" style={{ color: C.ink2 }}>
                        {r.date ? (
                          <span title={`${longDay(r.date)} · ${daysAgo(r.date)} days ago`}>{shortDay(r.date)}</span>
                        ) : (
                          <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px]" style={{ background: "#F3F4F6", color: C.muted }}>
                            {r.status === "pending" ? "Checking…" : "No validated price"}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-center">
                        <button
                          onClick={() => setViewing({ commodityId: r.commodity.id, marketId: r.market.id })}
                          disabled={r.status !== "priced"}
                          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[12px] font-medium transition-colors hover:bg-green-100 disabled:pointer-events-none disabled:opacity-40"
                          style={{ borderColor: "#BBE5C8", background: C.primarySoft, color: C.primary }}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </button>
                      </td>
                    </tr>
                  ))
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
              of {formatNumber(tableRows.length)} commodity × market rows
            </span>
            <Pagination page={currentPage} pageCount={pageCount} onPage={setPage} />
          </footer>
        </section>
      </div>

    </div>
  )
}

// ------------------------------------------------------------ export report

type ExportKind = "pdf" | "xlsx"

const EXPORT_OPTIONS: Array<{ value: ExportKind; label: string }> = [
  { value: "pdf", label: "PDF document" },
  { value: "xlsx", label: "Excel spreadsheet (.xlsx)" },
]

/** "Export Report" button with the Figma "export-report-popup": pick PDF or Excel, then Export. */
function ExportReportButton({ disabled, onExport }: { disabled: boolean; onExport: (kind: ExportKind) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<ExportKind>("pdf")
  const [busy, setBusy] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          disabled={disabled}
          className="inline-flex h-9 items-center gap-2 rounded-md px-3 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          style={{ background: C.primary }}
        >
          <Download className="h-4 w-4" />
          Export Report
          <ChevronDown className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[260px] rounded-xl p-0">
        <div role="radiogroup" aria-label="Export format" className="flex flex-col">
          {EXPORT_OPTIONS.map((o, i) => {
            const active = kind === o.value
            return (
              <button
                key={o.value}
                role="radio"
                aria-checked={active}
                onClick={() => setKind(o.value)}
                className={`flex items-center gap-3 px-4 py-3 text-left text-[13.5px] ${i ? "border-t" : ""} ${i === 0 ? "rounded-t-xl" : ""}`}
                style={{
                  borderColor: C.line,
                  background: active ? C.primarySoft : "#fff",
                  color: active ? C.primary : C.ink,
                  fontWeight: active ? 600 : 400,
                }}
              >
                <span
                  className="grid h-[18px] w-[18px] flex-none place-items-center rounded-full border-2"
                  style={{ borderColor: active ? C.primary : "#9CA3AF" }}
                >
                  {active && <span className="h-2 w-2 rounded-full" style={{ background: C.primary }} />}
                </span>
                {o.label}
                {active && <CircleCheck className="h-4 w-4 flex-none" fill={C.primary} stroke="#fff" />}
              </button>
            )
          })}
        </div>
        <div className="flex justify-end border-t px-4 py-3" style={{ borderColor: C.line }}>
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onExport(kind)
                setOpen(false)
              } finally {
                setBusy(false)
              }
            }}
            className="inline-flex h-9 min-w-[84px] items-center justify-center gap-2 rounded-md px-4 text-[13.5px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{ background: C.primary }}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Export
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** Landscape A4 PDF of the current table, drawn with jsPDF (loaded on demand). */
async function exportPdf({
  title,
  subtitle,
  header,
  rows,
  file,
}: {
  title: string
  subtitle: string
  header: string[]
  rows: string[][]
  file: string
}) {
  const { jsPDF } = await import("jspdf")
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const margin = 32
  const rowH = 18
  // relative column widths: names wider, numbers narrower
  const weights = [1.6, 1.5, 1.2, 0.9, 0.9, 0.8, 0.8, 1.2, 0.9, 0.8, 0.8]
  const total = weights.reduce((a, b) => a + b, 0)
  const widths = weights.map((w) => ((pageW - margin * 2) * w) / total)

  const fit = (text: string, width: number) => {
    let t = text
    while (t.length > 1 && doc.getTextWidth(t) > width - 8) t = t.slice(0, -1)
    return t === text ? t : `${t.slice(0, -1)}…`
  }

  let y = margin
  doc.setFont("helvetica", "bold").setFontSize(15).setTextColor(17, 24, 39)
  doc.text(title, margin, y + 12)
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(107, 114, 128)
  doc.text(subtitle, margin, y + 28)
  y += 44

  const drawHeader = () => {
    doc.setFillColor(243, 244, 246).rect(margin, y, pageW - margin * 2, rowH, "F")
    doc.setFont("helvetica", "bold").setFontSize(8.5).setTextColor(55, 65, 81)
    let x = margin
    header.forEach((h, i) => {
      doc.text(fit(h, widths[i]), x + 4, y + 12)
      x += widths[i]
    })
    y += rowH
  }

  drawHeader()
  doc.setFont("helvetica", "normal")
  rows.forEach((row) => {
    if (y + rowH > pageH - margin) {
      doc.addPage()
      y = margin
      drawHeader()
      doc.setFont("helvetica", "normal")
    }
    doc.setFontSize(8.5).setTextColor(31, 41, 55)
    let x = margin
    row.forEach((cell, i) => {
      doc.text(fit(cell || "-", widths[i]), x + 4, y + 12)
      x += widths[i]
    })
    doc.setDrawColor(229, 231, 235).line(margin, y + rowH, pageW - margin, y + rowH)
    y += rowH
  })

  doc.save(file)
}

// ----------------------------------------------------------- filter select

function FilterSelect({
  label,
  value,
  onChange,
  options,
  disabled = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: Array<{ value: string; label: string }>
  disabled?: boolean
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[12px]" style={{ color: C.ink2 }}>
        {label}
      </span>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger className="h-10 w-full rounded-md bg-white px-3 text-[13px]" style={{ borderColor: C.line, color: C.ink }}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  )
}

// -------------------------------------------------------------- table cells

// ------------------------------------------------------------- loading

function LoadingState({ error }: { error: string | null }) {
  return (
    <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 text-center">
      <Loader2 className="h-6 w-6 animate-spin" style={{ color: C.primary }} />
      <p className="text-[14px] font-semibold" style={{ color: C.ink }}>
        {error ? "Could not reach NMIS" : "Loading market prices from NMIS…"}
      </p>
      {error && (
        <p className="max-w-[420px] text-[12px]" style={{ color: C.muted }}>
          {error}. Refresh the page to try again.
        </p>
      )}
    </div>
  )
}
