import { DEFAULT_ENVIRONMENTS, type Environment } from '../../shared/environments'
import type { Edge, ProjectConfig, Snapshot } from '../../shared/types'
import { type ExtensionId, type Finding, type NodeExtensions, type SnapshotExtensions } from '../../shared/extensions'
import { codeExtension } from './code'
import { playwright } from './playwright'
import { mergeTestingData, mergeTestingNodes, runTesting, type TestFrameworkPlugin } from './testing'
import type { ReadContext, ServiceExtension } from './types'
import { ERRORS_PROVIDERS, errorsWith } from './errors'
import { PAGE_PLUGINS, runPages } from './pages'
import { unit } from './unit'

// Runs the extensions that go with a read, in dependency order, and gathers what they give back.

// The test frameworks, in the order they're asked to claim a file: the more particular first.
const FRAMEWORKS: TestFrameworkPlugin[] = [playwright, unit]

export { enabledExtensions } from '../../shared/extensions'
import { enabledExtensions } from '../../shared/extensions'

export interface ReadOutput {
  nodes: Record<string, NodeExtensions>
  ext: SnapshotExtensions
  edges: Edge[]
  findings: Finding[]
}

export function runReadExtensions(ctx: ReadContext): ReadOutput {
  const on = enabledExtensions(ctx.config.extensions?.off, ctx.config.extensions?.on)
  const nodes: Record<string, NodeExtensions> = {}
  const put = <K extends keyof NodeExtensions>(key: K, byNode: Record<string, NonNullable<NodeExtensions[K]>>): void => {
    for (const [id, v] of Object.entries(byNode)) (nodes[id] ??= {})[key] = v
  }
  const out: ReadOutput = { nodes, ext: { ran: [] }, edges: [], findings: [] }

  const code = codeExtension.run(ctx)
  put('code', code.nodes)
  out.ext.ran.push('code')

  if (on.has('testing')) {
    const testing = runTesting(ctx, FRAMEWORKS.filter((f) => on.has(f.meta.id)))
    put('testing', testing.nodes)
    out.ext.testing = testing.data
    out.edges.push(...(testing.edges ?? []))
    out.findings.push(...(testing.findings ?? []))
    out.ext.ran.push('testing', ...FRAMEWORKS.filter((f) => on.has(f.meta.id)).map((f) => f.meta.id))
  }
  if (on.has('pages')) {
    const pages = runPages(ctx, PAGE_PLUGINS.filter((p) => on.has(p.meta.id)))
    put('pages', pages.nodes)
    out.ext.pages = pages.data
    out.ext.ran.push('pages', ...PAGE_PLUGINS.filter((p) => on.has(p.meta.id)).map((p) => p.meta.id))
  }
  return out
}

// One read per repo, as one: the extensions' data on the whole workspace, and the nodes that two repos
// both have (only "Everything else").
export function mergeExtensionData(parts: (SnapshotExtensions | undefined)[]): SnapshotExtensions {
  const ran = [...new Set(parts.flatMap((p) => p?.ran ?? []))]
  const testing = mergeTestingData(parts.map((p) => p?.testing))
  const pages = parts.filter((p) => p?.pages).map((p) => p!.pages!)
  return { ran, ...(testing ? { testing } : {}), ...(pages.length ? { pages: { pages: pages.reduce((a, p) => a + p.pages, 0), apis: pages.reduce((a, p) => a + p.apis, 0) } } : {}) }
}
export function mergeNodeExtensions(a: NodeExtensions, b: NodeExtensions): NodeExtensions {
  const out: NodeExtensions = { ...a }
  if (a.code || b.code) out.code = { sourceFiles: (a.code?.sourceFiles ?? 0) + (b.code?.sourceFiles ?? 0) }
  if (a.testing && b.testing) out.testing = mergeTestingNodes(a.testing, b.testing)
  else if (b.testing) out.testing = b.testing
  return out
}

// ---- extensions that read outside services ----
// They run apart from the reads, on their own schedule (for now, after each read), and what they found
// is kept and laid over whichever read is shown: a new commit doesn't change last month's bill.

// The ones turned on, with their providers: Errors runs the error trackers active in the workspace.
const servicesFor = (on: Set<ExtensionId>): ServiceExtension<unknown, unknown>[] =>
  [errorsWith(ERRORS_PROVIDERS.filter((p) => on.has(p.meta.id)))] as ServiceExtension<unknown, unknown>[]

export interface ServiceResults {
  at: number
  ran: ExtensionId[]
  nodes: Record<string, NodeExtensions>
  ext: Omit<SnapshotExtensions, 'ran'>
  findings: Finding[]
}

// credential: a connection's settings on this device, as JSON (main/connections.ts); none in tests.
// environment: which one's numbers to read (its name in each service is on it).
export async function runServiceExtensions(config: ProjectConfig, snap: Snapshot, credential: (key: string) => Promise<string | undefined> = async () => undefined, environment: Environment = DEFAULT_ENVIRONMENTS[0]): Promise<ServiceResults> {
  const on = enabledExtensions(config.extensions?.off, config.extensions?.on)
  const out: ServiceResults = { at: Date.now(), ran: [], nodes: {}, ext: {}, findings: [] }
  const ctx = {
    config,
    nodes: snap.surfaces.filter((s) => s.id !== '_other').map((s) => ({ id: s.id, name: s.name, layer: s.layer, tech: s.tech ?? s.techGuess })),
    links: snap.edges.map((e) => ({ from: e.from, to: e.to })),
    credential,
    environment,
    resourcesOf: (id: string) => config.sections.find((c) => c.id === id)?.resources ?? []
  }
  for (const svc of servicesFor(on).filter((s) => on.has(s.meta.id))) {
    const id = svc.meta.id as 'cost' | 'performance' | 'errors'
    try {
      const r = await svc.run({ ...ctx, window: { from: 0, to: Date.now() } })
      for (const [node, v] of Object.entries(r.nodes)) (out.nodes[node] ??= {})[id] = v as never
      for (const [node, text] of Object.entries(r.needs ?? {})) ((out.nodes[node] ??= {}).needs ??= {})[id] = text
      if (r.data) out.ext[id] = r.data as never
      out.findings.push(...(r.findings ?? []))
      out.ran.push(id)
    } catch (err) {
      out.findings.push({ extension: id, severity: 'warn', text: `${svc.meta.name} couldn't be read: ${(err as Error).message}` })
    }
  }
  return out
}

// When one couldn't be read this time (Sentry down, a token turned down), keep what it last found, so
// one failed refresh doesn't empty its page; the finding saying it failed stays beside it.
export function keepLastGood(next: ServiceResults, prev: ServiceResults | undefined, on: ReadonlySet<string>): ServiceResults {
  const failed = (prev?.ran ?? []).filter((id): id is 'cost' | 'performance' | 'errors' => on.has(id) && !next.ran.includes(id) && (id === 'cost' || id === 'performance' || id === 'errors'))
  if (!prev || !failed.length) return next
  const out: ServiceResults = { ...next, ran: [...next.ran, ...failed], ext: { ...next.ext }, nodes: { ...next.nodes } }
  for (const id of failed) {
    if (prev.ext[id]) out.ext[id] = prev.ext[id] as never
    for (const [node, v] of Object.entries(prev.nodes)) if (v[id]) out.nodes[node] = { ...out.nodes[node], [id]: v[id] }
  }
  return out
}

// A read with the latest service results laid over it.
export function withServices(snap: Snapshot, r: ServiceResults | undefined): Snapshot {
  if (!r?.ran.length) return snap
  return {
    ...snap,
    surfaces: snap.surfaces.map((s) => (r.nodes[s.id] ? { ...s, ext: { ...s.ext, ...r.nodes[s.id], ...(s.ext?.needs || r.nodes[s.id].needs ? { needs: { ...s.ext?.needs, ...r.nodes[s.id].needs } } : {}) } } : s)),
    ext: { ...(snap.ext ?? { ran: [] }), ...r.ext, ran: [...(snap.ext?.ran ?? []), ...r.ran] },
    findings: [...(snap.findings ?? []), ...r.findings]
  }
}
