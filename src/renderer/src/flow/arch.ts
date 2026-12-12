import ELK from 'elkjs/lib/elk.bundled.js'
import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api'
import type { NodeRole, Surface } from '../../../shared/types'
import { platformOf } from '../../../shared/map'

// The flow view: an architecture diagram laid out from the links, not from layers or hand-made groups.
// ELK's layered layout puts what calls into what in order (entry points first, ends last when a node's
// role says so) and routes the lines around the nodes. Nodes that share a platform (AWS, Cloudflare,
// Vercel) or a type collapse into one node with their links rolled up; opened, it's a box of its nodes.

export type Direction = 'RIGHT' | 'DOWN'
export type CollapseBy = 'platform' | 'type' | 'none'

interface Link {
  from: string
  to: string
  mocked?: boolean
  label?: string
}

export const NODE_W = 168
export const NODE_H = 60
const HEAD = 34 // a box's header
const PAD = 16
const GAP = 16
const LOOSE_COLS = 4 // nodes with no links, in a grid in their own box

export interface ArchItem {
  id: string
  kind: 'node' | 'group' | 'box' | 'loose'
  parent?: string
  x: number // relative to the parent, when there is one
  y: number
  w: number
  h: number
  surface?: Surface // a node
  key?: string // a group or box: what its nodes share
  members?: Surface[] // a group or box
}
export interface ArchLine {
  id: string
  from: string // node or group ids, after collapsing
  to: string
  count: number // links it stands for
  mocked: boolean // every one of them is mocked
  label?: string // the link's own label, when it stands for one
  links: { from: string; to: string }[] // the links it stands for, by their own ends
  points: { x: number; y: number }[] // absolute
}

const keyOf = (s: Surface, by: CollapseBy): string | undefined => (by === 'platform' ? platformOf(s.tech?.stack) : by === 'type' ? s.tech?.type : undefined)

export interface Plan {
  items: Omit<ArchItem, 'x' | 'y' | 'w' | 'h'>[] // what goes on the map, before it's placed
  lines: Omit<ArchLine, 'points'>[]
  rep: Map<string, string> // node id → the id that stands for it on the map (itself, or its collapsed group)
}

// What's on the map: each node on its own, or in a group (collapsed) or box (open) with the nodes it
// shares a platform or type with; links between them rolled up to what stands for their ends.
export function plan(surfaces: Surface[], links: Link[], by: CollapseBy, open: Set<string>): Plan {
  const byKey = new Map<string, Surface[]>()
  for (const s of surfaces) {
    const k = keyOf(s, by)
    if (k) byKey.set(k, [...(byKey.get(k) ?? []), s])
  }
  const items: Plan['items'] = []
  const rep = new Map<string, string>()
  const grouped = new Set<string>()
  for (const [key, members] of byKey) {
    if (members.length < 2) continue // a group of one is just the node
    const id = open.has(key) ? `box:${key}` : `group:${key}`
    items.push({ id, kind: open.has(key) ? 'box' : 'group', key, members })
    for (const m of members) {
      grouped.add(m.id)
      if (open.has(key)) items.push({ id: m.id, kind: 'node', parent: id, surface: m })
      rep.set(m.id, open.has(key) ? m.id : id)
    }
  }
  for (const s of surfaces) {
    if (grouped.has(s.id)) continue
    items.push({ id: s.id, kind: 'node', surface: s })
    rep.set(s.id, s.id)
  }
  // Links rolled up: one line per pair of ends, counting the links it stands for.
  const lines = new Map<string, Omit<ArchLine, 'points'>>()
  for (const e of links) {
    const from = rep.get(e.from)
    const to = rep.get(e.to)
    if (!from || !to || from === to) continue
    const id = `${from}>${to}`
    const had = lines.get(id)
    if (had) {
      had.count++
      had.links.push({ from: e.from, to: e.to })
      had.mocked &&= !!e.mocked
      had.label = undefined
    } else lines.set(id, { id, from, to, count: 1, mocked: !!e.mocked, label: e.label, links: [{ from: e.from, to: e.to }] })
  }
  // Nodes with no links at all go together in one box, out of the flow's way.
  const linked = new Set([...lines.values()].flatMap((l) => [l.from, l.to]))
  const loose = items.filter((i) => !i.parent && i.kind !== 'box' && !linked.has(i.id))
  if (loose.length > 1) {
    items.push({ id: 'loose', kind: 'loose', members: loose.flatMap((i) => (i.surface ? [i.surface] : (i.members ?? []))) })
    for (const i of loose) i.parent = 'loose'
  }
  return { items, lines: [...lines.values()], rep }
}

const elk = new ELK()

// Places everything with ELK and routes the lines. roles: set by hand; entry points go first, ends last.
// extra: more ELK options for a particular view.
export async function place(p: Plan, roles: Map<string, NodeRole>, dir: Direction, extra: Record<string, string> = {}): Promise<{ items: ArchItem[]; lines: ArchLine[] }> {
  const roleOf = (i: Plan['items'][number]): NodeRole | undefined => {
    const rs = (i.surface ? [i.surface] : (i.members ?? [])).map((s) => roles.get(s.id))
    return rs.length && rs.every((r) => r === rs[0]) ? rs[0] : undefined
  }
  // ELK refuses a first-layer node with a line into it (a test suite pointing at an entry point, say), or
  // a last-layer node with a line out, and then lays out nothing: pin only the ones it will accept.
  // (A box counts its contents as itself.)
  const inside = (id: string): Set<string> => {
    const ids = new Set([id])
    for (let grew = true; grew; ) {
      grew = false
      for (const x of p.items) if (x.parent && ids.has(x.parent) && !ids.has(x.id)) (ids.add(x.id), (grew = true))
    }
    return ids
  }
  const constraint = (i: Plan['items'][number]): Record<string, string> => {
    const r = roleOf(i)
    if (r !== 'entry' && r !== 'end') return {}
    const own = inside(i.id)
    const crossing = p.lines.some((l) => (r === 'entry' ? own.has(l.to) && !own.has(l.from) : own.has(l.from) && !own.has(l.to)))
    return crossing ? {} : { 'elk.layered.layering.layerConstraint': r === 'entry' ? 'FIRST' : 'LAST' }
  }
  const size = (i: Plan['items'][number]): { width: number; height: number } => {
    if (i.kind === 'loose') {
      const n = p.items.filter((x) => x.parent === 'loose').length
      const cols = Math.min(LOOSE_COLS, n)
      return { width: 2 * PAD + cols * NODE_W + (cols - 1) * GAP, height: HEAD + PAD + Math.ceil(n / LOOSE_COLS) * (NODE_H + GAP) - GAP + PAD }
    }
    return { width: NODE_W, height: NODE_H }
  }
  const node = (i: Plan['items'][number]): ElkNode => {
    if (i.kind === 'box')
      return {
        id: i.id,
        layoutOptions: { 'elk.padding': `[top=${HEAD + 6},left=${PAD},bottom=${PAD},right=${PAD}]`, ...constraint(i) },
        children: p.items.filter((c) => c.parent === i.id).map(node)
      }
    return { id: i.id, ...size(i), layoutOptions: constraint(i) }
  }
  // Each line sits in the box both its ends are in, or at the top: ELK gives its points relative to that.
  const parentOf = new Map(p.items.map((i) => [i.id, i.parent]))
  const home = (l: Plan['lines'][number]): string | undefined => {
    const a = parentOf.get(l.from)
    return a && a !== 'loose' && a === parentOf.get(l.to) ? a : undefined
  }
  const edgesIn = (box: string | undefined): ElkExtendedEdge[] => p.lines.filter((l) => home(l) === box).map((l) => ({ id: l.id, sources: [l.from], targets: [l.to] }))
  const top = p.items.filter((i) => !i.parent || i.parent === undefined).map(node)
  for (const n of top) if (n.children) n.edges = edgesIn(n.id)
  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': dir,
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.spacing.nodeNodeBetweenLayers': dir === 'RIGHT' ? '150' : '90',
      'elk.spacing.nodeNode': '26',
      'elk.spacing.edgeNode': '18',
      'elk.spacing.edgeEdge': '10',
      // Room before each node for the label of the line coming into it (left to right, labels are wide).
      'elk.layered.spacing.edgeNodeBetweenLayers': dir === 'RIGHT' ? '96' : '34',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.separateConnectedComponents': 'false',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      ...extra
    },
    children: top,
    edges: edgesIn(undefined)
  }
  const out = await elk.layout(graph)

  const items: ArchItem[] = []
  const at = new Map<string, { x: number; y: number }>() // absolute top-left of each box, for its lines
  const walk = (n: ElkNode, parent: string | undefined, ox: number, oy: number): void => {
    const src = p.items.find((i) => i.id === n.id)!
    items.push({ ...src, parent, x: n.x ?? 0, y: n.y ?? 0, w: n.width ?? NODE_W, h: n.height ?? NODE_H })
    at.set(n.id, { x: ox + (n.x ?? 0), y: oy + (n.y ?? 0) })
    for (const c of n.children ?? []) walk(c, n.id, ox + (n.x ?? 0), oy + (n.y ?? 0))
  }
  for (const n of out.children ?? []) walk(n, undefined, 0, 0)
  // The loose nodes, in a grid in their box.
  p.items
    .filter((i) => i.parent === 'loose')
    .forEach((i, n) => items.push({ ...i, x: PAD + (n % LOOSE_COLS) * (NODE_W + GAP), y: HEAD + Math.floor(n / LOOSE_COLS) * (NODE_H + GAP), w: NODE_W, h: NODE_H }))

  const routes = new Map<string, { x: number; y: number }[]>()
  const collect = (n: ElkNode, ox: number, oy: number): void => {
    for (const e of n.edges ?? []) {
      const s = (e as ElkExtendedEdge).sections?.[0]
      if (s) routes.set(e.id, [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map((pt) => ({ x: pt.x + ox, y: pt.y + oy })))
    }
    for (const c of n.children ?? []) if (c.children) collect(c, at.get(c.id)!.x, at.get(c.id)!.y)
  }
  collect(out, 0, 0)
  return { items, lines: p.lines.map((l) => ({ ...l, points: routes.get(l.id) ?? [] })) }
}
