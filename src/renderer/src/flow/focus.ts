import type { Placed } from './layout'

// With dozens of links the map can't show every line in colour and stay readable. Three ways to show them:
//  - focus (the default): every line thin and grey with no label; hover or select a node (or select a
//    group) and its lines light up in colour with their labels, and the cards it isn't linked to fade;
//  - groups: with nothing picked, one line per pair of groups with how many links it stands for; picking
//    a node or group shows only its lines;
//  - all: every line in colour, fading the ones that don't touch what's picked.
export type LineShow = 'focus' | 'groups' | 'all'

interface Link {
  from: string
  to: string
  mocked?: boolean
}

export interface Bundle {
  from: string // group ids
  to: string
  count: number
  mocked: boolean // every link in it is mocked
  via: { from: string; to: string } // one of its links: the map hangs the line on those two cards
}

// The nodes in focus: hovered, selected, or every node of the selected group. Null when nothing is.
export function litNodes(placed: Placed[], p: { selected?: string | null; hover?: string | null; group?: string | null }): Set<string> | null {
  const lit = new Set<string>()
  const onMap = new Set(placed.flatMap((g) => g.cards.map((c) => c.surface.id)))
  for (const id of [p.selected, p.hover]) if (id && onMap.has(id)) lit.add(id)
  if (p.group) for (const c of placed.find((g) => g.group.id === p.group)?.cards ?? []) lit.add(c.surface.id)
  return lit.size ? lit : null
}

// The nodes the lit ones link to, with the lit ones: what stays bright.
export function linkedTo(lit: Set<string>, links: Link[]): Set<string> {
  const out = new Set(lit)
  for (const e of links) {
    if (lit.has(e.from)) out.add(e.to)
    if (lit.has(e.to)) out.add(e.from)
  }
  return out
}

// One line per pair of groups (either way round counts separately); links inside one group draw nothing.
export function bundles(links: Link[], placed: Placed[]): Bundle[] {
  const groupOf = new Map(placed.flatMap((g) => g.cards.map((c) => [c.surface.id, g.group.id] as const)))
  const byPair = new Map<string, Bundle>()
  for (const e of links) {
    const a = groupOf.get(e.from)
    const b = groupOf.get(e.to)
    if (!a || !b || a === b) continue
    const key = `${a}>${b}`
    const had = byPair.get(key)
    if (had) {
      had.count++
      had.mocked &&= !!e.mocked
    } else byPair.set(key, { from: a, to: b, count: 1, mocked: !!e.mocked, via: { from: e.from, to: e.to } })
  }
  return [...byPair.values()]
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

// Where each bundle leaves its group (bottom edge) and enters the other (top edge), spread along the
// edge in the order of where they're going, so bundles from one group don't start on top of each other.
export function bundleEnds(list: Bundle[], zones: Map<string, Box>): Map<Bundle, { out: { x: number; y: number }; in: { x: number; y: number } }> {
  const centre = (id: string): number => (zones.get(id) ? zones.get(id)!.x + zones.get(id)!.w / 2 : 0)
  const spread = (side: 'from' | 'to'): Map<Bundle, number> => {
    const at = new Map<Bundle, number>()
    const bySide = new Map<string, Bundle[]>()
    for (const b of list) bySide.set(b[side], [...(bySide.get(b[side]) ?? []), b])
    for (const [g, bs] of bySide) {
      const z = zones.get(g)
      if (!z) continue
      bs.sort((p, q) => centre(side === 'from' ? p.to : p.from) - centre(side === 'from' ? q.to : q.from))
      bs.forEach((b, i) => at.set(b, Math.round(z.x + (z.w * (i + 1)) / (bs.length + 1))))
    }
    return at
  }
  const outX = spread('from')
  const inX = spread('to')
  const ends = new Map<Bundle, { out: { x: number; y: number }; in: { x: number; y: number } }>()
  for (const b of list) {
    const f = zones.get(b.from)
    const t = zones.get(b.to)
    if (!f || !t) continue
    ends.set(b, { out: { x: outX.get(b)!, y: f.y + f.h }, in: { x: inX.get(b)!, y: t.y } })
  }
  return ends
}
