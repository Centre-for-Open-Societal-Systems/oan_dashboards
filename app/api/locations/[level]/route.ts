import { NextResponse } from "next/server"
import { geoChildren, isGeoLevel } from "@/server/geo-catalog"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// The registry filters' places, from Master Data: /locations/regions, /locations/zones?parent=ET04, ...
export async function GET(request: Request, { params }: { params: Promise<{ level: string }> }) {
  const { level } = await params
  const parent = (new URL(request.url).searchParams.get("parent") ?? "").toUpperCase()
  if (!isGeoLevel(level) || !/^[A-Z0-9]{0,16}$/.test(parent)) {
    return NextResponse.json({ error: "Unknown place" }, { status: 404 })
  }
  try {
    return NextResponse.json({ units: await geoChildren(level, parent) })
  } catch (error) {
    console.error("[locations] failed:", error)
    return NextResponse.json({ error: "Locations unavailable" }, { status: 502 })
  }
}
