import { LINK_KINDS, LINK_TIMINGS, type LinkKind, type LinkTiming } from './types'

// A saved flow: one question about the platform ("how is data ingested?") answered as a diagram of the
// map's own nodes and the steps between them, in order. Claude composes it over MCP from what Floodlight
// knows (get_map, get_node: nodes, their insides, links and their details) and what the code shows;
// Floodlight checks every node is real and draws only those, so a flow is a cut of the map, never a
// made-up picture. A step between nodes the map has no line for is kept, but marked as such.

export interface FlowStep {
  from: string // node ids: the map's nodes, or the nodes inside one (get_node lists them)
  to: string
  label: string // short, on the line: "POST /v1/track"
  detail?: string // what happens, in a sentence or two
  data?: string // what moves: "page-view events (JSON)"
  kind?: LinkKind // api, queue, event, stream…
  timing?: LinkTiming // realtime, async, batch
  source?: string // where it's seen in the code: "apps/gateway/src/track.ts"
}

export interface SavedFlow {
  id: string // a slug of the title, unless given
  title: string // "How data is ingested"
  summary?: string // the answer in short, shown above the diagram
  steps: FlowStep[]
  notes?: Record<string, string> // per node: what it does in this flow
  favorite?: boolean // starred on the Saved flows page: listed first
  draft?: boolean // shown on the fly (show_flow), not saved: the person can save or discard it
  createdAt: number
  updatedAt: number
}

export interface FlowSummary {
  id: string
  title: string
  steps: number
  nodes: number
  favorite?: boolean
  updatedAt: number
}

export const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'flow'

export const flowNodes = (f: Pick<SavedFlow, 'steps'>): string[] => [...new Set(f.steps.flatMap((s) => [s.from, s.to]))]
export const summaryOfFlow = (f: SavedFlow): FlowSummary => ({
  id: f.id,
  title: f.title,
  steps: f.steps.length,
  nodes: flowNodes(f).length,
  ...(f.favorite ? { favorite: true } : {}),
  updatedAt: f.updatedAt
})

// What a flow can use: the nodes there are (id → name), and the lines the map has ("from>to").
export interface FlowWorld {
  nodes: Map<string, string>
  lines: Set<string>
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const KINDS = new Set<string>(LINK_KINDS.map((k) => k.id))
const TIMINGS = new Set<string>(LINK_TIMINGS.map((t) => t.id))

// The nodes whose id or name is closest to what was asked for, for the error.
function near(want: string, w: FlowWorld): string[] {
  const q = want.toLowerCase()
  return [...w.nodes]
    .filter(([id, name]) => id.includes(q) || q.includes(id) || name.toLowerCase().includes(q))
    .slice(0, 4)
    .map(([id, name]) => `${id} (${name})`)
}

export function checkFlow(input: unknown, w: FlowWorld, now = Date.now(), old?: SavedFlow | null): { flow?: SavedFlow; errors: string[]; warnings: string[] } {
  const errors: string[] = []
  const warnings: string[] = []
  if (!isObj(input)) return { errors: ['A flow is an object: { title, summary?, steps: [{ from, to, label, … }], notes? }.'], warnings }
  const title = text(input.title)
  if (!title) errors.push('A flow needs a title: the question it answers, e.g. "How data is ingested".')
  if (!Array.isArray(input.steps) || !input.steps.length) errors.push('A flow needs steps: [{ from, to, label }], in order.')
  const steps: FlowStep[] = []
  const missing = new Set<string>()
  for (const [i, s] of (Array.isArray(input.steps) ? input.steps : []).entries()) {
    if (!isObj(s)) {
      errors.push(`steps[${i}] isn't an object.`)
      continue
    }
    const from = text(s.from)
    const to = text(s.to)
    const label = text(s.label)
    if (!from || !to) errors.push(`steps[${i}] needs from and to (node ids).`)
    if (!label) errors.push(`steps[${i}] needs a label: what happens, in a few words.`)
    for (const id of [from, to]) if (id && !w.nodes.has(id)) missing.add(id)
    if (from && to && from === to) errors.push(`steps[${i}] goes from ${from} to itself: put what happens inside a node in notes.`)
    const kind = text(s.kind)
    const timing = text(s.timing)
    if (kind && !KINDS.has(kind)) errors.push(`steps[${i}].kind "${kind}" isn't one of ${[...KINDS].join(', ')}.`)
    if (timing && !TIMINGS.has(timing)) errors.push(`steps[${i}].timing "${timing}" isn't one of ${[...TIMINGS].join(', ')}.`)
    if (from && to && label)
      steps.push(
        Object.fromEntries(
          Object.entries({ from, to, label, detail: text(s.detail), data: text(s.data), kind, timing, source: text(s.source) }).filter(([, v]) => v !== undefined)
        ) as unknown as FlowStep
      )
  }
  for (const id of missing) {
    const n = near(id, w)
    errors.push(`"${id}" isn't a node on the map${n.length ? `; did you mean ${n.join(', ')}?` : ' (get_map lists them; get_node lists the nodes inside one).'}`)
  }
  for (const s of steps)
    if (w.nodes.has(s.from) && w.nodes.has(s.to) && !w.lines.has(`${s.from}>${s.to}`) && !w.lines.has(`${s.to}>${s.from}`))
      warnings.push(`The map has no line from ${s.from} to ${s.to}: the step is kept and drawn as not on the map. If the link is real, link_nodes adds it.`)
  const notes: Record<string, string> = {}
  if (isObj(input.notes))
    for (const [id, v] of Object.entries(input.notes)) {
      const t = text(v)
      if (!t) continue
      if (!w.nodes.has(id)) errors.push(`notes: "${id}" isn't a node on the map.`)
      else if (!steps.some((s) => s.from === id || s.to === id)) warnings.push(`notes: ${id} isn't in any step, so its note isn't shown.`)
      else notes[id] = t
    }
  if (errors.length) return { errors, warnings }
  const flow: SavedFlow = {
    id: text(input.id) ? slug(text(input.id)!) : (old?.id ?? slug(title!)),
    title: title!,
    ...(text(input.summary) ? { summary: text(input.summary) } : {}),
    steps,
    ...(Object.keys(notes).length ? { notes } : {}),
    ...((typeof input.favorite === 'boolean' ? input.favorite : old?.favorite) ? { favorite: true } : {}),
    createdAt: old?.createdAt ?? now,
    updatedAt: now
  }
  return { flow, errors, warnings }
}
