// The location catalog behind the registry filters (region -> zone -> woreda -> kebele):
// the OAN geography in Master Data, which every registry records. Unlike the map
// boundaries (server/boundaries.ts), it reaches kebeles. Codes are Master Data
// unit ids, P-codes such as ET04 and ET0401, the same codes the registry charts filter on.
import { getUnits, LEVELS, type Level, type Unit } from "./master-data"

export interface GeoUnit {
  id: string
  name: string
}

const byName = (a: GeoUnit, b: GeoUnit) => a.name.localeCompare(b.name)

/** Units of a level grouped by parent id ("" for regions), each list sorted by name. */
function index(units: Unit[]): Map<string, GeoUnit[]> {
  const byParent = new Map<string, GeoUnit[]>()
  for (const unit of units) {
    const parent = unit.parent_unit_id ?? ""
    const list = byParent.get(parent) ?? []
    list.push({ id: unit.unit_id, name: unit.name })
    byParent.set(parent, list)
  }
  for (const list of byParent.values()) list.sort(byName)
  return byParent
}

// Rebuilt only when Master Data hands out a new unit list (it replaces the lists on refresh).
const built = new Map<Level, { units: Unit[]; index: Map<string, GeoUnit[]>; all: GeoUnit[] }>()

/** The units of a level under a parent; regions take no parent. */
export async function geoChildren(level: Level, parent = ""): Promise<GeoUnit[]> {
  const units = await getUnits(level)
  let entry = built.get(level)
  if (entry?.units !== units) {
    const byParent = index(units)
    entry = { units, index: byParent, all: [...byParent.values()].flat().sort(byName) }
    built.set(level, entry)
  }
  return level === "regions" ? entry.all : entry.index.get(parent) ?? []
}

export const isGeoLevel = (value: string): value is Level => Object.hasOwn(LEVELS, value)
