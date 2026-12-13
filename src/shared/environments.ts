import type { Edge, ProjectConfig, Snapshot } from './types'

// Environments: where the product runs, in order from the top of the stack (Production) down (Dev). The
// map is one map, and each environment is that map less what isn't deployed there: a node or a line
// left out of Dev is gone from Dev's flow, and its numbers (errors, cost) are that environment's.

export interface Environment {
  id: string
  name: string
  sentry?: string // its name in Sentry ("production"); its errors are read for that environment only
}

// The usual stack, for an older workspace's one "Default": Production on top, Dev at the bottom. The first
// keeps the id 'default' that older workspaces' data is filed under.
export const DEFAULT_ENVIRONMENTS: Environment[] = [
  { id: 'default', name: 'Production', sentry: 'production' },
  { id: 'uat', name: 'UAT', sentry: 'uat' },
  { id: 'dev', name: 'Dev', sentry: 'development' }
]

// The environments the workspace has set: none until someone configures them (a new workspace has none).
// An older workspace's one "Default" reads as the usual stack, Default as Production.
export function configuredEnvironments(list: Environment[] | undefined): Environment[] {
  if (list?.length === 1 && list[0].id === 'default' && list[0].name === 'Default') return DEFAULT_ENVIRONMENTS.map((e) => ({ ...e }))
  return list ?? []
}
// With none set, everything is one environment of its own ('default', where data has always been filed),
// with no picker on the map; addresses and errors still have somewhere to go.
export const ONLY_ENVIRONMENT: Environment = { id: 'default', name: 'Default' }
// A workspace with no environments gets Production once a node is added to it (by hand or by Claude):
// one environment, keeping the id 'default' its data is already filed under.
export function withFirstEnvironment<T extends Pick<ProjectConfig, 'environments' | 'sections'>>(before: T | null, next: T): T {
  if (configuredEnvironments(next.environments).length) return next
  const had = new Set(before?.sections.map((c) => c.id) ?? [])
  if (!next.sections.some((c) => c.source === 'user' && !had.has(c.id))) return next
  return { ...next, environments: [{ ...DEFAULT_ENVIRONMENTS[0] }] }
}
export function environmentsOf(list: Environment[] | undefined): Environment[] {
  const set = configuredEnvironments(list)
  return set.length ? set : [{ ...ONLY_ENVIRONMENT }]
}

// The one picked, or the top one when the pick isn't in the list (removed, or another workspace's).
export const pickEnvironment = (list: Environment[], id: string | undefined): Environment => list.find((e) => e.id === id) ?? list[0]

export const inEnvironment = (x: { notIn?: string[] }, env: string): boolean => !x.notIn?.includes(env)
const lineKey = (e: Pick<Edge, 'from' | 'to'>): string => `${e.from}>${e.to}`

// The read as one environment has it: the nodes and lines left out of it gone, with whatever sits inside
// a gone node, and the findings about them.
export function forEnvironment(snap: Snapshot, config: ProjectConfig | null, env: string): Snapshot {
  if (!config) return snap
  const out = new Set(config.sections.filter((c) => !inEnvironment(c, env)).map((c) => c.id))
  const lines = new Set(config.edges.filter((e) => !inEnvironment(e, env)).map(lineKey))
  if (!out.size && !lines.size) return snap
  return {
    ...snap,
    surfaces: snap.surfaces.filter((s) => !out.has(s.id)),
    edges: snap.edges.filter((e) => !out.has(e.from) && !out.has(e.to) && !lines.has(lineKey(e))),
    ...(snap.children ? { children: Object.fromEntries(Object.entries(snap.children).filter(([k]) => !out.has(k))) } : {}),
    findings: snap.findings.filter((f) => !f.node || !out.has(f.node))
  }
}
