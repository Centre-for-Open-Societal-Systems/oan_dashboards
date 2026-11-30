"use client"

// Pieces shared by the Market Prices list (market-prices-dashboard.tsx) and the
// commodity x market detail view (market-price-detail.tsx): palette, formatting,
// NMIS types and requests, KPI card, change cell, pagination and the
// Advanced Filters panel.

import { useMemo, useState } from "react"
import { differenceInCalendarDays, format, parseISO } from "date-fns"
import { CalendarDays, Check, ChevronLeft, ChevronRight, CircleCheck, Filter, SlidersHorizontal } from "lucide-react"

import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"

export const TIER_LABELS: Record<Tier, string> = { producer: "Producer", wholesale: "Wholesale", retail: "Retail" }
export const ALL = "all"
// ------------------------------------------------------------------ palette

export const C = {
  ink: "#111827",
  ink2: "#374151",
  muted: "#6B7280",
  line: "#E5E7EB",
  head: "#F9FAFB",
  primary: "#15803D",
  primaryBorder: "#16A34A",
  primarySoft: "#ECFDF3",
  up: "#16A34A",
  down: "#DC2626",
}

export const KPI_TONES = {
  green: { border: "#2F9E55", bg: "#EAF6EE", value: "#1E7B3A", icon: "#1E7B3A" },
  blue: { border: "#3B7BE0", bg: "#E8F1FD", value: "#1D5FC4", icon: "#1D5FC4" },
  orange: { border: "#F59331", bg: "#FFF2E5", value: "#E26B0A", icon: "#E26B0A" },
  purple: { border: "#9A4DDB", bg: "#F5ECFC", value: "#7A22C2", icon: "#7A22C2" },
} as const

/** Changes inside this band (in %) read as unchanged. */
export const FLAT_BAND = 0.05

// ------------------------------------------------------------------ helpers

export function formatNumber(value: number) {
  return Math.round(value).toLocaleString("en-US")
}

export function formatRange(range: Range | null) {
  return range ? `${formatNumber(range.min)} – ${formatNumber(range.max)}` : "-"
}

export function shortDay(iso: string) {
  return format(parseISO(iso), "d MMM")
}

export function longDay(iso: string) {
  return format(parseISO(iso), "d MMM yyyy")
}

export function daysAgo(iso: string) {
  return differenceInCalendarDays(new Date(), parseISO(iso))
}

export const ETHIOPIAN_MONTHS = [
  "Meskerem", "Tikimt", "Hidar", "Tahsas", "Tir", "Yekatit", "Megabit",
  "Miyazya", "Ginbot", "Sene", "Hamle", "Nehase", "Pagume",
]

/** Gregorian -> Ethiopian (Amete Mihret) date, e.g. 19 Nov 2026 -> "Hidar 10, 2019 E.C.". */
export function toEthiopian(date: Date) {
  const jdn = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000) + 2_440_588
  const era = 1_723_856
  const r = (jdn - era) % 1461
  const n = (r % 365) + 365 * Math.floor(r / 1460)
  const year = 4 * Math.floor((jdn - era) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460)
  return `${ETHIOPIAN_MONTHS[Math.floor(n / 30)]} ${(n % 30) + 1}, ${year} E.C.`
}

export const UNIT_LABELS: Record<string, string> = {
  quintal: "ETB/qt",
  kilogram: "ETB/kg",
  head: "ETB/head",
  piece: "ETB/piece",
}

export function unitLabel(unit: string) {
  return UNIT_LABELS[unit.toLowerCase()] || `ETB/${unit.toLowerCase()}`
}

export function titleCase(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

// --------------------------------------------------------------------- data

export type Range = { min: number; max: number; mid: number }
export type Tiers = { producer: Range | null; wholesale: Range | null; retail: Range | null }
export type Tier = keyof Tiers

/** Everything the dashboard reads from NMIS. */
export type Snapshot = {
  updatedAt: string
  commodities: Array<{ id: number; name: string; type: "crop" | "livestock"; subcategory: string; unit: string }>
  markets: Array<{ id: number; name: string; region: string; zone: string }>
  prices: Array<{
    commodityId: number
    marketId: number
    date: string
    tiers: Tiers | null
    range: Range | null
    w1: { date: string; tiers: Tiers | null; range: Range | null } | null
  }>
}

export type Commodity = Snapshot["commodities"][number]
export type Market = Snapshot["markets"][number]


// NMIS sends no CORS header, so the browser calls it through the /nmis rewrite
// in next.config.ts (no server code involved).
export const NMIS = "/nmis"
/** Commodities and markets whose names mark them as QA records. */
export const TEST_NAME = /test|taste/i

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Every NMIS call goes through one queue, spaced 600ms apart, so the table
// loader and the detail view together stay under 120 requests/minute.
let queue: Promise<unknown> = Promise.resolve()

/** GET an NMIS endpoint and return its `data`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- NMIS responses are untyped JSON
export function nmis(path: string): Promise<any> {
  const run = queue.then(() => request(path))
  queue = run.catch(() => undefined)
  return run
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- NMIS responses are untyped JSON
async function request(path: string): Promise<any> {
  await wait(600)
  const res = await fetch(`${NMIS}${path}`, { headers: { Accept: "application/json" } })
  if (res.status === 429) {
    await wait(60_000)
    return request(path)
  }
  if (!res.ok) throw new Error(`NMIS ${res.status} for ${path}`)
  return (await res.json()).data
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- NMIS responses are untyped JSON
export function toRange(value: any): Range | null {
  if (value?.min == null || value?.max == null) return null
  const min = Number(value.min)
  const max = Number(value.max)
  return { min, max, mid: (min + max) / 2 }
}

// Crops come back as prices.{producer,wholesale,retail} = {min,max}; livestock as prices = {min,max}.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- NMIS responses are untyped JSON
export function readPrices(type: string, prices: any) {
  if (type === "livestock") return { tiers: null, range: toRange(prices) }
  return {
    tiers: { producer: toRange(prices?.producer), wholesale: toRange(prices?.wholesale), retail: toRange(prices?.retail) },
    range: null,
  }
}

export function weekBefore(isoDate: string) {
  const d = new Date(`${isoDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 7)
  return d.toISOString().slice(0, 10)
}


/**
 * DMLP marketplace sales. No feed is connected yet, so every lookup is null
 * and the dashboard shows "not connected". Replace with a real fetch keyed by
 * commodity and market when the DMLP API is available.
 */
export function useDmlpSales(): { connected: boolean; priceFor: (commodityId: number, marketId: number) => number | null } {
  return useMemo(() => ({ connected: false, priceFor: () => null }), [])
}

export function tierRange(tiers: Tiers | null | undefined, tier: Tier) {
  return tiers ? tiers[tier] : null
}


// --------------------------------------------------------- advanced filters

export type AdvancedFilters = { commodityId: string; marketId: string; from: string | null; to: string | null }

export const DATE_PRESETS: Array<{ label: string; range: () => { from: string; to: string } }> = [
  { label: "Today", range: () => ({ from: isoDay(0), to: isoDay(0) }) },
  { label: "Yesterday", range: () => ({ from: isoDay(1), to: isoDay(1) }) },
  { label: "Last 7 Days", range: () => ({ from: isoDay(6), to: isoDay(0) }) },
  { label: "Last 30 Days", range: () => ({ from: isoDay(29), to: isoDay(0) }) },
]

/** Local date `daysBack` days before today, as YYYY-MM-DD. */
export function isoDay(daysBack: number) {
  const d = new Date()
  d.setDate(d.getDate() - daysBack)
  return format(d, "yyyy-MM-dd")
}

export function countAdvanced(f: AdvancedFilters) {
  return Number(f.commodityId !== ALL) + Number(f.marketId !== ALL) + Number(Boolean(f.from || f.to))
}

/** Right-hand panel (Figma "Advanced Filters"): edits a draft, applied on "Apply Filters". */
export function AdvancedFiltersSheet({
  value,
  commodities,
  markets,
  onApply,
  showCommodity = true,
  showMarket = true,
}: {
  value: AdvancedFilters
  commodities: Commodity[]
  markets: Market[]
  onApply: (next: AdvancedFilters) => void
  showCommodity?: boolean
  showMarket?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const applied = countAdvanced(value)
  const pending = countAdvanced(draft)

  const set = (patch: Partial<AdvancedFilters>) => setDraft((d) => ({ ...d, ...patch }))

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(value) // start from what is applied
        setOpen(next)
      }}
    >
      <SheetTrigger asChild>
        <button
          className="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-[13px] font-medium hover:bg-gray-50"
          style={{ borderColor: applied ? C.primaryBorder : C.line, color: applied ? C.primary : C.ink2 }}
        >
          <SlidersHorizontal className="h-4 w-4" />
          Advanced Filters
          {applied > 0 && (
            <span
              className="grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold text-white"
              style={{ background: C.primary }}
            >
              {applied}
            </span>
          )}
        </button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-[360px]">
        <SheetHeader className="flex-row items-center gap-3 border-b px-5 py-4" style={{ borderColor: C.line }}>
          <span className="grid h-8 w-8 place-items-center rounded-md" style={{ background: C.primarySoft, color: C.primary }}>
            <SlidersHorizontal className="h-4 w-4" />
          </span>
          <SheetTitle className="text-[17px]" style={{ color: C.ink }}>
            Advanced Filters
          </SheetTitle>
          <SheetDescription className="sr-only">Filter the price table by commodity, market and date range.</SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
          {showCommodity && (
          <PanelSelect
              label="Commodity"
              value={draft.commodityId}
              onChange={(v) => set({ commodityId: v })}
              options={[{ value: ALL, label: "All Commodity" }, ...commodities.map((c) => ({ value: String(c.id), label: c.name }))]}
            />
          )}
          {showMarket && (
          <PanelSelect
              label="Market"
              value={draft.marketId}
              onChange={(v) => set({ marketId: v })}
              options={[{ value: ALL, label: "All Market" }, ...markets.map((m) => ({ value: String(m.id), label: m.name }))]}
            />
          )}

          <div className="flex flex-col gap-2">
            <span className="text-[14px] font-medium" style={{ color: C.ink }}>
              Date Range
            </span>
            <div className="grid grid-cols-2 gap-2">
              <DateField label="From" value={draft.from} onChange={(from) => set({ from })} />
              <DateField label="To" value={draft.to} onChange={(to) => set({ to })} />
            </div>
            <div className="mt-1 flex flex-wrap gap-2">
              {DATE_PRESETS.map((preset) => {
                const r = preset.range()
                const active = draft.from === r.from && draft.to === r.to
                return (
                  <button
                    key={preset.label}
                    onClick={() => set(r)}
                    className="h-8 rounded-md border px-3 text-[12.5px] transition-colors hover:bg-gray-50"
                    style={
                      active
                        ? { background: C.primarySoft, borderColor: C.primaryBorder, color: C.primary }
                        : { background: "#fff", borderColor: C.line, color: C.ink2 }
                    }
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        <SheetFooter className="flex-row gap-3 border-t px-5 py-4" style={{ borderColor: C.line, background: "#F9FAFB" }}>
          <button
            onClick={() => setDraft({ commodityId: ALL, marketId: ALL, from: null, to: null })}
            className="h-11 flex-1 rounded-md border bg-white text-[14px] font-medium hover:bg-gray-50"
            style={{ borderColor: C.line, color: C.ink }}
          >
            Reset Filters
          </button>
          <button
            onClick={() => {
              onApply(draft)
              setOpen(false)
            }}
            className="inline-flex h-11 flex-[1.4] items-center justify-center gap-2 rounded-md text-[14px] font-medium text-white hover:opacity-90"
            style={{ background: C.primary }}
          >
            Apply Filters
            {pending > 0 && (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-white/25 px-1 text-[11px] font-semibold">
                {pending}
              </span>
            )}
          </button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

export function PanelSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: Array<{ value: string; label: string }>
}) {
  return (
    <label className="flex flex-col gap-2">
      <span className="text-[14px] font-medium" style={{ color: C.ink }}>
        {label}
      </span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-11 w-full rounded-md bg-white px-3 text-[13.5px]" style={{ borderColor: C.line, color: C.ink }}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-[300px]">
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

export function DateField({ label, value, onChange }: { label: string; value: string | null; onChange: (value: string | null) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[12px]" style={{ color: C.ink2 }}>
        {label}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            className="flex h-11 items-center gap-2 rounded-md border bg-white px-3 text-left text-[13px] hover:bg-gray-50"
            style={{ borderColor: C.line, color: value ? C.ink : C.muted }}
          >
            <CalendarDays className="h-4 w-4 flex-none" style={{ color: C.muted }} />
            {value ? format(parseISO(value), "MMM d, yyyy") : "Any date"}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar
            mode="single"
            selected={value ? parseISO(value) : undefined}
            defaultMonth={value ? parseISO(value) : undefined}
            onSelect={(d) => {
              onChange(d ? format(d, "yyyy-MM-dd") : null)
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}


// --------------------------------------------------------------- KPI card

export function KpiCard({
  tone,
  title,
  value,
  note,
  icon,
}: {
  tone: keyof typeof KPI_TONES
  title: string
  value: string
  note: string
  icon: React.ReactNode
}) {
  const t = KPI_TONES[tone]
  return (
    <div className="flex items-center gap-3 rounded-xl border border-l-4 px-4 py-3.5" style={{ background: t.bg, borderColor: t.border }}>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold" style={{ color: C.ink }}>
          {title}
        </div>
        <div className="mt-1.5 text-[20px] font-semibold leading-none" style={{ color: t.value }}>
          {value}
        </div>
        <div className="mt-1 truncate text-[11.5px]" style={{ color: C.muted }} title={note}>
          {note}
        </div>
      </div>
      <span className="grid h-10 w-10 flex-none place-items-center rounded-lg bg-white shadow-sm" style={{ color: t.icon }}>
        {icon}
      </span>
    </div>
  )
}


export function ChangeCell({ pct, prevDate }: { pct: number | null; prevDate: string | null }) {
  if (pct === null) {
    return (
      <span style={{ color: C.muted }} title="No validated price about a week before this one">
        -
      </span>
    )
  }
  const flat = Math.abs(pct) < FLAT_BAND
  const up = pct > 0
  const color = flat ? C.muted : up ? C.up : C.down
  return (
    <span className="font-medium" style={{ color }} title={prevDate ? `vs ${longDay(prevDate)}` : undefined}>
      {flat ? "–" : up ? "▲" : "▼"} {Math.abs(pct).toFixed(1)}%
    </span>
  )
}


// --------------------------------------------------------------- pagination

export function pageList(page: number, count: number): Array<number | "gap"> {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1)
  const pages = new Set([1, 2, 3, page - 1, page, page + 1, count].filter((p) => p >= 1 && p <= count))
  const sorted = [...pages].sort((a, b) => a - b)
  const out: Array<number | "gap"> = []
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push("gap")
    out.push(p)
  })
  return out
}

export function Pagination({ page, pageCount, onPage }: { page: number; pageCount: number; onPage: (page: number) => void }) {
  const base = "inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-md border px-2 text-[12.5px] transition-colors"
  return (
    <nav className="ml-auto flex flex-wrap items-center gap-1.5" aria-label="Pagination">
      <button
        onClick={() => onPage(page - 1)}
        disabled={page <= 1}
        className={`${base} hover:bg-gray-50 disabled:opacity-40`}
        style={{ borderColor: C.line, color: C.ink2 }}
      >
        <ChevronLeft className="h-3.5 w-3.5" /> Previous
      </button>
      {pageList(page, pageCount).map((p, i) =>
        p === "gap" ? (
          <span key={`gap-${i}`} className={base} style={{ borderColor: C.line, color: C.muted }}>
            …
          </span>
        ) : (
          <button
            key={p}
            onClick={() => onPage(p)}
            aria-current={p === page ? "page" : undefined}
            className={`${base} ${p === page ? "" : "hover:bg-gray-50"}`}
            style={p === page ? { background: C.primary, borderColor: C.primary, color: "#fff" } : { borderColor: C.line, color: C.ink2 }}
          >
            {p}
          </button>
        )
      )}
      <button
        onClick={() => onPage(page + 1)}
        disabled={page >= pageCount}
        className={`${base} hover:bg-gray-50 disabled:opacity-40`}
        style={{ borderColor: C.line, color: C.ink2 }}
      >
        Next <ChevronRight className="h-3.5 w-3.5" />
      </button>
    </nav>
  )
}

// ------------------------------------------------------------ column filter

/** Number of rows per id, e.g. how many table rows each commodity has. */
export function countBy<T>(rows: T[], key: (row: T) => number) {
  const counts = new Map<number, number>()
  for (const r of rows) counts.set(key(r), (counts.get(key(r)) ?? 0) + 1)
  return counts
}

/**
 * Funnel menu in a table header (Figma "All Commodity" / "All Market"): an
 * "All" row plus one checkbox per option with its row count. Ticks are a draft
 * until "Apply". No ticks (or every tick) means no filter.
 */
export function ColumnFilter({
  label,
  allLabel,
  options,
  selected,
  onChange,
}: {
  label: string
  /** Text of the first row, e.g. "All Commodity". */
  allLabel: string
  options: Array<{ id: number; label: string; count: number }>
  selected: Set<number>
  onChange: (next: Set<number>) => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Set<number>>(selected)
  const active = selected.size > 0
  const sorted = useMemo(
    () => [...options].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    [options]
  )
  const total = options.reduce((sum, o) => sum + o.count, 0)
  const allOn = draft.size === 0

  const toggle = (id: number) => {
    const next = new Set(draft)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    // ticking every option is the same as "All"
    setDraft(next.size === options.length ? new Set() : next)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(new Set(selected)) // start from what is applied
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <button className="inline-flex items-center gap-1.5 hover:text-gray-900" style={{ color: active ? C.primary : undefined }}>
          {label}
          <Filter className="h-3.5 w-3.5" fill={active ? C.primary : "none"} />
          {active && <span className="text-[11px] font-semibold">({selected.size})</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[260px] overflow-hidden rounded-xl p-0">
        <div className="max-h-[320px] overflow-y-auto">
          <FilterRow
            checked={allOn}
            label={allLabel}
            count={total}
            highlight={allOn}
            onClick={() => setDraft(new Set())}
          />
          {sorted.map((o) => (
            <FilterRow key={o.id} checked={!allOn && draft.has(o.id)} label={o.label} count={o.count} onClick={() => toggle(o.id)} />
          ))}
        </div>
        <div className="flex justify-end border-t px-4 py-3" style={{ borderColor: C.line, background: "#F9FAFB" }}>
          <button
            onClick={() => {
              onChange(draft)
              setOpen(false)
            }}
            className="h-9 min-w-[72px] rounded-md px-4 text-[13.5px] font-semibold text-white transition-opacity hover:opacity-90"
            style={{ background: C.primary }}
          >
            Apply
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function FilterRow({
  checked,
  label,
  count,
  highlight = false,
  onClick,
}: {
  checked: boolean
  label: string
  count: number
  highlight?: boolean
  onClick: () => void
}) {
  return (
    <button
      role="checkbox"
      aria-checked={checked}
      onClick={onClick}
      className="flex w-full items-center gap-3 border-b px-4 py-2.5 text-left text-[13px] last:border-b-0 hover:bg-gray-50"
      style={{
        borderColor: C.line,
        background: highlight ? C.primarySoft : undefined,
        color: highlight ? C.primary : C.ink,
        fontWeight: highlight ? 600 : 400,
      }}
    >
      <span
        className="grid h-[18px] w-[18px] flex-none place-items-center rounded-[4px] border-2"
        style={checked ? { background: C.primary, borderColor: C.primary } : { borderColor: "#9CA3AF", background: "#fff" }}
      >
        {checked && <Check className="h-3 w-3 text-white" strokeWidth={3.5} />}
      </span>
      <span className="min-w-0 flex-1">{label}</span>
      {highlight && <CircleCheck className="h-4 w-4 flex-none" fill={C.primary} stroke="#fff" />}
      <span
        className="flex-none rounded-full px-2 py-0.5 text-[11.5px] tabular-nums"
        style={highlight ? { background: "#DCFCE7", color: C.primary, fontWeight: 600 } : { background: "#F3F4F6", color: C.ink2, fontWeight: 500 }}
      >
        {formatNumber(count)}
      </span>
    </button>
  )
}
