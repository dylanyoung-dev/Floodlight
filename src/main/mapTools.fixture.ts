import { DEFAULT_ENVIRONMENTS } from '../shared/environments'
import type { SavedFlow } from '../shared/flows'
import type { NodeSchema } from '../shared/schema'
import type { MapLayout, ProjectConfig, Snapshot } from '../shared/types'
import { emptyLayout } from '../shared/types'
import type { MapOps } from './mapTools'

// A small workspace for the map's tests: four nodes, one line, the default environments.
export function setup(): { ops: MapOps; state: { project: ProjectConfig; layout: MapLayout; schemas: Record<string, NodeSchema>; flows: SavedFlow[]; draft: SavedFlow | null } } {
  const state = {
    project: {
      version: 2,
      id: 'p',
      name: 'P',
      repos: [{ id: 'main', name: 'r', path: '/r', git: {} }],
      sections: [
        { id: 'orch', name: 'Orchestrator', layer: 'public', audience: 'team', enabled: true, source: 'detected', paths: ['apps/orch'] },
        { id: 'pg', name: 'Postgres', layer: 'data', enabled: true, source: 'detected', imports: ['pg'] },
        { id: 'demo', name: 'Demo', layer: 'public', enabled: true, source: 'detected' },
        { id: 'feat', name: 'Orchestrator · billing', layer: 'internal', enabled: false, source: 'detected' }
      ],
      kindRules: [],
      edges: [{ from: 'orch', to: 'pg' }],
      environments: DEFAULT_ENVIRONMENTS.map((e) => ({ ...e })),
      createdAt: 0
    } as ProjectConfig,
    layout: emptyLayout(),
    schemas: {} as Record<string, NodeSchema>,
    flows: [] as SavedFlow[],
    draft: null as SavedFlow | null
  }
  const snap: Snapshot = { project: 'p', repo: 'P', repoPath: '/r', takenAt: 1, surfaces: [{ id: 'orch', name: 'Orchestrator', layer: 'public', ext: { testing: { counts: { unit: 10 }, files: {}, specs: [], coverage: { files: 4, tested: 3 } } } }, { id: 'demo', name: 'Demo', layer: 'public', audience: 'customers' }], edges: [{ from: 'orch', to: 'pg' }], findings: [] }
  const ops: MapOps = {
    project: () => state.project,
    snapshot: () => snap,
    layout: () => state.layout,
    saveProject: (c) => ((state.project = c), { ok: true, config: c }),
    saveLayout: (l) => void (state.layout = l),
    getSchema: (n) => state.schemas[n] ?? null,
    saveSchema: (n, sch) => void (sch ? (state.schemas[n] = sch) : delete state.schemas[n]),
    flows: () => state.flows,
    saveFlow: (f) => void (state.flows = [...state.flows.filter((x) => x.id !== f.id), f]),
    draft: () => state.draft,
    showFlow: (f) => void (state.draft = f),
    deleteFlow: (id) => state.flows.length !== (state.flows = state.flows.filter((x) => x.id !== id)).length
  }
  return { ops, state }
}
