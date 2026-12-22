import { NextResponse } from "next/server"
import { getServiceChart, serviceForChart } from "@/server/dashboard-services"
import { accessRefusal, filtersFor } from "@/server/chart-api"
import { accessToken } from "@/lib/iam"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: Request, { params }: { params: Promise<{ chartId: string }> }) {
  const { chartId } = await params
  if (!serviceForChart(chartId)) {
    return NextResponse.json({ success: false, error: "Unknown chart" }, { status: 404 })
  }
  const token = accessToken(request.headers.get("cookie")) ?? ""
  const denied = await accessRefusal(token, [chartId])
  if (denied) return denied
  try {
    const data = await getServiceChart(chartId, filtersFor(new URL(request.url).searchParams), token)
    return NextResponse.json({ chartName: chartId, success: true, data, error: null })
  } catch (error) {
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : "Chart unavailable" }, { status: 502 })
  }
}
