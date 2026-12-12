import { testsOf, coverageOf, reachOf } from '../../../shared/extensions'
import type { Audience, Counts, Edge as MapEdge, Kind, LayerId, MapLayout, MapView, Snapshot, Surface } from '../../../shared/types'
import { AUDIENCES, KINDS, LAYERS, kindsCovered, total } from '../../../shared/types'
import { fmt } from '../util'

// Lays out a snapshot on the canvas with the design's grid (FlowMap.dc.html): 200×84 cards on a 216px
// column pitch, 148px dashed zones, 20px between zones, 76px between rows. Rows below the top one are
// indented and share columns, and a card goes in the column of the card its line comes from, so lines
// run straight down where they can. Pure, so it can be tested without React Flow.

export type GroupBy = 'reach' | 'layer' | 'flow' | 'cicd' // flow: the main map, laid out from the links (ArchView); cicd: the same, with the workflows and what they touch
export type LineStyle = 'curved' | 'straight'

export const CARD_W = 200
export const CARD_H = 84
const PITCH = 216 // card + 16px gap
const PAD_X = 16
const HEAD = 48 // zone top to card top
const PAD_B = 16
const ZONE_GAP = 20
const ROW_GAP = 76
const INDENT = 156 // lower rows start here, leaving room for the selected card's toolbar
const PER_ROW = 5 // cards per line in a top-row zone or a section's own map
export const CLUSTER_W = 360
const CHIP_TOP = 44
const CHIP_H = 24
const CHIP_GAP = 6

export interface Group {
  id: string
  custom?: boolean // added by the person: its name can change and it can be deleted
  label: string
  hint?: string
  chips?: boolean // a cluster of chips instead of cards
  items: Surface[]
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface Placed {
  group: Group
  box: Box
  cards: { surface: Surface; x: number; y: number; col: number }[] // x, y relative to the group; col 0 is the group's first column
}

// ---- grouping ----
const LAYER_GROUP: Record<LayerId, { label: string; hint: string }> = {
  public: { label: 'Public', hint: 'what people and sites use' },
  interfaces: { label: 'Front doors', hint: 'public endpoints, anything on the internet can call these' },
  internal: { label: 'Inside', hint: 'no public address, only reached through a front door' },
  data: { label: 'Data', hint: 'where it ends up' },
  outside: { label: 'Outside services', hint: 'unit tested only' },
  shared: { label: 'Shared code', hint: 'test counts' },
  tooling: { label: 'Tooling', hint: 'test counts' }
}

// Rows of groups, top to bottom. Every node is a card, so every link between nodes can be drawn: this is
// an architecture diagram first. (A group can still be a cluster of chips; none of Floodlight's are.)
export function groupRows(surfaces: Surface[], by: GroupBy): Group[][] {
  const of = (layer: LayerId): Surface[] => surfaces.filter((s) => s.layer === layer)
  const cards = (layer: LayerId): Group => ({ id: layer, ...LAYER_GROUP[layer], items: of(layer) })
  let rows: Group[][]
  if (by === 'layer') {
    rows = LAYERS.map((l) => [{ id: l.id, ...LAYER_GROUP[l.id], items: of(l.id) }])
  } else {
    const audience = (s: Surface): Audience => s.audience ?? 'team'
    rows = [
      AUDIENCES.map((a) => ({ id: `who-${a.id}`, label: a.label, hint: a.hint, items: of('public').filter((s) => audience(s) === a.id) })),
      [cards('interfaces'), cards('outside')],
      [cards('internal')],
      [cards('data')],
      [{ id: 'shared', label: 'Shared code and tooling', hint: 'packages and tools the apps are built with', items: [...of('shared'), ...of('tooling')] }]
    ]
  }
  return rows.map((row) => row.filter((g) => g.items.length)).filter((row) => row.length)
}

// ---- chips ----
export const chipText = (s: Surface): string => {
  const n = total(testsOf(s))
  return n ? fmt(n) : 'no tests'
}

// Text width: measured with the real font in the app, estimated in tests.
let measure: CanvasRenderingContext2D | null | undefined
function textWidth(text: string, font: string, perChar: number): number {
  if (measure === undefined) measure = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  if (!measure) return text.length * perChar
  measure.font = font
  return measure.measureText(text).width
}
// padding 3px 9px and a 1px border around "name count", the count in 11px mono.
// Logos before a chip's name: 11px each, 6px apart, then 5px before the name. TechIcons draws them.
const logosWidth = (s: Surface): number => {
  const stack = s.tech?.stack ?? []
  const specific = stack.some((x) => x !== 'AWS' && AWS_PARTS.has(x))
  const n = stack.filter((x) => (LOGO.has(x) || AWS_PARTS.has(x)) && !(x === 'AWS' && specific)).length
  return n ? n * 11 + (n - 1) * 6 + 5 : 0
}
// Kept in step with TechIcons' BRAND and AWS maps.
const LOGO = new Set(['Next.js', 'Cloudflare Workers', 'Cloudflare', 'Neon', 'Postgres', 'Supabase', 'PlanetScale', 'React', 'Vite', 'Remix', 'Astro', 'Nuxt', 'SvelteKit', 'Hono', 'Express', 'Fastify', 'Clerk', 'Anthropic', 'Sanity', 'Stripe', 'Redis', 'Sentry'])
const AWS_PARTS = new Set(['AWS', 'DynamoDB', 'S3', 'SES', 'KMS', 'AWS Lambda', 'RDS', 'SQS', 'SNS'])

export const chipWidth = (s: Surface): number =>
  Math.ceil(20 + logosWidth(s) + textWidth(`${s.name} `, '12px "Geist Variable", sans-serif', 6.6) + textWidth(chipText(s), '11px "Geist Mono Variable", monospace', 6.6))

// Lines of chips inside the cluster's 328px, the way flex-wrap lays them out.
export function chipRows(items: Surface[], width = CLUSTER_W - 2 * PAD_X): number {
  let rows = 1
  let x = 0
  for (const s of items) {
    const w = chipWidth(s)
    if (x > 0 && x + w > width) {
      rows++
      x = 0
    }
    x += w + CHIP_GAP
  }
  return rows
}
export const clusterHeight = (items: Surface[], w = CLUSTER_W): number => Math.max(148, CHIP_TOP + chipRows(items, w - 2 * PAD_X) * (CHIP_H + CHIP_GAP) - CHIP_GAP + 20)

// ---- placing ----
export const zoneWidth = (cols: number): number => 2 * PAD_X + cols * PITCH - (PITCH - CARD_W)
export const zoneHeight = (rows: number): number => HEAD + rows * CARD_H + (rows - 1) * (PITCH - CARD_W) + PAD_B

// A zone of cards that wrap after PER_ROW.
function wrapped(group: Group, x: number, y: number): Placed {
  const cols = Math.max(group.custom ? 2 : 1, Math.min(group.items.length, PER_ROW))
  const rows = Math.max(1, Math.ceil(group.items.length / PER_ROW))
  const cards = group.items.map((surface, i) => ({ surface, col: i % PER_ROW, x: PAD_X + (i % PER_ROW) * PITCH, y: HEAD + Math.floor(i / PER_ROW) * (CARD_H + PITCH - CARD_W) }))
  return { group, box: { x, y, w: zoneWidth(cols), h: zoneHeight(rows) }, cards }
}

function cluster(group: Group, x: number, y: number): Placed {
  return { group, box: { x, y, w: CLUSTER_W, h: clusterHeight(group.items) }, cards: [] }
}

export function layout(rows: Group[][], edges: MapEdge[] = []): Placed[] {
  const out: Placed[] = []
  const centerX = new Map<string, number>() // absolute card centres placed so far
  let y = 0
  let topRight = 0

  rows.forEach((row, r) => {
    let rowH = 0
    let right = 0
    if (r === 0 && row.some((g) => g.id.startsWith('who-') || g.id === 'public')) {
      // The top row (who reaches it): one zone after another.
      let x = 0
      for (const g of row) {
        const p = g.chips ? cluster(g, x, y) : wrapped(g, x, y)
        out.push(p)
        for (const c of p.cards) centerX.set(c.surface.id, p.box.x + c.x + CARD_W / 2)
        x += p.box.w + ZONE_GAP
        rowH = Math.max(rowH, p.box.h)
      }
      topRight = x - ZONE_GAP
    } else {
      // Lower rows share a column grid; each card takes the column under the card its line comes from.
      for (const g of row.filter((g) => !g.chips)) {
        let cols = columnsFor(g.items, edges, centerX)
        // A second group in the row starts right of the one before it, keeping its own card order.
        const first = right ? Math.ceil((right + ZONE_GAP - INDENT) / PITCH) : -Infinity
        if (Math.min(...cols) < first) cols = cols.map((c) => c + first - Math.min(...cols))
        const min = Math.min(...cols)
        const max = Math.max(...cols)
        const x = INDENT + min * PITCH
        const cards = g.items.map((surface, i) => ({ surface, col: cols[i] - min, x: PAD_X + (cols[i] - min) * PITCH, y: HEAD }))
        const p: Placed = { group: g, box: { x, y, w: zoneWidth(max - min + 1), h: zoneHeight(1) }, cards }
        out.push(p)
        for (const c of cards) centerX.set(c.surface.id, x + c.x + CARD_W / 2)
        right = Math.max(right, x + p.box.w)
        rowH = Math.max(rowH, p.box.h)
      }
      for (const g of row.filter((g) => g.chips)) {
        const x = right ? Math.max(right + ZONE_GAP, topRight - CLUSTER_W - 4) : INDENT
        const p = cluster(g, x, y)
        out.push(p)
        right = x + p.box.w
        rowH = Math.max(rowH, p.box.h)
      }
    }
    y += rowH + ROW_GAP
  })
  return out
}

// Columns for one row's cards: under the card a line comes from when that column is free, then the
// first free column for the rest, left to right.
function columnsFor(items: Surface[], edges: MapEdge[], centerX: Map<string, number>): number[] {
  const taken = new Set<number>()
  const cols: (number | undefined)[] = items.map((s) => {
    const from = edges.find((e) => e.to === s.id && centerX.has(e.from))
    if (!from) return undefined
    const col = Math.max(0, Math.round((centerX.get(from.from)! - INDENT - PAD_X - CARD_W / 2) / PITCH))
    if (taken.has(col)) return undefined
    taken.add(col)
    return col
  })
  let next = 0
  return cols.map((c) => {
    if (c !== undefined) return c
    while (taken.has(next)) next++
    taken.add(next)
    return next
  })
}

// Inside one section: its smaller sections, most tests first.
export function layoutInside(parent: Surface, kids: Surface[]): Placed[] {
  const sorted = [...kids].sort((a, b) => total(testsOf(b)) - total(testsOf(a)) || a.name.localeCompare(b.name))
  return [wrapped({ id: `inside-${parent.id}`, label: parent.name, hint: `${kids.length} inside`, items: sorted }, INDENT, 0)]
}

// ---- the person's arrangement ----
// The map as drawn: the automatic layout, groups the person added, then the places they moved things to.
// A group grows to hold its cards wherever they were put.
export function arrange(surfaces: Surface[], edges: MapEdge[], by: GroupBy, saved: MapLayout): Placed[] {
  const custom = saved.groups.map((g): Group => ({ id: g.id, label: g.label, hint: g.hint, custom: true, items: [] }))
  const byId = new Map(custom.map((g) => [g.id, g]))
  const loose: Surface[] = []
  for (const s of surfaces) {
    const g = byId.get(saved.members[s.id] ?? '')
    if (g) g.items.push(s)
    else loose.push(s)
  }
  const placed = layout(groupRows(loose, by), edges)
  // Added groups without a place yet: a row under everything.
  let x = INDENT
  const y = placed.reduce((m, p) => Math.max(m, p.box.y + p.box.h + ROW_GAP), 0)
  for (const g of custom) {
    const p = wrapped(g, x, y)
    placed.push(p)
    x += p.box.w + ZONE_GAP
  }
  const view = saved.views[by]
  const out = place(placed, view)
  // A group grown around cards the person moved can reach the next one in its row: groups Floodlight
  // placed step right out of the way of each other. Groups the person placed stay where they were put.
  const auto = out.filter((p) => !p.group.custom && !view?.groups[p.group.id])
  const meets = (a: Box, b: Box): boolean => a.x < b.x + b.w + ZONE_GAP && a.x + a.w + ZONE_GAP > b.x && a.y < b.y + b.h && a.y + a.h > b.y
  auto.forEach((p, i) => {
    for (let hit = auto.slice(0, i).find((q) => meets(p.box, q.box)); hit; hit = auto.slice(0, i).find((q) => meets(p.box, q.box))) p.box.x = hit.box.x + hit.box.w + ZONE_GAP
  })
  return out
}

// Moves groups and cards to where the person put them, and fits each group around its cards.
export function place(placed: Placed[], view?: MapView): Placed[] {
  return placed.map((p) => {
    const at = view?.groups[p.group.id]
    const box = { ...p.box, ...(at && { x: at.x, y: at.y }), ...(at?.w && { w: at.w }), ...(at?.h && { h: at.h }) }
    if (p.group.chips) {
      box.w = Math.max(240, box.w)
      box.h = Math.max(box.h, clusterHeight(p.group.items, box.w))
      return { ...p, box }
    }
    const moved = p.cards.map((c) => {
      const to = view?.cards[c.surface.id]
      return to ? { ...c, x: Math.max(8, to.x), y: Math.max(HEAD - 8, to.y), put: true } : { ...c, put: false }
    })
    // Cards the person put somewhere stay there; the others step right, a column at a time, out of their way.
    const taken = moved.filter((c) => c.put)
    const hits = (x: number, y: number): boolean => taken.some((t) => x < t.x + CARD_W + 8 && x + CARD_W + 8 > t.x && y < t.y + CARD_H + 8 && y + CARD_H + 8 > t.y)
    const cards = moved.map(({ put, ...c }) => {
      if (put) return c
      let x = c.x
      while (hits(x, c.y)) x += PITCH
      taken.push({ ...c, x, put: true })
      return { ...c, x }
    })
    for (const c of cards) {
      box.w = Math.max(box.w, c.x + CARD_W + PAD_X)
      box.h = Math.max(box.h, c.y + CARD_H + PAD_B)
    }
    return { ...p, box, cards }
  })
}

// The smallest a group can be resized to and still hold its cards.
export function minSize(p: Placed): { w: number; h: number } {
  if (p.group.chips) return { w: 240, h: 148 }
  return {
    w: Math.max(CARD_W + 2 * PAD_X, ...p.cards.map((c) => c.x + CARD_W + PAD_X)),
    h: Math.max(HEAD + CARD_H + PAD_B, ...p.cards.map((c) => c.y + CARD_H + PAD_B))
  }
}

export { targetOf, type Target } from '../../../shared/map'

// ---- lines ----
// Lines only join cards: chips in a cluster have none.
export function visibleEdges(edges: MapEdge[], placed: Placed[]): MapEdge[] {
  const onCards = new Set(placed.flatMap((p) => p.cards.map((c) => c.surface.id)))
  return edges.filter((e) => onCards.has(e.from) && onCards.has(e.to))
}

// ---- card text ----
// "538 unit · 179 smoke · 3 regression": counts by kind, in words.
export const countsText = (c: Counts): string =>
  KINDS.filter((k) => c[k])
    .map((k) => `${fmt(c[k]!)} ${k}`)
    .join(' · ')

// The card's third line, in parts so mocked and real each take their own colour.
export function reachParts(s: Surface): { text: string; tone: 'real' | 'mocked' | 'kinds' }[] {
  const { real, mocked } = reachOf(s) ?? {}
  if (mocked && real) return [{ text: `mocked ${fmt(mocked)}`, tone: 'mocked' }, { text: `real ${fmt(real)}`, tone: 'real' }]
  if (real) return [{ text: `real in ${fmt(real)} files`, tone: 'real' }]
  if (mocked) return [{ text: `mocked in ${fmt(mocked)} files`, tone: 'mocked' }]
  // The ring shows the kinds; say how much of the code a test reaches, when that's known.
  const c = coverageOf(s)
  if (c?.files) return [{ text: `${Math.round((c.tested / c.files) * 100)}% of ${fmt(c.files)} files tested`, tone: 'kinds' }]
  return [{ text: `${kindsCovered(testsOf(s))} of 4 kinds`, tone: 'kinds' }]
}
export const reachText = (s: Surface): string =>
  reachParts(s)
    .map((p) => p.text)
    .join(' · ')

export function level(s: Surface, kind: Kind | 'all'): 'strong' | 'partial' | 'none' {
  if (kind !== 'all') return (testsOf(s)[kind] ?? 0) > 0 ? 'strong' : 'none'
  const n = kindsCovered(testsOf(s))
  if (n >= 3 || (reachOf(s)?.real ?? 0) >= 10) return 'strong'
  return total(testsOf(s)) > 0 ? 'partial' : 'none'
}

// What the selected section is, in the words the map uses.
export function roleOf(s: Surface): string {
  if (s.layer === 'public') return AUDIENCES.find((a) => a.id === (s.audience ?? 'team'))?.label ?? 'Public'
  return { interfaces: 'Front door', internal: 'Inside', data: 'Data', outside: 'Outside service', shared: 'Shared code', tooling: 'Tooling', public: 'Public' }[s.layer]
}

export const snapshotSurface = (snap: Snapshot, id: string | null): Surface | undefined =>
  id ? (snap.surfaces.find((s) => s.id === id) ?? Object.values(snap.children ?? {}).flat().find((s) => s.id === id)) : undefined

// What a section's smaller sections are called: route groups for an import-matched API, functions for
// Lambdas, features for an app's folders.
export function partsNoun(s: Surface, n: number): string {
  const one = s.layer === 'interfaces' && /api/i.test(s.name) ? 'group' : /lambda/i.test(s.name) ? 'function' : s.layer === 'data' || s.layer === 'outside' ? 'part' : 'feature'
  return n === 1 ? one : `${one}s`
}

// "Web app · Next.js", "Database · Postgres · Neon": broad first, then specific.
// The type is left out when the stack already says it ("Cloudflare Workers" is a worker).
export const techText = (t?: Surface['tech']): string => {
  const stack = t?.stack ?? []
  const said = t?.type && stack.some((x) => x.toLowerCase().includes(t.type!.toLowerCase()))
  return [said ? undefined : t?.type, ...stack].filter(Boolean).join(' · ')
}
