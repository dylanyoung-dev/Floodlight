import ELK from 'elkjs/lib/elk.bundled.js'
import type { ElkNode } from 'elkjs/lib/elk-api'
import { groupId, type SchemaGroup, type SchemaLevel, type Table } from '../../../shared/schema'

// One level of a relational schema's ERD (shared/schema.ts schemaLevel): each table a box of its
// columns, each group a box listing its tables, a line for each pair joined by foreign keys, laid out
// by ELK so related ones sit together. Those with no keys either way go in a grid beside the rest.
//
// Hubs (tables most others point at: organizations, users…) would pull every table into one long
// column, so they're left out of the layout: they sit in a row on top, and their lines are drawn only
// when a table on either end is lit (hub lines are marked hub).

export const TABLE_W = 260
export const HEAD_H = 34
export const ROW_H = 22
const PAD_B = 8
export const tableHeight = (t: Table): number => HEAD_H + Math.max(1, t.columns.length) * ROW_H + PAD_B

export const GROUP_ROWS = 8 // a group's box lists its first tables
export const groupHeight = (g: SchemaGroup): number => HEAD_H + 26 + Math.min(GROUP_ROWS, g.tables.length) * ROW_H + (g.tables.length > GROUP_ROWS ? ROW_H : 0) + PAD_B

// A box on the ERD: a table, or a group standing for every table under it.
export interface ErdItem {
  id: string // the table's name, or groupId(path)
  table?: Table
  group?: SchemaGroup
  x: number
  y: number
  h: number
}
export interface ErdLine {
  id: string
  from: string // the item with the foreign keys
  to: string // the item they reference
  keys: { column: string; references: string }[]
  points: { x: number; y: number }[]
  hub?: boolean // to a hub: shown only when lit
}

const elk = new ELK()

export async function layoutErd(level: SchemaLevel): Promise<{ items: ErdItem[]; lines: ErdLine[]; hubs: string[] }> {
  const all: Omit<ErdItem, 'x' | 'y'>[] = [
    ...level.groups.map((g) => ({ id: groupId(g.path), group: g, h: groupHeight(g) })),
    ...level.tables.map((t) => ({ id: t.name, table: t, h: tableHeight(t) }))
  ]
  const lines = new Map<string, Omit<ErdLine, 'points'>>(level.links.map((l) => [`${l.from}>${l.to}`, { id: `${l.from}>${l.to}`, ...l }]))
  // A hub: pointed at by at least 10 others, and by over a tenth of them.
  const refs = new Map<string, number>()
  for (const l of lines.values()) refs.set(l.to, (refs.get(l.to) ?? 0) + 1)
  const hubs = new Set([...refs].filter(([, n]) => n >= 10 && n > all.length / 10).map(([t]) => t))
  for (const l of lines.values()) if (hubs.has(l.to) || hubs.has(l.from)) (l as ErdLine).hub = true
  const laidLines = [...lines.values()].filter((l) => !(l as ErdLine).hub)
  const joined = new Set(laidLines.flatMap((l) => [l.from, l.to]))
  const linked = all.filter((t) => joined.has(t.id) && !hubs.has(t.id))
  const loose = all.filter((t) => !joined.has(t.id) && !hubs.has(t.id))
  const hubItems = all.filter((t) => hubs.has(t.id))

  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN', // layers as rows: with the aspect ratio, a screen-shaped ERD
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.spacing.nodeNodeBetweenLayers': '80',
      'elk.spacing.nodeNode': '30',
      'elk.spacing.edgeNode': '16',
      'elk.spacing.edgeEdge': '8',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.separateConnectedComponents': 'true',
      'elk.spacing.componentComponent': '60',
      'elk.aspectRatio': '2.4' // clusters packed to about the screen's shape
    },
    // Lines point from the referenced item to the one holding the keys, so parents come first.
    children: linked.map((t) => ({ id: t.id, width: TABLE_W, height: t.h })),
    edges: laidLines.map((l) => ({ id: l.id, sources: [l.to], targets: [l.from] }))
  }
  const out: ElkNode = linked.length ? await elk.layout(graph) : { id: 'root', children: [], edges: [] }
  // The hubs in a row on top, the rest under them.
  const hubH = hubItems.length ? Math.max(...hubItems.map((t) => t.h)) + 120 : 0
  const placed: ErdItem[] = hubItems.map((t, i) => ({ ...t, x: i * (TABLE_W + 60), y: 0 }))
  for (const n of out.children ?? []) placed.push({ ...linked.find((t) => t.id === n.id)!, x: n.x ?? 0, y: (n.y ?? 0) + hubH })
  const routed: ErdLine[] = laidLines.map((l) => {
    const e = (out.edges ?? []).find((x) => x.id === l.id) as
      { sections?: { startPoint: { x: number; y: number }; endPoint: { x: number; y: number }; bendPoints?: { x: number; y: number }[] }[] } | undefined
    const s = e?.sections?.[0]
    return { ...l, points: s ? [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map((p) => ({ x: p.x, y: p.y + hubH })) : [] }
  })

  // The tables with no keys either way: a grid beside the rest, about as tall as it (screens are
  // wider than tall), or on their own when nothing is linked.
  if (loose.length) {
    const right = placed.reduce((m, p) => Math.max(m, p.x + TABLE_W), 0)
    const bottom = placed.reduce((m, p) => Math.max(m, p.y + p.h), 0)
    const avg = loose.reduce((n, t) => n + t.h, 0) / loose.length + 30
    const rows = placed.length ? Math.max(1, Math.round(bottom / avg)) : Math.max(1, Math.round(Math.sqrt(loose.length / 2.4)))
    const cols = Math.ceil(loose.length / rows)
    const x0 = placed.length ? right + 120 : 0
    let y = 0
    for (let i = 0; i < loose.length; i += cols) {
      const row = loose.slice(i, i + cols)
      row.forEach((t, j) => placed.push({ ...t, x: x0 + j * (TABLE_W + 30), y }))
      y += Math.max(...row.map((t) => t.h)) + 30
    }
  }
  // Hub lines: down from the hub, across, and into the top of the table holding the key.
  const at = new Map(placed.map((p) => [p.id, p]))
  for (const l of lines.values()) {
    if (!(l as ErdLine).hub) continue
    const a = at.get(l.to)
    const b = at.get(l.from)
    if (!a || !b) continue
    const ax = a.x + TABLE_W / 2
    const bx = b.x + TABLE_W / 2
    const pts =
      b.y > a.y + a.h
        ? [
            { x: ax, y: a.y + a.h },
            { x: ax, y: a.y + a.h + 40 },
            { x: bx, y: a.y + a.h + 40 },
            { x: bx, y: b.y }
          ]
        : [
            { x: a.x + TABLE_W, y: a.y + HEAD_H / 2 },
            { x: b.x, y: b.y + HEAD_H / 2 }
          ]
    routed.push({ ...l, points: pts, hub: true })
  }
  return { items: placed, lines: routed, hubs: [...hubs] }
}
