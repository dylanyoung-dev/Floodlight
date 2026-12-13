import ELK from 'elkjs/lib/elk.bundled.js'
import type { ElkNode } from 'elkjs/lib/elk-api'
import type { Collection } from '../../../shared/schema'

// A key-value or document schema's diagram (DynamoDB, Mongo…). Tables there don't join by foreign
// keys: they relate through the keys they're queried by. So beside the tables are the keys two or more
// of them share (profileId, siteId…), each with a line to every table that uses it, saying how: as its
// partition key, sort key, an index's key, or an attribute. Generic key names (pk, sk, id) say nothing
// about what's shared, so they stay inside their tables.

export const KV_TABLE_W = 260
export const KV_KEY_W = 168
export const KV_KEY_H = 46
const HEAD = 34
const ROW = 22
const PAD = 10

const GENERIC = /^(pk|sk|id|_id|key|hash|range|gsi\d*(pk|sk)|lsi\d*(pk|sk)|partitionkey|sortkey|type|data)$/i

export type KvRole = 'PK' | 'SK' | 'index' | 'attribute'
export interface KvUse {
  table: string
  role: KvRole
  index?: string // the index, for an index's key
  part?: 'PK' | 'SK' // which part of the index
}
export interface SharedKey {
  name: string
  uses: KvUse[]
}

// The keys two or more tables share, and how each uses it.
export function sharedKeys(collections: Collection[]): SharedKey[] {
  const by = new Map<string, KvUse[]>()
  const add = (name: string | undefined, use: KvUse): void => {
    if (!name || GENERIC.test(name)) return
    const uses = by.get(name) ?? []
    if (!uses.some((u) => u.table === use.table && u.role === use.role && u.index === use.index)) uses.push(use)
    by.set(name, uses)
  }
  for (const c of collections) {
    add(c.partitionKey?.name, { table: c.name, role: 'PK' })
    add(c.sortKey?.name, { table: c.name, role: 'SK' })
    for (const x of c.indexes ?? []) {
      add(x.partitionKey?.name, { table: c.name, role: 'index', index: x.name, part: 'PK' })
      add(x.sortKey?.name, { table: c.name, role: 'index', index: x.name, part: 'SK' })
    }
    for (const a of c.attributes ?? []) add(a.name, { table: c.name, role: 'attribute' })
  }
  // A key used only as a plain attribute everywhere isn't something the tables are queried by.
  return [...by]
    .map(([name, uses]) => ({ name, uses }))
    .filter((k) => new Set(k.uses.map((u) => u.table)).size >= 2 && k.uses.some((u) => u.role !== 'attribute'))
    .sort((a, b) => b.uses.length - a.uses.length || a.name.localeCompare(b.name))
}

export const ATTR_ROWS = 4 // a table's box lists its first attributes
export function kvTableHeight(c: Collection): number {
  const keys = 1 + (c.sortKey ? 1 : 0)
  const idx = c.indexes?.length ?? 0
  const attrs = Math.min(ATTR_ROWS, c.attributes?.length ?? 0) + ((c.attributes?.length ?? 0) > ATTR_ROWS ? 1 : 0)
  return HEAD + (keys + idx + attrs + (c.ttl ? 1 : 0)) * ROW + (idx ? 18 : 0) + (attrs ? 18 : 0) + PAD
}

export const keyId = (name: string): string => `key:${name}`
export interface KvItem {
  id: string // the table's name, or keyId(name)
  table?: Collection
  key?: SharedKey
  x: number
  y: number
  w: number
  h: number
}
export interface KvLine {
  id: string
  from: string // keyId
  to: string // the table
  use: KvUse
  points: { x: number; y: number }[]
}
export const roleLabel = (u: KvUse): string => (u.role === 'index' ? `${u.index} ${u.part}` : u.role === 'attribute' ? 'attribute' : u.role)

const elk = new ELK()

// Keys on the left, the tables that use them to their right; tables sharing no key in a grid below.
export async function layoutKv(collections: Collection[]): Promise<{ items: KvItem[]; lines: KvLine[]; keys: SharedKey[] }> {
  const keys = sharedKeys(collections)
  const lines: Omit<KvLine, 'points'>[] = keys.flatMap((k) => k.uses.map((u, i) => ({ id: `${keyId(k.name)}>${u.table}>${i}`, from: keyId(k.name), to: u.table, use: u })))
  const joined = new Set(lines.map((l) => l.to))
  const linked = collections.filter((c) => joined.has(c.name))
  const loose = collections.filter((c) => !joined.has(c.name))

  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.spacing.nodeNodeBetweenLayers': '150',
      'elk.spacing.nodeNode': '24',
      'elk.spacing.edgeNode': '16',
      'elk.spacing.edgeEdge': '8',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.separateConnectedComponents': 'true',
      'elk.spacing.componentComponent': '56',
      'elk.aspectRatio': '2.2'
    },
    children: [
      ...keys.map((k) => ({ id: keyId(k.name), width: KV_KEY_W, height: KV_KEY_H })),
      ...linked.map((c) => ({ id: c.name, width: KV_TABLE_W, height: kvTableHeight(c) }))
    ],
    edges: lines.map((l) => ({ id: l.id, sources: [l.from], targets: [l.to] }))
  }
  const out: ElkNode = keys.length ? await elk.layout(graph) : { id: 'root', children: [], edges: [] }
  const items: KvItem[] = (out.children ?? []).map((n) => {
    const key = keys.find((k) => keyId(k.name) === n.id)
    const table = key ? undefined : linked.find((c) => c.name === n.id)
    return { id: n.id, ...(key ? { key } : { table }), x: n.x ?? 0, y: n.y ?? 0, w: n.width ?? 0, h: n.height ?? 0 }
  })
  const routed: KvLine[] = lines.map((l) => {
    const e = (out.edges ?? []).find((x) => x.id === l.id) as { sections?: { startPoint: { x: number; y: number }; endPoint: { x: number; y: number }; bendPoints?: { x: number; y: number }[] }[] } | undefined
    const s = e?.sections?.[0]
    return { ...l, points: s ? [s.startPoint, ...(s.bendPoints ?? []), s.endPoint] : [] }
  })

  // The rest: a grid under the linked ones (or on its own), about as wide as they are.
  if (loose.length) {
    const right = items.reduce((m, p) => Math.max(m, p.x + p.w), 0)
    const top = items.length ? items.reduce((m, p) => Math.max(m, p.y + p.h), 0) + 80 : 0
    const cols = Math.max(1, Math.min(loose.length, right ? Math.floor((right + 30) / (KV_TABLE_W + 30)) : Math.ceil(Math.sqrt(loose.length * 2))))
    const heights: number[] = new Array(cols).fill(top)
    loose.forEach((c, i) => {
      const col = i % cols
      const h = kvTableHeight(c)
      items.push({ id: c.name, table: c, x: col * (KV_TABLE_W + 30), y: heights[col], w: KV_TABLE_W, h })
      heights[col] += h + 30
    })
  }
  return { items, lines: routed, keys }
}
