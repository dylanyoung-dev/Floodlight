import type { SavedFlow } from '../shared/flows'
import type { NodeSchema } from '../shared/schema'
import { describe, expect, it } from 'vitest'
import type { MapLayout, ProjectConfig, Snapshot } from '../shared/types'
import { emptyLayout } from '../shared/types'
import { linkOut, callMapTool, type MapOps } from './mapTools'

function setup(): { ops: MapOps; state: { project: ProjectConfig; layout: MapLayout; schemas: Record<string, NodeSchema>; flows: SavedFlow[]; draft: SavedFlow | null } } {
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
      createdAt: 0
    } as ProjectConfig,
    layout: emptyLayout(),
    schemas: {} as Record<string, NodeSchema>,
    flows: [] as SavedFlow[],
    draft: null as SavedFlow | null
  }
  const snap: Snapshot = { project: 'p', repo: 'P', repoPath: '/r', takenAt: 1, surfaces: [{ id: 'orch', name: 'Orchestrator', layer: 'public', tests: { unit: 10 }, coverage: { files: 4, tested: 3 } }, { id: 'demo', name: 'Demo', layer: 'public', audience: 'customers', tests: {} }], edges: [{ from: 'orch', to: 'pg' }], gaps: [] }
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

describe('the map over MCP', () => {
  it('reads the groups with their nodes', () => {
    const { ops } = setup()
    const map = callMapTool(ops, 'get_map', {}) as { groups: { id: string; nodes: string[] }[]; nodes: { id: string; tests: number; filesTestedPct: number | null }[] }
    expect(map.groups.map((g) => [g.id, g.nodes])).toEqual([
      ['who-team', ['orch']],
      ['who-customers', ['demo']],
      ['data', ['pg']]
    ])
    expect(map.nodes.find((n) => n.id === 'orch')).toMatchObject({ tests: 10, filesTestedPct: 75 })
  })

  it('adds a node with a type and stack into a Floodlight group, which sets its layer', () => {
    const { ops, state } = setup()
    const r = callMapTool(ops, 'create_node', { name: 'Billing API', group: 'interfaces', type: 'API', stack: ['Cloudflare Workers'] }) as { created: { id: string } }
    expect(r.created.id).toBe('s-billing-api')
    expect(state.project.sections.find((s) => s.id === 's-billing-api')).toMatchObject({ layer: 'interfaces', source: 'user', tech: { type: 'API', stack: ['Cloudflare Workers'] } })
  })

  it('refuses a type that is not in the catalog', () => {
    const { ops } = setup()
    expect(() => callMapTool(ops, 'update_node', { id: 'pg', type: 'Spaceship' })).toThrow(/isn't a node type/)
  })

  it('makes a group, moves nodes in, renames it, and deleting it sends them back', () => {
    const { ops, state } = setup()
    const g = (callMapTool(ops, 'create_group', { label: 'Storage', nodes: ['pg'] }) as { created: { id: string } }).created.id
    expect(state.layout.members.pg).toBe(g)
    callMapTool(ops, 'update_group', { id: g, label: 'Data stores', hint: 'where it lives' })
    expect(state.layout.groups[0]).toMatchObject({ label: 'Data stores', hint: 'where it lives' })
    expect(() => callMapTool(ops, 'update_group', { id: 'data', label: 'x' })).toThrow(/Floodlight's groups/)
    callMapTool(ops, 'delete_group', { id: g })
    expect(state.layout.groups).toEqual([])
    expect(state.layout.members.pg).toBeUndefined()
  })

  it('sets and clears a node\'s role, and refuses one that isn\'t a role', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'update_node', { id: 'orch', role: 'entry' })
    expect(state.project.sections.find((x) => x.id === 'orch')!.role).toBe('entry')
    expect((callMapTool(ops, 'get_map', {}) as { nodes: { id: string; role?: string }[] }).nodes.find((n) => n.id === 'orch')!.role).toBe('entry')
    callMapTool(ops, 'update_node', { id: 'orch', role: null })
    expect(state.project.sections.find((x) => x.id === 'orch')!.role).toBeUndefined()
    expect(() => callMapTool(ops, 'update_node', { id: 'orch', role: 'start' })).toThrow(/isn't a role/)
  })

  it('classifies a node as an integration, and defaults code and tooling by layer', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'update_node', { id: 'pg', category: 'integration' })
    expect(state.project.sections.find((x) => x.id === 'pg')!.category).toBe('integration')
    const map = callMapTool(ops, 'get_map', {}) as { nodes: { id: string; category: string }[] }
    expect(map.nodes.find((n) => n.id === 'pg')!.category).toBe('integration')
    expect(map.nodes.find((n) => n.id === 'orch')!.category).toBe('product')
    expect(() => callMapTool(ops, 'update_node', { id: 'pg', category: 'vendor' })).toThrow(/isn't a classification/)
  })

  it('links two nodes, relabels the link, and unlinks it', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'link_nodes', { from: 'demo', to: 'orch' })
    callMapTool(ops, 'link_nodes', { from: 'demo', to: 'orch', label: 'REST', mocked: true })
    expect(state.project.edges).toEqual([{ from: 'orch', to: 'pg' }, { from: 'demo', to: 'orch', label: 'REST', mocked: true }])
    expect(() => callMapTool(ops, 'link_nodes', { from: 'pg', to: 'pg' })).toThrow(/itself/)
    callMapTool(ops, 'unlink_nodes', { from: 'demo', to: 'orch' })
    expect(state.project.edges).toEqual([{ from: 'orch', to: 'pg' }])
    expect(() => callMapTool(ops, 'unlink_nodes', { from: 'demo', to: 'orch' })).toThrow(/No link/)
  })

  it('describes a link: how, when, what it uses; and clears a field with null', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'link_nodes', { from: 'demo', to: 'orch', kind: 'api', spec: 'paths:\n  /v1/track:\n    post:\n      summary: Record an event\n' })
    callMapTool(ops, 'link_nodes', { from: 'orch', to: 'pg', kind: 'job', schedule: 'every 5 minutes', notes: 'rollups' })
    expect(state.project.edges.find((e) => e.from === 'demo')).toEqual({ from: 'demo', to: 'orch', kind: 'api', spec: 'paths:\n  /v1/track:\n    post:\n      summary: Record an event' })
    expect(linkOut(state.project.edges.find((e) => e.from === 'demo')!)).toMatchObject({ timing: 'realtime', routes: ['POST /v1/track (Record an event)'] })
    expect(() => callMapTool(ops, 'link_nodes', { from: 'demo', to: 'orch', spec: 'paths:\n  v1/track: {}' })).toThrow(/spec isn't readable/)
    // (get_map shows the read's lines, so check what it would show for the saved link.)
    expect(linkOut(state.project.edges.find((e) => e.from === 'orch')!)).toMatchObject({ kind: 'job', timing: 'batch', timingFromKind: true, schedule: 'every 5 minutes' })
    callMapTool(ops, 'link_nodes', { from: 'orch', to: 'pg', timing: 'async', schedule: null })
    expect(state.project.edges.find((e) => e.from === 'orch')).toMatchObject({ kind: 'job', timing: 'async', notes: 'rollups' })
    expect(state.project.edges.find((e) => e.from === 'orch')!.schedule).toBeUndefined()
    expect(() => callMapTool(ops, 'link_nodes', { from: 'orch', to: 'pg', kind: 'carrier-pigeon' })).toThrow(/isn't a kind/)
  })

  it('saves a flow of real nodes, replaces it by title, and deletes it', () => {
    const { ops, state } = setup()
    const flow = { title: 'How orders are stored', steps: [{ from: 'orch', to: 'pg', label: 'INSERT order', kind: 'database', timing: 'realtime' }, { from: 'demo', to: 'orch', label: 'POST /orders' }] }
    const out = callMapTool(ops, 'save_flow', flow) as { saved: { id: string; steps: number; nodes: number }; replaced: boolean; warnings: string[] }
    expect(out.saved).toMatchObject({ id: 'how-orders-are-stored', steps: 2, nodes: 3 })
    expect(out.replaced).toBe(false)
    expect(out.warnings).toEqual([expect.stringMatching(/no line from demo to orch/)])
    expect((callMapTool(ops, 'save_flow', { ...flow, summary: 'Again.' }) as { replaced: boolean }).replaced).toBe(true)
    expect(state.flows).toHaveLength(1)
    expect(() => callMapTool(ops, 'save_flow', { title: 'x', steps: [{ from: 'orch', to: 'nowhere', label: 'y' }] })).toThrow(/"nowhere" isn't a node on the map/)
    expect(callMapTool(ops, 'get_flows', {})).toEqual({ flows: [expect.objectContaining({ id: 'how-orders-are-stored', title: 'How orders are stored' })] })
    callMapTool(ops, 'delete_flow', { id: 'how-orders-are-stored' })
    expect(state.flows).toEqual([])
  })

  it('shows a flow on the fly without saving it, and keeps a star when a flow is edited', () => {
    const { ops, state } = setup()
    const flow = { title: 'Orders', steps: [{ from: 'orch', to: 'pg', label: 'INSERT order' }] }
    const out = callMapTool(ops, 'show_flow', flow) as { saved: boolean }
    expect(out.saved).toBe(false)
    expect(state.draft).toMatchObject({ id: 'draft', draft: true, title: 'Orders' })
    expect(state.flows).toEqual([])
    expect(callMapTool(ops, 'get_flows', {})).toMatchObject({ flows: [], shownNotSaved: { title: 'Orders' } })
    expect(callMapTool(ops, 'get_flows', { id: 'draft' })).toMatchObject({ title: 'Orders' })
    callMapTool(ops, 'save_flow', { ...flow, favorite: true })
    callMapTool(ops, 'save_flow', { ...flow, summary: 'Edited.' })
    expect(state.flows[0]).toMatchObject({ id: 'orders', favorite: true, summary: 'Edited.' })
  })

  it('gives a database its schema, in parts, and clears it', () => {
    const { ops, state } = setup()
    const out = callMapTool(ops, 'set_node_schema', {
      id: 'pg',
      schema: { kind: 'relational', source: 'migrate.js', tables: [{ name: 'members', columns: [{ name: 'user_id', references: { table: 'users' } }] }] }
    }) as { saved: unknown; warnings: string[] }
    expect(out.saved).toEqual({ node: 'Postgres', kind: 'relational', tables: 1 })
    expect(out.warnings).toEqual(['members.user_id references "users", which isn\'t in the schema.'])
    callMapTool(ops, 'set_node_schema', { id: 'pg', mode: 'merge', schema: { kind: 'relational', tables: [{ name: 'users', columns: [{ name: 'id', pk: true }] }] } })
    expect((state.schemas.pg as Extract<NodeSchema, { kind: 'relational' }>).tables.map((t) => t.name)).toEqual(['members', 'users'])
    expect(callMapTool(ops, 'get_node', { id: 'pg' })).toMatchObject({ schema: { kind: 'relational', count: 2 } })
    expect(() => callMapTool(ops, 'set_node_schema', { id: 'pg', schema: { kind: 'graph' } })).toThrow(/can't be used/)
    callMapTool(ops, 'clear_node_schema', { id: 'pg' })
    expect(callMapTool(ops, 'get_node_schema', { id: 'pg' })).toMatchObject({ none: expect.stringMatching(/no schema/) })
  })

  it('moves a node to the top row by who reaches it, and removes one', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'update_node', { id: 'pg', group: 'who-ai', stack: ['Neon'] })
    expect(state.project.sections.find((s) => s.id === 'pg')).toMatchObject({ layer: 'public', audience: 'ai', tech: { stack: ['Neon'] } })
    callMapTool(ops, 'remove_node', { id: 'pg' })
    expect(state.project.sections.find((s) => s.id === 'pg')!.enabled).toBe(false) // detected: turned off, not deleted
    expect(state.project.edges).toEqual([])
  })
})
